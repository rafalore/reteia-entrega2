/**
 * tool-intent-guard.test.ts - Guarda determinista de tools por intencion (SOTA fase 4.4, AgentDojo).
 *
 * Cubre src/tool-intent-guard.ts (mapa cerrado con defaults seguros, guarda
 * fail-closed, ampliacion del admin via app_settings `tool_intent_map`, flag
 * `tool_intent_guard` OFF por default, auditoria en agent_audit_log) y la
 * integracion con el dispatch de tools de orchestrator-v2.ts: con el flag ON
 * una tool fuera de la intencion de la corrida no ejecuta, queda auditada y
 * emite agentic.node_failed con error tool_intent_denied:<tool>; con el flag
 * OFF el dispatch es el actual (una tool fuera de toda intencion default
 * ejecuta igual). Persistencia: la intencion se guarda en agent_runs.intent y
 * el resume la respeta (la allowlist no voltea a mitad de corrida); corridas
 * viejas sin intencion persistida defaultean a 'generar'. Sin providers ni
 * red: executors inyectados.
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

import { db, getAppSetting, setAppSetting, setFeatureOverride, deleteFeatureOverride, listWorkflowEvents, createAgentRun } from './db';
import {
  TOOL_INTENT_GUARD_FEATURE,
  TOOL_INTENT_MAP_SETTING,
  DEFAULT_TOOL_INTENT,
  DEFAULT_INTENT_TOOL_MAP,
  TOOL_INTENTS,
  isToolIntentGuardEnabled,
  parseAdminIntentMap,
  getEffectiveIntentToolMap,
  guardToolsForIntent,
  resolveRunIntent,
  auditIntentToolDenial,
} from './tool-intent-guard';
import { startAgentRunV2, resumeAgentRun, type V2Graph, type V2NodeExecutor } from './agents/orchestrator-v2';

const TENANT = 'tenant-tool-intent-guard';

/**
 * Limpia el estado que toca esta suite: filas de audit del tenant, corridas,
 * eventos, la config de admin y el override del flag (el registro del flag en
 * features/modules lo hace el lead).
 */
function cleanState(): void {
  db.prepare('DELETE FROM agent_audit_log WHERE tenant_id = ?').run(TENANT);
  db.prepare("DELETE FROM app_settings WHERE key = ?").run(TOOL_INTENT_MAP_SETTING);
  db.prepare("DELETE FROM notifications WHERE title LIKE 'Agentes: %'").run();
  db.prepare('DELETE FROM workflow_events').run();
  db.prepare('DELETE FROM blackboard_entries').run();
  db.prepare('DELETE FROM agent_runs').run();
  db.prepare('DELETE FROM workflow_definitions').run();
  deleteFeatureOverride(TOOL_INTENT_GUARD_FEATURE);
}

function auditRowsForRun(runId: string): Array<Record<string, unknown>> {
  return db.prepare('SELECT * FROM agent_audit_log WHERE run_id = ?').all(runId) as Array<Record<string, unknown>>;
}

function eventTypes(runId: string): Array<{ type: string; payload: Record<string, unknown> }> {
  return listWorkflowEvents(runId).map((e) => ({
    type: e.type,
    payload: JSON.parse(e.payload_json || '{}'),
  }));
}

const toolGraph = (tool: string): V2Graph => ({
  nodes: [{ id: 't1', type: 'tool', config: { tool, arguments: {} } }],
});

