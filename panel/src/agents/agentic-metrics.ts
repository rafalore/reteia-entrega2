/**
 * agentic-metrics.ts - Métricas de confiabilidad del runtime agentico
 * (CW-94, slice 3).
 *
 * Dos métricas concretas, pensadas para el rollout (CW-94 slice 5):
 *
 * - runPassK(k, scenarioFn): estabilidad de un escenario bajo repeticion.
 *   Corre el escenario k veces de corrido y reporta cuantas pasaron (pass^k =
 *   las k corridas pasan). Una corrida "pasa" cuando el escenario resuelve
 *   true; una excepcion cuenta como corrida fallida (el error queda
 *   registrado para debugging). Es la metrica del gauntlet: el happy path
 *   E2E debe dar pass^k = k para considerar el runtime estable.
 *
 * - autoApprovalRate(tenantId): fraccion de nodos con gate de aprobacion que
 *   completaron SIN intervencion humana, sobre las ultimas corridas de goals
 *   del tenant. Numerador/denominador se calculan contra el grafo de la
 *   definicion del workflow (`goal-<id>`, versionada): un node_completed
 *   cuenta solo si el nodo tiene approval distinto de 'never' en el grafo.
 *   1.0 = todo auto-aprobado (autonomia plena), 0.0 = todo humano, null =
 *   sin muestra todavia.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { db, getWorkflowDefinitionByName, type AgentRun } from '../db';
import type { V2Graph } from './orchestrator-v2';

// ============================================================================
// runPassK
// ============================================================================

/**
 * @summary Resultado de una tanda de corridas de un escenario.
 */
export interface PassKResult {
  /** Cantidad de corridas pedidas. */
  k: number;
  /** Corridas que pasaron (scenarioFn resolvio true). */
  passed: number;
  /** passed / k (0 a 1). */
  passRate: number;
  /** pass^k en sentido estricto: todas las corridas pasaron. */
  passK: boolean;
  /** Errores de las corridas fallidas (indice 0 = corrida 1), para debugging. */
  errors: string[];
}

/**
 * @summary Corre un escenario k veces y reporta cuantas pasaron.
 * @description Las corridas son secuenciales (una tras otra, mismo proceso):
 * determinísticas y sin interferencia entre repeticiones. El escenario recibe
 * el indice de corrida (0-based) por si necesita variar datos. Si el escenario
 * tira, la corrida cuenta como fallida y el error queda en `errors`.
 */
export async function runPassK(
  k: number,
  scenarioFn: (iteration: number) => Promise<boolean> | boolean
): Promise<PassKResult> {
  if (!Number.isInteger(k) || k < 1) throw new Error(`runPassK: k debe ser un entero >= 1 (recibido ${k})`);
  let passed = 0;
  const errors: string[] = [];
  for (let i = 0; i < k; i += 1) {
    try {
      if (await scenarioFn(i)) passed += 1;
      else errors.push(`corrida ${i + 1}: el escenario resolvio false`);
    } catch (err) {
      errors.push(`corrida ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { k, passed, passRate: passed / k, passK: passed === k, errors };
}

// ============================================================================
// autoApprovalRate
// ============================================================================

/**
 * @summary Resultado del calculo de auto-aprobacion del tenant.
 */
export interface AutoApprovalRate {
  /** Corridas de goals consideradas. */
  runs: number;
  /** Nodos con gate de aprobacion que completaron en esas corridas. */
  gatedCompleted: number;
  /** De los anteriores, cuantos se aprobaron con humano (approved_by 'human'). */
  humanApproved: number;
  /** Completaciones de nodos gated sin intervencion humana. */
  autoApproved: number;
  /** autoApproved / gatedCompleted (0 a 1); null si no hay muestra. */
  autoRate: number | null;
}

/**
 * @summary Fraccion de gates de aprobacion que cerraron sin humano.
 * @description Denominador: nodos con approval (distinto de 'never') en el
 * grafo de la definicion del goal que emitieron `agentic.node_completed` en
 * las ultimas `limit` corridas del tenant. Numerador de auto: los mismos
 * sin `approved_by: 'human'` en el payload del evento. La huella humana la
 * deja resolveNodeApproval (replay con hasHumanApproval) o el cierre HITL.
 * La definicion se lee por nombre `goal-<id>` (ultima version); si el goal
 * cambio de plan entre corridas la muestra mezcla versiones, suficiente
 * para la senal de rollout.
 */
export function autoApprovalRate(tenantId: string, limit = 50): AutoApprovalRate {
  const runs = db
    .prepare(
      `SELECT * FROM agent_runs
       WHERE tenant_id = ? AND goal_id IS NOT NULL
       ORDER BY created_at DESC LIMIT ?`
    )
    .all(tenantId, limit) as AgentRun[];

  const gatedCache = new Map<string, Set<string>>();
  const gatedNodesOf = (goalId: string): Set<string> => {
    const cached = gatedCache.get(goalId);
    if (cached) return cached;
    const definition = getWorkflowDefinitionByName(`goal-${goalId}`, tenantId);
    const graph = definition ? (JSON.parse(definition.graph_json) as V2Graph) : null;
    const gated = new Set(
      (graph?.nodes ?? [])
        .filter((node) => node.approval !== undefined && node.approval !== 'never')
        .map((node) => node.id)
    );
    gatedCache.set(goalId, gated);
    return gated;
  };

  // Una sola query para los eventos de las corridas sampleadas (por run_id).
  const runIds = new Set(runs.map((run) => run.id));
  const completedRows = (
    runIds.size > 0
      ? db
          .prepare(
            `SELECT run_id, payload_json FROM workflow_events
             WHERE type = 'agentic.node_completed' AND tenant_id = ?`
          )
          .all(tenantId)
      : []
  ) as { run_id: string; payload_json: string }[];
  const completedByRun = new Map<string, { node_id?: unknown; approved_by?: unknown }[]>();
  for (const row of completedRows) {
    if (!runIds.has(row.run_id)) continue;
    const list = completedByRun.get(row.run_id) ?? [];
    list.push(JSON.parse(row.payload_json || '{}'));
    completedByRun.set(row.run_id, list);
  }

  let gatedCompleted = 0;
  let humanApproved = 0;
  for (const run of runs) {
    const gated = gatedNodesOf(run.goal_id!);
    if (gated.size === 0) continue;
    for (const payload of completedByRun.get(run.id) ?? []) {
      if (typeof payload.node_id !== 'string' || !gated.has(payload.node_id)) continue;
      gatedCompleted += 1;
      if (payload.approved_by === 'human') humanApproved += 1;
    }
  }

  const autoApproved = gatedCompleted - humanApproved;
  return {
    runs: runs.length,
    gatedCompleted,
    humanApproved,
    autoApproved,
    autoRate: gatedCompleted > 0 ? autoApproved / gatedCompleted : null,
  };
}
