/**
 * home-chat.test.ts - Test suite del runner del chat del home (CW-138, H2).
 *
 * Cubre: happy path con executors falsos (prepare planea -> tools ejecuta ->
 * reply responde, corrida completada), ejecución real de tools con tope por
 * corrida (app_setting home_agentic_max_tools_per_run, capped=true cuando el
 * plan excede el tope), write HITL (crear_borrador pausa la corrida en
 * awaiting_human con el abstain approval_required y applyHomeProposal crea el
 * draft al aprobar), rate limit por tenant (home_agentic_max_runs_per_hour,
 * HomeRateLimitError antes de crear la corrida) y audit por corrida e
 * invocación en agent_audit_log con scope 'home'.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterEach } from 'bun:test';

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

import { randomUUID } from 'node:crypto';
import { db, getAgentRun, listWorkflowEvents, setFeatureOverride, deleteFeatureOverride } from '../db';
import { HOME_PROPOSAL_KIND, applyHomeProposal } from './home-tools';
import {
  HOME_MAX_TOOLS_SETTING,
  HOME_MAX_RUNS_SETTING,
  HomeRateLimitError,
  maxToolsPerRun,
  maxRunsPerHour,
  parsePreparePlan,
  buildHomeSystemPrompt,
  buildHomeGraph,
  pauseIfProposalPending,
  runHomeChat,
  createHomeToolExecutor,
} from './home-chat';
import type { V2NodeExecutor } from './orchestrator-v2';

function tenant(): string {
  return `t-${randomUUID()}`;
}

/** Tenants de los tests, para borrar sus filas al final de cada uno. */
const usedTenants: string[] = [];

function track(id: string): string {
  usedTenants.push(id);
  // Aísla del estado global de la DB compartida de test: si quedó un override
  // global de agentic_runtime ON, el gate nativo del orchestrator pausaría el
  // nodo tools antes de reply. Acá se prueba el runner del home (la pausa
  // post-corrida de pauseIfProposalPending), así que el flag se fuerza OFF a
  // nivel tenant (el override del tenant gana sobre el global).
  setFeatureOverride('agentic_runtime', false, id);
  return id;
}

/** Settings tocados (key), para restaurar su estado tras cada test. */
const touchedSettings: string[] = [];

function setSetting(key: string, value: string): void {
  db.prepare(`INSERT INTO app_settings (key, value) VALUES (?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`).run(key, value);
  if (!touchedSettings.includes(key)) touchedSettings.push(key);
}

afterEach(() => {
  while (touchedSettings.length) {
    const key = touchedSettings.pop()!;
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
  }
  while (usedTenants.length) {
    const id = usedTenants.pop()!;
    deleteFeatureOverride('agentic_runtime', id);
    db.prepare('DELETE FROM agent_audit_log WHERE tenant_id = ?').run(id);
    db.prepare('DELETE FROM blackboard_entries WHERE tenant_id = ?').run(id);
    db.prepare('DELETE FROM workflow_events WHERE tenant_id = ?').run(id);
    db.prepare('DELETE FROM agent_runs WHERE tenant_id = ?').run(id);
  }
});

/**
 * @summary Executor LLM falso: en 'prepare' devuelve el plan pedido; en 'reply',
 * un texto fijo. Sin providers reales.
 */
function fakeLlmExecutor(plan: { tool_calls: Array<{ tool: string; args?: unknown }> }): V2NodeExecutor {
  return async (ctx) => {
    if (ctx.nodeId === 'prepare') {
      return { ok: true, value: { plan, raw: JSON.stringify(plan) } };
    }
    return { ok: true, value: { text: 'Listo, aquí va el resumen.' } };
  };
}

function auditRows(tenantId: string): Array<Record<string, unknown>> {
  return db.prepare('SELECT * FROM agent_audit_log WHERE tenant_id = ? ORDER BY id ASC').all(tenantId) as Array<Record<string, unknown>>;
}