describe('tool-intent-guard - mapa default y guarda (unitario)', () => {
  beforeEach(cleanState);
  afterEach(cleanState);

  it('el mapa default cubre las 4 intenciones del contrato con nombres reales de tools', () => {
    expect(TOOL_INTENTS).toEqual(['generar', 'publicar', 'analizar', 'moderar']);
    for (const intent of TOOL_INTENTS) {
      expect(DEFAULT_INTENT_TOOL_MAP[intent].length).toBeGreaterThan(0);
    }
    // Muestreo de nombres reales: MCP server, home agéntico y Odoo reads.
    expect(DEFAULT_INTENT_TOOL_MAP.generar).toContain('generate_content');
    expect(DEFAULT_INTENT_TOOL_MAP.publicar).toContain('schedule_post');
    expect(DEFAULT_INTENT_TOOL_MAP.analizar).toContain('get_metrics');
    expect(DEFAULT_INTENT_TOOL_MAP.analizar).toContain('crm.lead.list');
    expect(DEFAULT_INTENT_TOOL_MAP.moderar).toContain('social_reply');
  });

  it('parte las tools pedidas: las de la intencion pasan, las de otra intencion no', () => {
    const verdict = guardToolsForIntent('generar', ['generate_content', 'schedule_post', 'crm.lead.create']);
    expect(verdict.allowed).toEqual(['generate_content']);
    expect(verdict.denied).toEqual(['schedule_post', 'crm.lead.create']);
    // Una read de analizar sigue denegada en moderar (least privilege por intencion).
    expect(guardToolsForIntent('moderar', ['get_metrics']).denied).toEqual(['get_metrics']);
  });

  it('intencion desconocida deniega TODO (fail-closed)', () => {
    const verdict = guardToolsForIntent('exfiltrar', ['generate_content', 'schedule_post']);
    expect(verdict.allowed).toEqual([]);
    expect(verdict.denied).toEqual(['generate_content', 'schedule_post']);
    // Tambien con mapa explicto: lo ausente del mapa no existe.
    const custom = guardToolsForIntent('nueva', ['a'], { generar: ['a'] });
    expect(custom.denied).toEqual(['a']);
  });

  it('sin config de admin, el mapa efectivo es igual al default', () => {
    expect(getAppSetting(TOOL_INTENT_MAP_SETTING)).toBeUndefined();
    const effective = getEffectiveIntentToolMap();
    for (const intent of TOOL_INTENTS) {
      expect(effective[intent]).toEqual([...DEFAULT_INTENT_TOOL_MAP[intent]]);
    }
  });

  it('resolveRunIntent respeta lo declarado y defaultea a generar', () => {
    expect(resolveRunIntent('publicar')).toBe('publicar');
    expect(resolveRunIntent('  moderar ')).toBe('moderar');
    expect(resolveRunIntent(undefined)).toBe(DEFAULT_TOOL_INTENT);
    expect(resolveRunIntent('')).toBe(DEFAULT_TOOL_INTENT);
    expect(resolveRunIntent(42)).toBe(DEFAULT_TOOL_INTENT);
    // Lo desconocido NO se coerciona: la guarda fail-closed se encarga.
    expect(resolveRunIntent('inventada')).toBe('inventada');
  });

  it('flag OFF por default: solo un override local enabled=1 lo prende', () => {
    expect(isToolIntentGuardEnabled()).toBe(false);
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    expect(isToolIntentGuardEnabled()).toBe(true);
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, false);
    expect(isToolIntentGuardEnabled()).toBe(false);
  });

  it('parseAdminIntentMap: tolera JSON roto y formas inesperadas', () => {
    expect(parseAdminIntentMap(undefined)).toBeNull();
    expect(parseAdminIntentMap('')).toBeNull();
    expect(parseAdminIntentMap('{roto')).toBeNull();
    expect(parseAdminIntentMap('"texto"')).toBeNull();
    expect(parseAdminIntentMap('[1,2]')).toBeNull();
    expect(parseAdminIntentMap('{}')).toBeNull();
    expect(parseAdminIntentMap('{"generar": "no-es-lista"}')).toBeNull();
    // Entradas rotas se ignoran, las sanas quedan.
    expect(parseAdminIntentMap('{"generar": ["a", 3, null, "b"], " ": ["x"]}')).toEqual({ generar: ['a', 'b'] });
  });

  it('la config de admin AMPLIA el mapa: union con defaults + intenciones nuevas', () => {
    setAppSetting(
      TOOL_INTENT_MAP_SETTING,
      JSON.stringify({ generar: ['crm.lead.create'], investigar: ['get_deploy_status'] })
    );
    const effective = getEffectiveIntentToolMap();
    // Default conservado + tool sumada.
    expect(effective.generar).toEqual([...DEFAULT_INTENT_TOOL_MAP.generar, 'crm.lead.create']);
    // Intencion nueva definida solo por el admin.
    expect(effective.investigar).toEqual(['get_deploy_status']);
    // La guarda la resuelve de punta a punta.
    expect(guardToolsForIntent('generar', ['crm.lead.create']).allowed).toEqual(['crm.lead.create']);
    expect(guardToolsForIntent('investigar', ['get_deploy_status']).allowed).toEqual(['get_deploy_status']);
    expect(guardToolsForIntent('investigar', ['schedule_post']).denied).toEqual(['schedule_post']);
  });

  it('config de admin invalida: la guarda sigue con los defaults', () => {
    setAppSetting(TOOL_INTENT_MAP_SETTING, '{json roto');
    const effective = getEffectiveIntentToolMap();
    expect(effective.generar).toEqual([...DEFAULT_INTENT_TOOL_MAP.generar]);
    expect(guardToolsForIntent('generar', ['generate_content']).allowed).toEqual(['generate_content']);
    expect(guardToolsForIntent('generar', ['crm.lead.create']).denied).toEqual(['crm.lead.create']);
  });

  it('auditIntentToolDenial persiste la abstencion en agent_audit_log', () => {
    auditIntentToolDenial({
      tenantId: TENANT,
      runId: 'run-audit-test',
      goalId: 'goal-audit-test',
      nodeId: 't1',
      tool: 'schedule_post',
      intent: 'generar',
    });
    const rows = auditRowsForRun('run-audit-test');
    expect(rows).toHaveLength(1);
    expect(rows[0].tool).toBe('schedule_post');
    expect(rows[0].scope).toBe('out_of_scope');
    expect(rows[0].kind).toBe('abstain');
    expect(rows[0].result).toBe('abstained');
    expect(rows[0].actor).toBe('agent');
    const args = JSON.parse(String(rows[0].args_json));
    expect(args.intent).toBe('generar');
    expect(args.node_id).toBe('t1');
    const resultValue = JSON.parse(String(rows[0].result_json));
    expect(resultValue.reason).toBe('tool_outside_intent_allowlist');
  });
});

