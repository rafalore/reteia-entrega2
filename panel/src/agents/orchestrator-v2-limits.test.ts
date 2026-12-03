/**
 * orchestrator-v2-limits.test.ts - Limites duros de corrida (defensa SOTA).
 *
 * Cubre los tres topes nuevos del runtime agentico v2, todos override-able
 * por env (leidos lazy en cada uso):
 *  - RETEIA_AGENT_MAX_TOOL_CALLS: agotado -> status terminal 'limit_exceeded'
 *    (a diferencia del 'paused' resumible de los otros caps de presupuesto);
 *  - RETEIA_AGENT_MAX_DEPTH: grafo con cadena de depends_on mas profunda que
 *    el tope no arranca (fail closed, sin eventos de nodo);
 *  - RETEIA_AGENT_RUN_TIMEOUT_MS: deadline global de la corrida; al vencer,
 *    aborta y marca 'limit_exceeded' aunque el timeout por-nodo no haya saltado.
 *
 * Los executors son funciones inyectadas y los timeouts se mantienen en el
 * orden de los ~100ms para que la suite sea rapida.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

/**
 * beforeAll - Bootstrap determinístico del entorno de test.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db, listWorkflowEvents } from '../db';
import {
  startAgentRunV2,
  computeGraphDepth,
  type V2Graph,
  type V2NodeExecutor,
} from './orchestrator-v2';

const TENANT = 'tenant-orch-limits';
const LIMIT_ENVS = ['RETEIA_AGENT_MAX_TOOL_CALLS', 'RETEIA_AGENT_MAX_DEPTH', 'RETEIA_AGENT_RUN_TIMEOUT_MS'];

/**
 * Limpia las tablas que toca esta suite y restaura los envs de limites.
 */
function cleanTables(): void {
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM llm_calls');
  db.exec('DELETE FROM blackboard_entries');
  db.exec('DELETE FROM agent_runs');
  db.exec('DELETE FROM workflow_definitions');
  db.exec("DELETE FROM notifications WHERE title LIKE 'Agentes: %'");
  for (const name of LIMIT_ENVS) delete process.env[name];
}

function eventPayloads(runId: string): Array<{ type: string; payload: Record<string, unknown> }> {
  return listWorkflowEvents(runId).map((e) => ({ type: e.type, payload: JSON.parse(e.payload_json || '{}') }));
}

describe('Orchestrator v2 - limites duros', () => {
  beforeEach(() => {
    cleanTables();
  });

  afterEach(() => {
    cleanTables();
  });

  /**
   * it - RETEIA_AGENT_MAX_TOOL_CALLS=1 con cadena de 2 tool nodes: el primero
   * consume el unico tool call permitido; al chequear el segundo, el tope
   * efectivo esta agotado y la corrida queda 'limit_exceeded' (terminal, no
   * 'paused' resumible), con evento abstain reason 'limit_exceeded'.
   */
  it('tool calls agotados -> limit_exceeded (no resumible)', async () => {
    process.env.RETEIA_AGENT_MAX_TOOL_CALLS = '1';
    const toolExecutor: V2NodeExecutor = async (ctx) => ({ ok: true, value: `hecho:${ctx.nodeId}` });
    const graph: V2Graph = {
      nodes: [
        { id: 't1', type: 'tool' },
        { id: 't2', type: 'tool', depends_on: ['t1'] },
      ],
    };

    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      defaultTimeoutMs: 2000,
      backoffBaseMs: 1,
    });

    expect(outcome.status).toBe('limit_exceeded');
    const events = eventPayloads(outcome.runId);
    const started = events.filter((e) => e.type === 'agentic.node_started');
    expect(started).toHaveLength(1); // solo t1 arranco
    const abstain = events.find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'limit_exceeded');
    expect(abstain).toBeDefined();
    expect(abstain!.payload.detail).toBe('tool_calls');
  });

  /**
   * it - RETEIA_AGENT_MAX_DEPTH=5 con cadena de 6 nodos: el grafo supera el
   * tope de profundidad y la corrida no arranca (sin node_started, sin plan).
   */
  it('grafo mas profundo que el tope -> limit_exceeded sin ejecutar', async () => {
    process.env.RETEIA_AGENT_MAX_DEPTH = '5';
    const graph: V2Graph = {
      nodes: [1, 2, 3, 4, 5, 6].map((i) => ({
        id: `n${i}`,
        type: 'barrier' as const,
        ...(i > 1 ? { depends_on: [`n${i - 1}`] } : {}),
      })),
    };

    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      defaultTimeoutMs: 2000,
      backoffBaseMs: 1,
    });

    expect(outcome.status).toBe('limit_exceeded');
    const events = eventPayloads(outcome.runId);
    expect(events.filter((e) => e.type === 'agentic.node_started')).toHaveLength(0);
    const abstain = events.find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'limit_exceeded');
    expect(abstain).toBeDefined();
    expect(String(abstain!.payload.detail)).toContain('graph_depth');
  });

  /**
   * it - RETEIA_AGENT_RUN_TIMEOUT_MS=80 con un nodo que duerme 5s (su timeout
   * por-nodo es de 30s): el deadline global de la corrida vence primero,
   * aborta todo y deja la corrida 'limit_exceeded'.
   */
  it('timeout global de corrida -> abort + limit_exceeded', async () => {
    process.env.RETEIA_AGENT_RUN_TIMEOUT_MS = '80';
    const slowExecutor: V2NodeExecutor = async () => {
      await new Promise((r) => setTimeout(r, 5_000));
      return { ok: true, value: 'tarde' };
    };
    const graph: V2Graph = {
      nodes: [{ id: 'lento', type: 'tool', timeout_ms: 30_000 }],
    };

    const started = Date.now();
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: slowExecutor },
      defaultTimeoutMs: 2000,
      backoffBaseMs: 1,
    });

    expect(Date.now() - started).toBeLessThan(3_000); // no espero los 5s del nodo
    expect(outcome.status).toBe('limit_exceeded');
    const events = eventPayloads(outcome.runId);
    const abstain = events.find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'limit_exceeded');
    expect(abstain).toBeDefined();
    expect(String(abstain!.payload.detail)).toContain('timeout_ms');
  });

  /**
   * it - computeGraphDepth: cadena, diamante y ciclo (fail closed).
   */
  it('computeGraphDepth mide cadenas, diamantes y ciclos', () => {
    const chain: V2Graph = {
      nodes: [
        { id: 'a', type: 'barrier' },
        { id: 'b', type: 'barrier', depends_on: ['a'] },
        { id: 'c', type: 'barrier', depends_on: ['b'] },
      ],
    };
    expect(computeGraphDepth(chain)).toBe(3);

    const diamond: V2Graph = {
      nodes: [
        { id: 'root', type: 'barrier' },
        { id: 'x', type: 'barrier', depends_on: ['root'] },
        { id: 'y', type: 'barrier', depends_on: ['root'] },
        { id: 'z', type: 'barrier', depends_on: ['x', 'y'] },
      ],
    };
    expect(computeGraphDepth(diamond)).toBe(3);

    const cyclic: V2Graph = {
      nodes: [
        { id: 'a', type: 'barrier', depends_on: ['b'] },
        { id: 'b', type: 'barrier', depends_on: ['a'] },
      ],
    };
    expect(computeGraphDepth(cyclic)).toBe(Number.MAX_SAFE_INTEGER);
  });
});