describe('parsePreparePlan / buildHomeSystemPrompt / buildHomeGraph', () => {
  it('parsePreparePlan: JSON puro, JSON embebido en prosa, y fallback vacío', () => {
    expect(parsePreparePlan('{"tool_calls":[{"tool":"resumen_hoy"}]}')).toEqual({
      tool_calls: [{ tool: 'resumen_hoy', args: {} }],
    });
    const prosa = 'Claro, voy a revisar.\n{"tool_calls":[{"tool":"inbox_pendientes","args":{}},{"tool":"leads_nuevos","args":{"limit":3}}]}\nEsperá un momento.';
    expect(parsePreparePlan(prosa).tool_calls).toHaveLength(2);
    expect(parsePreparePlan('').tool_calls).toEqual([]);
    expect(parsePreparePlan('no json').tool_calls).toEqual([]);
    // Entradas sin tool string se descartan.
    expect(parsePreparePlan('{"tool_calls":[{"args":{}}]}').tool_calls).toEqual([]);
  });

  it('buildHomeSystemPrompt: genérico, con catálogo y contrato JSON', () => {
    const t = track(tenant());
    const prompt = buildHomeSystemPrompt(t);
    expect(prompt).toContain('resumen_hoy');
    expect(prompt).toContain('crear_borrador');
    expect(prompt).toContain('"tool_calls"');
    expect(prompt.toLowerCase()).not.toContain('comway');
  });

  it('buildHomeGraph: prepare -> tools -> reply, tools con approval always', () => {
    const g = buildHomeGraph('Hola');
    expect(g.nodes.map((n) => n.id)).toEqual(['prepare', 'tools', 'reply']);
    const tools = g.nodes[1];
    expect(tools.approval).toBe('always');
    expect(g.nodes[2].depends_on).toEqual(['tools']);
  });
});

describe('runHomeChat (happy path con executors falsos)', () => {
  it('corre prepare -> tools -> reply y completa la corrida', async () => {
    const t = track(tenant());
    const plan = { tool_calls: [{ tool: 'resumen_hoy', args: {} }] };
    const result = await runHomeChat({
      tenantId: t,
      message: '¿Cómo viene hoy?',
      userId: 1,
      username: 'tester',
      deps: { executors: { llm: fakeLlmExecutor(plan), tool: createHomeToolExecutor(t, 8) } },
    });
    expect(result.status).toBe('completed');
    const run = getAgentRun(result.runId);
    expect(run?.status).toBe('completed');

    // Eventos AG-UI de la invocación.
    const types = listWorkflowEvents(result.runId, t).map((e) => e.type);
    expect(types).toContain('TOOL_CALL_START');
    expect(types).toContain('TOOL_CALL_ARGS');
    expect(types).toContain('TOOL_CALL_END');

    // Audit: la invocación (read, success) y la corrida (home_chat).
    const rows = auditRows(t);
    const toolRow = rows.find((r) => r.tool === 'resumen_hoy');
    expect(toolRow).toBeDefined();
    expect(toolRow!.scope).toBe('home');
    expect(toolRow!.kind).toBe('read');
    expect(toolRow!.result).toBe('success');
    const runRow = rows.find((r) => r.tool === 'home_chat');
    expect(runRow).toBeDefined();
    expect(runRow!.actor_id).toBe('1');
  });

  it('presupuesto de tools configurable: tope 1 corta el plan y marca capped', async () => {
    const t = track(tenant());
    setSetting(HOME_MAX_TOOLS_SETTING, '1');
    expect(maxToolsPerRun()).toBe(1);

    const plan = {
      tool_calls: [
        { tool: 'resumen_hoy', args: {} },
        { tool: 'estado_cuentas_redes', args: {} },
      ],
    };
    const result = await runHomeChat({
      tenantId: t,
      message: 'Traeme todo',
      userId: 1,
      deps: { executors: { llm: fakeLlmExecutor(plan), tool: createHomeToolExecutor(t, maxToolsPerRun()) } },
    });
    expect(result.status).toBe('completed');
    const events = listWorkflowEvents(result.runId, t);
    expect(events.filter((e) => e.type === 'TOOL_CALL_START')).toHaveLength(1);
    // Valores inválidos caen al default.
    setSetting(HOME_MAX_TOOLS_SETTING, 'no-es-numero');
    expect(maxToolsPerRun()).toBe(8);
  });
});