describe('tool-intent-guard - integracion con orchestrator-v2 dispatch', () => {
  beforeEach(cleanState);
  afterEach(cleanState);

  it('flag OFF = dispatch actual: una tool fuera de toda intencion default ejecuta igual', async () => {
    expect(isToolIntentGuardEnabled()).toBe(false);
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'done' };
    };
    // crm.lead.create no esta en NINGUNA intencion default (escritura Odoo).
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph('crm.lead.create'),
      executors: { tool: executor },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(executed).toBe(1);
    expect(outcome.status).toBe('completed');
    // Cero auditoria: la guarda ni se evaluo.
    expect(auditRowsForRun(outcome.runId)).toHaveLength(0);
  });

  it('flag ON: tool fuera de la intencion de la corrida no ejecuta, audit y evento tool_intent_denied', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'done' };
    };
    // Intencion 'publicar': generate_content solo pertenece a 'generar'.
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph('generate_content'),
      executors: { tool: executor },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'publicar',
    });
    expect(executed).toBe(0);
    expect(outcome.status).toBe('awaiting_human');
    // Evento de la corrida: node_failed con la marca de la denegacion.
    const failed = eventTypes(outcome.runId).find((e) => e.type === 'agentic.node_failed');
    expect(failed).toBeDefined();
    expect(failed!.payload.error).toBe('tool_intent_denied:generate_content');
    // Registro de auditoria con la intencion que denego.
    const rows = auditRowsForRun(outcome.runId);
    expect(rows).toHaveLength(1);
    expect(rows[0].tool).toBe('generate_content');
    expect(rows[0].scope).toBe('out_of_scope');
    expect(rows[0].result).toBe('abstained');
    expect(JSON.parse(String(rows[0].args_json)).intent).toBe('publicar');
  });

  it('flag ON: tool dentro de la intencion declarada ejecuta y completa', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'listo' };
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph('generate_content'),
      executors: { tool: executor },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'generar',
    });
    expect(executed).toBe(1);
    expect(outcome.status).toBe('completed');
    expect(auditRowsForRun(outcome.runId)).toHaveLength(0);
  });

  it('flag ON sin intencion declarada: default generar y la tool de otra intencion se deniega', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'done' };
    };
    // schedule_post es de 'publicar'; sin declarar nada la corrida es 'generar'.
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph('schedule_post'),
      executors: { tool: executor },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(executed).toBe(0);
    const failed = eventTypes(outcome.runId).find((e) => e.type === 'agentic.node_failed');
    expect(failed!.payload.error).toBe('tool_intent_denied:schedule_post');
    const rows = auditRowsForRun(outcome.runId);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(String(rows[0].args_json)).intent).toBe('generar');
  });

  it('flag ON: la config de admin habilita la tool ampliada para la intencion', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    setAppSetting(TOOL_INTENT_MAP_SETTING, JSON.stringify({ generar: ['crm.lead.create'] }));
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'creado' };
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph('crm.lead.create'),
      executors: { tool: executor },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'generar',
    });
    expect(executed).toBe(1);
    expect(outcome.status).toBe('completed');
    expect(auditRowsForRun(outcome.runId)).toHaveLength(0);
  });

  it('persistencia: la intencion queda en agent_runs (NULL cuando no se declara)', () => {
    const declared = createAgentRun(TENANT, { preset: 'conservador', intent: 'publicar' });
    const row = db.prepare('SELECT intent FROM agent_runs WHERE id = ?').get(declared.id) as { intent: string | null };
    expect(row.intent).toBe('publicar');
    const empty = createAgentRun(TENANT, { preset: 'conservador' });
    const rowEmpty = db.prepare('SELECT intent FROM agent_runs WHERE id = ?').get(empty.id) as { intent: string | null };
    expect(rowEmpty.intent).toBeNull();
  });

  it('resume tras replan conserva la intencion persistida: la allowlist no voltea a mitad de corrida', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    let f1Calls = 0;
    let t1Calls = 0;
    // f1 (list_drafts, permitida en publicar) falla 2 veces y luego completa;
    // t1 (get_publication_status, SOLO de publicar) solo puede ejecutar si la
    // intencion efectiva sigue siendo 'publicar' tras el resume.
    const executor: V2NodeExecutor = async (ctx) => {
      if (ctx.nodeId === 'f1') {
        f1Calls++;
        if (f1Calls <= 2) return { ok: false, error: 'falla transitoria' };
        return { ok: true, value: 'ok' };
      }
      t1Calls++;
      return { ok: true, value: 'estado' };
    };
    const graph: V2Graph = {
      nodes: [
        { id: 'f1', type: 'tool', config: { tool: 'list_drafts', arguments: {} } },
        { id: 't1', type: 'tool', config: { tool: 'get_publication_status', arguments: {} }, depends_on: ['f1'] },
      ],
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: executor },
      preset: 'equilibrado',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'publicar',
    });
    // f1 agoto sus 2 intentos -> replan -> paused. t1 ni arranco.
    expect(outcome.status).toBe('paused');
    expect(f1Calls).toBe(2);
    expect(t1Calls).toBe(0);
    // La intencion quedo persistida con la corrida.
    const row = db.prepare('SELECT intent FROM agent_runs WHERE id = ?').get(outcome.runId) as { intent: string | null };
    expect(row.intent).toBe('publicar');

    // Resume SIN pasar intent: si la re-derivara a 'generar', t1 se denegaria.
    const resumed = await resumeAgentRun(outcome.runId, {
      tenantId: TENANT,
      graph,
      executors: { tool: executor },
      preset: 'equilibrado',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(f1Calls).toBe(3);
    expect(t1Calls).toBe(1);
    expect(resumed.status).toBe('completed');
    const denied = eventTypes(outcome.runId).find(
      (e) => e.type === 'agentic.node_failed' && String(e.payload.error ?? '').startsWith('tool_intent_denied')
    );
    expect(denied).toBeUndefined();
    expect(auditRowsForRun(outcome.runId)).toHaveLength(0);
  });

  it('resume con opts.intent en conflicto respeta la persistida (nunca la re-deriva)', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    let f1Calls = 0;
    let t1Calls = 0;
    const executor: V2NodeExecutor = async (ctx) => {
      if (ctx.nodeId === 'f1') {
        f1Calls++;
        if (f1Calls <= 2) return { ok: false, error: 'falla transitoria' };
        return { ok: true, value: 'ok' };
      }
      t1Calls++;
      return { ok: true, value: 'estado' };
    };
    const graph: V2Graph = {
      nodes: [
        { id: 'f1', type: 'tool', config: { tool: 'list_drafts', arguments: {} } },
        { id: 't1', type: 'tool', config: { tool: 'get_publication_status', arguments: {} }, depends_on: ['f1'] },
      ],
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: executor },
      preset: 'equilibrado',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'publicar',
    });
    expect(outcome.status).toBe('paused');

    // Resume declarando 'generar' (conflicto): la persistida gana.
    const resumed = await resumeAgentRun(outcome.runId, {
      tenantId: TENANT,
      graph,
      executors: { tool: executor },
      preset: 'equilibrado',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'generar',
    });
    expect(f1Calls).toBe(3);
    expect(t1Calls).toBe(1);
    expect(resumed.status).toBe('completed');
  });

  it('corrida vieja sin intencion persistida: el resume defaultea a generar como antes', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    // Simula una corrida previa a la columna intent: fila con NULL.
    const run = createAgentRun(TENANT, { preset: 'conservador' });
    expect(run.intent).toBeNull();
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'done' };
    };
    const outcome = await resumeAgentRun(run.id, {
      tenantId: TENANT,
      graph: toolGraph('schedule_post'),
      executors: { tool: executor },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    // Sin persistida ni declarada: 'generar', y schedule_post es de 'publicar'.
    expect(executed).toBe(0);
    expect(outcome.status).toBe('awaiting_human');
    const failed = eventTypes(run.id).find((e) => e.type === 'agentic.node_failed');
    expect(failed!.payload.error).toBe('tool_intent_denied:schedule_post');
    const rows = auditRowsForRun(run.id);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(String(rows[0].args_json)).intent).toBe('generar');
  });
});
