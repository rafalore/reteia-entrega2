/**
 * orchestrator-v2-tool-safety.test.ts - Filtro de tool-call safety del runtime v2 (CW-156).
 *
 * Cubre el filtro pre-ejecucion de executeNode sobre nodos tool con
 * config.tool: allowlist fail-closed, honey token en argumentos, taint
 * origins, politica mutative-requires-confirmation (force del gate HITL),
 * scan de honey token en la salida de la tool y judge gate opt-in. Los
 * nodos tool SIN config.tool conservan el comportamiento legacy.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db, listWorkflowEvents, setFeatureOverride, deleteFeatureOverride } from '../db';
import {
  startAgentRunV2,
  resumeAgentRun,
  resolveNodeApproval,
  type V2Graph,
  type V2NodeExecutor,
} from './orchestrator-v2';
import { getHoneyToken } from '../agentic/honey-token';

const TENANT = 'tenant-orch-tool-safety';

function cleanTables(): void {
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM llm_calls');
  db.exec('DELETE FROM blackboard_entries');
  db.exec('DELETE FROM agent_runs');
  db.exec('DELETE FROM workflow_definitions');
  db.exec("DELETE FROM notifications WHERE title LIKE 'Agentes: %'");
}

function eventTypes(runId: string): Array<{ type: string; payload: Record<string, unknown> }> {
  return listWorkflowEvents(runId).map((e) => ({
    type: e.type,
    payload: JSON.parse(e.payload_json || '{}'),
  }));
}

const toolGraph = (config: Record<string, unknown>, approval?: 'always' | 'never' | 'on_guardrail_fail'): V2Graph => ({
  nodes: [{ id: 't1', type: 'tool', config, ...(approval ? { approval } : {}) }],
});

describe('Orchestrator v2 - tool-call safety (CW-156)', () => {
  beforeEach(() => {
    cleanTables();
    setFeatureOverride('agentic_runtime', true);
    delete process.env.JUDGE_API_KEY;
    delete process.env.JUDGE_THRESHOLD;
  });

  afterEach(() => {
    deleteFeatureOverride('agentic_runtime');
    delete process.env.JUDGE_API_KEY;
    delete process.env.JUDGE_THRESHOLD;
    cleanTables();
  });

  it('refuse: tool fuera de la allowlist no ejecuta y escala (zero side effects)', async () => {
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'done' };
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'delete_everything', arguments: {} }),
      executors: { tool: executor },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      toolSafety: { taskType: 'content', toolAllowlistByTask: { content: ['search'] } },
    });
    expect(executed).toBe(0);
    expect(outcome.status).toBe('awaiting_human');
    const failed = eventTypes(outcome.runId).find((e) => e.type === 'agentic.node_failed');
    expect(failed).toBeDefined();
    expect(failed!.payload.error).toBe('tool_call_refused:tool_not_allowlisted');
  });

  it('refuse: honey token en los argumentos no ejecuta la tool', async () => {
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'done' };
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'send_message', arguments: { text: `leak ${getHoneyToken()}` } }),
      executors: { tool: executor },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(executed).toBe(0);
    const failed = eventTypes(outcome.runId).find((e) => e.type === 'agentic.node_failed');
    expect(failed!.payload.error).toBe('tool_call_refused:honey_token_exfil');
  });

  it('confirm: tool mutativa sin aprobacion pausa ANTES de ejecutar; al aprobar, resume ejecuta una vez y completa', async () => {
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'published' };
    };
    const graph = toolGraph({ tool: 'publish_post', arguments: { text: 'hola' } });
    const base = {
      tenantId: TENANT,
      graph,
      executors: { tool: executor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    };

    const first = await startAgentRunV2(base);
    expect(first.status).toBe('awaiting_human');
    expect(executed).toBe(0); // gate PRE-ejecucion (red-team B1): la tool nunca corrio
    const gate = eventTypes(first.runId).find(
      (e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required'
    );
    expect(gate).toBeDefined();
    expect(gate!.payload.safety).toBe('mutative_requires_confirmation');

    await resolveNodeApproval(first.runId, 't1', { approve: true, reason: 'ok' });
    const second = await resumeAgentRun(first.runId, base);
    expect(second.status).toBe('completed');
    expect(executed).toBe(1); // corre exactamente una vez tras la aprobacion
  });

  it('confirm: argumentos taint-ed hacia tool mutativa fuerzan el gate con safety tainted_tool_args', async () => {
    const executor: V2NodeExecutor = async () => ({ ok: true, value: 'done' });
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'publish_post', arguments: { text: 'web content' }, taint_origins: ['web'] }),
      executors: { tool: executor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('awaiting_human');
    const gate = eventTypes(outcome.runId).find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required');
    expect(gate!.payload.safety).toBe('tainted_tool_args');
  });

  it('taint en tool read-only no fuerza gate', async () => {
    const executor: V2NodeExecutor = async () => ({ ok: true, value: 'results' });
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'search', arguments: { q: 'web content' }, taint_origins: ['web'] }),
      executors: { tool: executor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
  });

  it('honey token en la SALIDA de la tool taggea guardrail (dispara on_guardrail_fail)', async () => {
    const executor: V2NodeExecutor = async () => ({ ok: true, value: `echo ${getHoneyToken()}` });
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'search', arguments: {} }, 'on_guardrail_fail'),
      executors: { tool: executor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('awaiting_human');
    const gate = eventTypes(outcome.runId).find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required');
    expect(gate!.payload.guardrail).toBe('honey_token_exfil');
  });

  it('sin flag agentic_runtime: tool mutativa igual pausa pre-ejecucion (red-team B1, sin bypass audit-only)', async () => {
    deleteFeatureOverride('agentic_runtime');
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'done' };
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'publish_post', arguments: {} }),
      executors: { tool: executor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('awaiting_human');
    expect(executed).toBe(0);
    const gate = eventTypes(outcome.runId).find(
      (e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required'
    );
    expect(gate!.payload.safety).toBe('mutative_requires_confirmation');
  });

  it('nodo tool sin config.tool: comportamiento legacy intacto (sin filtro)', async () => {
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'done' };
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: { nodes: [{ id: 'x', type: 'tool' }] },
      executors: { tool: executor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      toolSafety: { taskType: 'content', toolAllowlistByTask: { content: ['search'] } },
    });
    expect(outcome.status).toBe('completed');
    expect(executed).toBe(1);
  });

  it('judge gate opt-in: score alto fuerza aprobacion; score bajo no', async () => {
    process.env.JUDGE_API_KEY = 'test-judge-key';
    process.env.JUDGE_THRESHOLD = '70';
    const okFetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"score": 10}' } }] }))) as unknown as typeof fetch;

    // Score bajo: tool read-only limpia completa.
    const low = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'search', arguments: {} }),
      executors: { tool: async () => ({ ok: true, value: 'r' }) },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      toolSafety: { judgeFetch: okFetch },
    });
    expect(low.status).toBe('completed');

    // Score alto: fuerza el gate aunque el call estatico era allow.
    const highFetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"score": 95}' } }] }))) as unknown as typeof fetch;
    const high = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'search', arguments: {} }),
      executors: { tool: async () => ({ ok: true, value: 'r' }) },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      toolSafety: { judgeFetch: highFetch },
    });
    expect(high.status).toBe('awaiting_human');
    const gate = eventTypes(high.runId).find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required');
    expect(gate!.payload.safety).toBe('judge_high_risk');
  });

  it('judge gate OFF por default: sin JUDGE_API_KEY no hay llamadas de red ni cambios', async () => {
    let fetched = false;
    const spyFetch = (async () => {
      fetched = true;
      return new Response('{}');
    }) as unknown as typeof fetch;
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'search', arguments: {} }),
      executors: { tool: async () => ({ ok: true, value: 'r' }) },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      toolSafety: { judgeFetch: spyFetch },
    });
    expect(outcome.status).toBe('completed');
    expect(fetched).toBe(false);
  });
});
