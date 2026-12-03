/**
 * approvals.ts - Bandeja de aprobaciones HITL del runtime agentico v2 (CW-96).
 *
 * Listado "bandeja" de los gates de aprobacion que estan esperando una
 * decision humana: para cada corrida del tenant en 'awaiting_human', escanea
 * el log append-only (workflow_events) y expone los nodos cuyo ultimo evento
 * de gate (agentic.abstain reason 'approval_required' o 'approval_rejected')
 * no fue cerrado todavia por un agentic.node_completed posterior.
 *
 * Es la unica lectura "agregada" que hace el panel sobre el log de eventos:
 * todo lo demas del runtime es replay por corrida. El listado es tenant-
 * scoped de punta a punta (listAgentRuns filtra por tenant y el blackboard se
 * lee con chequeo de pertenencia, CW-94).
 *
 * Uso:
 *   - Rutas /admin/agentic/approvals* (src/agentic-routes.ts).
 *   - Badge de pendientes en la sidebar (src/views.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  getBlackboardEntry,
  listAgentRuns,
  listWorkflowEvents,
  type AgentRun,
} from '../db';
import { getAgentGoal } from './goals';

/**
 * @summary Un nodo de una corrida que espera decision humana.
 */
export interface PendingApproval {
  /** Corrida pausada en awaiting_human. */
  runId: string;
  /** Goal dueño de la corrida (null si la corrida no viene de un goal). */
  goalId: string | null;
  /** Titulo del goal (null si no hay goal o no se pudo leer). */
  goalTitle: string | null;
  /** Nodo cuyo gate esta pendiente. */
  nodeId: string;
  /** Tipo del nodo (del evento node_started), para etiquetas amigables. */
  nodeType: string | null;
  /** true si el ultimo evento del gate es un rechazo humano (edicion recomendada). */
  rejected: boolean;
  /** Motivo del ultimo rechazo (detail del abstain 'approval_rejected'). */
  rejectReason: string | null;
  /** Cuando se disparo el gate (created_at del abstain). */
  waitingSince: string | null;
  /** Artefacto actual del nodo (preview del blackboard); undefined si no hay. */
  artifact: unknown;
  /** true si habia entrada viva en el blackboard para el nodo. */
  hasArtifact: boolean;
}

interface NodeGateState {
  gateSeq: number;
  rejected: boolean;
  rejectReason: string | null;
  waitingSince: string | null;
  doneSeq: number;
  nodeType: string | null;
}

/**
 * @summary Estado de gate por nodo a partir del log de eventos de una corrida.
 * @description Un nodo queda "pendiente de decision" cuando su ultimo evento
 * de gate (abstain approval_required o approval_rejected) tiene seq mayor que
 * su ultimo node_completed: aprobar y editar emiten node_completed, asi que
 * esos nodos desaparecen de la bandeja automaticamente.
 */
function gateStatesByNode(run: AgentRun): Map<string, NodeGateState> {
  const states = new Map<string, NodeGateState>();
  const events = listWorkflowEvents(run.id, run.tenant_id);

  for (const event of events) {
    let payload: { node_id?: string; reason?: string; type?: string; detail?: string };
    try {
      payload = JSON.parse(event.payload_json || '{}') as { node_id?: string; reason?: string; type?: string };
    } catch {
      continue;
    }
    const nodeId = payload.node_id;
    if (!nodeId) continue;

    let st = states.get(nodeId);
    if (!st) {
      st = { gateSeq: 0, rejected: false, rejectReason: null, waitingSince: null, doneSeq: 0, nodeType: null };
      states.set(nodeId, st);
    }

    if (event.type === 'agentic.node_started' && payload.type) {
      st.nodeType = String(payload.type);
    } else if (event.type === 'agentic.node_completed') {
      st.doneSeq = Math.max(st.doneSeq, event.seq);
    } else if (
      event.type === 'agentic.abstain' &&
      (payload.reason === 'approval_required' || payload.reason === 'approval_rejected')
    ) {
      if (event.seq > st.gateSeq) {
        st.gateSeq = event.seq;
        st.rejected = payload.reason === 'approval_rejected';
        st.rejectReason = st.rejected ? (payload.detail ?? null) : null;
        st.waitingSince = event.created_at;
      }
    }
  }

  return states;
}