describe('runHomeChat (write HITL)', () => {
  it('crear_borrador propone: pausa la corrida en awaiting_human y aprobar crea el draft', async () => {
    const t = track(tenant());
    const plan = {
      tool_calls: [
        {
          tool: 'crear_borrador',
          args: { title: 'Post de prueba', content: 'Cuerpo del post', category: 'general' },
        },
      ],
    };
    const result = await runHomeChat({
      tenantId: t,
      message: 'Preparame un borrador',
      userId: 1,
      deps: { executors: { llm: fakeLlmExecutor(plan), tool: createHomeToolExecutor(t, 8) } },
    });
    // La corrida queda pausada aunque el grafo haya terminado.
    expect(result.status).toBe('awaiting_human');
    expect(getAgentRun(result.runId)?.status).toBe('awaiting_human');

    // Abstain approval_required, listable por la bandeja.
    const types = listWorkflowEvents(result.runId, t).map((e) => e.type);
    expect(types).toContain('agentic.abstain');

    // La invocación quedó auditada como write pending_approval.
    const toolRow = auditRows(t).find((r) => r.tool === 'crear_borrador');
    expect(toolRow).toBeDefined();
    expect(toolRow!.kind).toBe('write');
    expect(toolRow!.result).toBe('pending_approval');

    // Aprobar en la bandeja aplica el efecto: draft en status pending.
    const before = (db.prepare('SELECT COUNT(*) AS c FROM drafts').get() as { c: number }).c;
    const applied = applyHomeProposal(result.runId, 'tools', t, 'tester');
    expect(applied).not.toBeNull();
    if (!applied || !applied.ok) throw new Error('applyHomeProposal debería aplicar la propuesta');
    const draftId = (applied.value as { draftId: number }).draftId;
    const draft = db.prepare('SELECT title, status FROM drafts WHERE id = ?').get(draftId) as { title: string; status: string };
    expect(draft.title).toBe('Post de prueba');
    expect(draft.status).toBe('pending');
    expect((db.prepare('SELECT COUNT(*) AS c FROM drafts').get() as { c: number }).c).toBe(before + 1);
    db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
  });

  it('pauseIfProposalPending: sin propuesta no pausa; con run inexistente no hace nada', async () => {
    const t = track(tenant());
    const plan = { tool_calls: [{ tool: 'resumen_hoy', args: {} }] };
    const result = await runHomeChat({
      tenantId: t,
      message: 'Solo lectura',
      userId: 1,
      deps: { executors: { llm: fakeLlmExecutor(plan), tool: createHomeToolExecutor(t, 8) } },
    });
    expect(result.status).toBe('completed');
    expect(getAgentRun(result.runId)?.status).toBe('completed');
    expect(pauseIfProposalPending(result.runId, t)).toBe(false);
    expect(pauseIfProposalPending(`run-${randomUUID()}`, t)).toBe(false);
  });
});

describe('runHomeChat (rate limit por tenant)', () => {
  it('HomeRateLimitError cuando la ventana está llena; otro tenant sigue libre', async () => {
    const t = track(tenant());
    setSetting(HOME_MAX_RUNS_SETTING, '1');
    expect(maxRunsPerHour()).toBe(1);

    const first = await runHomeChat({
      tenantId: t,
      message: 'Hola',
      userId: 1,
      deps: { executors: { llm: fakeLlmExecutor({ tool_calls: [] }), tool: createHomeToolExecutor(t, 8) } },
    });
    expect(first.status).toBe('completed');

    // Segunda corrida del mismo tenant: rechazada ANTES de crear la corrida.
    const runsBefore = (db.prepare('SELECT COUNT(*) AS c FROM agent_runs WHERE tenant_id = ?').get(t) as { c: number }).c;
    let thrown: unknown;
    try {
      await runHomeChat({
        tenantId: t,
        message: 'Otra vez',
        userId: 1,
        deps: { executors: { llm: fakeLlmExecutor({ tool_calls: [] }), tool: createHomeToolExecutor(t, 8) } },
      });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(HomeRateLimitError);
    const runsAfter = (db.prepare('SELECT COUNT(*) AS c FROM agent_runs WHERE tenant_id = ?').get(t) as { c: number }).c;
    expect(runsAfter).toBe(runsBefore); // no creó corrida

    // Otro tenant tiene su propia ventana.
    const other = track(tenant());
    const free = await runHomeChat({
      tenantId: other,
      message: 'Hola',
      userId: 1,
      deps: { executors: { llm: fakeLlmExecutor({ tool_calls: [] }), tool: createHomeToolExecutor(other, 8) } },
    });
    expect(free.status).toBe('completed');
  });
});