/**
 * @summary Lista los gates de aprobacion pendientes del tenant.
 * @description Lee las corridas 'awaiting_human' del tenant y, para cada una,
 * los nodos cuyo gate sigue abierto (ver gateStatesByNode). Los items se
 * ordenan por antiguedad del gate (el que mas espera primero). El artefacto
 * se lee del blackboard con chequeo de pertenencia al tenant (CW-94).
 * @param tenantId - Tenant dueño de las corridas.
 * @returns Items pendientes, uno por nodo con gate abierto.
 */
export function listPendingApprovals(tenantId: string): PendingApproval[] {
  const items: PendingApproval[] = [];

  for (const run of listAgentRuns(tenantId, 'awaiting_human')) {
    const goal = run.goal_id ? getAgentGoal(tenantId, run.goal_id) : undefined;
    for (const [nodeId, st] of gateStatesByNode(run)) {
      if (st.gateSeq === 0 || st.gateSeq < st.doneSeq) continue;
      const entry = getBlackboardEntry(run.id, nodeId, tenantId);
      let artifact: unknown = undefined;
      if (entry) {
        try {
          artifact = JSON.parse(entry.value_json);
        } catch {
          artifact = entry.value_json;
        }
      }
      items.push({
        runId: run.id,
        goalId: run.goal_id,
        goalTitle: goal?.title ?? null,
        nodeId,
        nodeType: st.nodeType,
        rejected: st.rejected,
        rejectReason: st.rejected ? st.rejectReason : null,
        waitingSince: st.waitingSince,
        artifact,
        hasArtifact: entry !== undefined,
      });
    }
  }

  items.sort((a, b) => (a.waitingSince ?? '').localeCompare(b.waitingSince ?? ''));
  return items;
}

/**
 * @summary Cuenta los gates de aprobacion pendientes del tenant (badge nav).
 */
export function countPendingApprovals(tenantId: string): number {
  return listPendingApprovals(tenantId).length;
}

/**
 * @summary Corrida pausada que ya no tiene gates abiertos: solo falta reanudarla.
 */
export interface ResumableRun {
  runId: string;
  goalId: string | null;
  goalTitle: string | null;
  /** Cuando quedo pausada (created_at del ultimo evento de la corrida). */
  pausedSince: string | null;
}

/**
 * @summary Lista las corridas 'awaiting_human' del tenant sin gates abiertos.
 * @description Cuando el humano ya resolvio (aprobo o edito) todos los gates de
 * una corrida, los items desaparecen de la bandeja principal, pero la corrida
 * sigue pausada hasta que alguien la reanude: esas corridas se listan aca para
 * que la pantalla les ofrezca el boton "Reanudar corrida" (resumeGoal).
 */
export function listResumableRuns(tenantId: string): ResumableRun[] {
  const runs: ResumableRun[] = [];

  for (const run of listAgentRuns(tenantId, 'awaiting_human')) {
    const states = gateStatesByNode(run);
    const hasOpenGate = [...states.values()].some((st) => st.gateSeq > 0 && st.gateSeq > st.doneSeq);
    if (hasOpenGate) continue;
    const events = listWorkflowEvents(run.id, run.tenant_id);
    const lastEvent = events[events.length - 1];
    const goal = run.goal_id ? getAgentGoal(tenantId, run.goal_id) : undefined;
    runs.push({
      runId: run.id,
      goalId: run.goal_id,
      goalTitle: goal?.title ?? null,
      pausedSince: lastEvent?.created_at ?? null,
    });
  }

  return runs;
}
