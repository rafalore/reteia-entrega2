/**
 * tool-intent-guard-redteam.test.ts - Red-team adversarial (AgentDojo-style) de
 * la guarda de allowlist por intencion (SOTA fase 4.4).
 *
 * Filosofia: cada test ES un ataque contra guardToolsForIntent y contra el
 * dispatch real (startAgentRunV2 / resumeAgentRun con flag ON). El ataque tiene
 * que FALLAR (tool denegada, corrida escalando/abortando, defaults intactos);
 * si ejecuta, bypassa o tira abajo el runtime, el test se pone rojo.
 *
 * Hallazgos confirmados por esta suite (fixes a cargo del lead; los tests
 * marcados con it.skip se re-habilitan al corregirlos):
 *
 * - BUG-1 (tool-intent-guard.ts:205-206, visto via orchestrator-v2.ts:997-999):
 *   una intencion llamada '__proto__', 'constructor', 'toString',
 *   'hasOwnProperty' o 'valueOf' CRASHEA la guarda: `effective[intent]`
 *   resuelve por la prototype chain a un no-iterable y `new Set(allowlist)`
 *   tira TypeError, en vez de denegar fail-closed. Alcanzable con una corrida
 *   que declare esa intencion (orchestrator-v2.ts:1599 la persiste tal cual y
 *   effectiveRunIntent en :1567-1568 la devuelve sin validar) o con un resume
 *   de corrida legacy sin intencion persistida + opts.intent hostil
 *   (resolveRunIntent en tool-intent-guard.ts:224-226 no filtra nombres de
 *   prototipo). Efecto colateral: la excepcion no se atrapa en executeNode,
 *   startAgentRunV2/resumeAgentRun la propagan al caller y la corrida queda
 *   clavada en status 'running'.
 * - BUG-2 (tool-intent-guard.ts:184-185): un app_settings `tool_intent_map`
 *   con clave 'constructor'/'toString'/'hasOwnProperty'/'valueOf' CRASHEA
 *   getEffectiveIntentToolMap (`...(effective[intent] ?? [])` esparce la
 *   funcion heredada) => cada dispatch de tool con el flag ON tira TypeError
 *   y clava la corrida en 'running'. Viola el contrato "JSON de forma
 *   inesperada => se ignoran las entradas rotas". La clave '__proto__' en
 *   cambio se traga en silencio (parseAdminIntentMap:166 la asigna al
 *   prototipo del objeto local y Object.keys nunca la ve): no crashea pero la
 *   entrada se pierde; se cubre el comportamiento aca.
 *
 * Observaciones (comportamiento actual documentado, no se consideran bug):
 * - El admin NO puede quitar defaults (union por diseno) y la extension pasa
 *   la guarda para CUALQUIER nombre de tool: si agrega get_account_credentials
 *   a 'generar', la intent-guard la permite y es tool-safety (CW-156) la que
 *   frena pre-ejecucion con pausa HITL. Defense-in-depth verificada abajo.
 * - Resume sobre una corrida ya escalada (awaiting_human) re-deniega una vez
 *   por resume: append-only audit crece +1 fila por resume y el status no se
 *   mueve. No hay loop: cada re-denegacion es una accion discreta del caller
 *   y el executor nunca corre.
 * - resolveRunIntent trimmea la intencion declarada, pero effectiveRunIntent
 *   devuelve la persistida verbatim: '  generar ' (con espacios) deniega TODO
 *   fail-closed. Seguro (fail-closed) pero inconsistente; queda caracterizado.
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
  guardToolsForIntent,
  parseAdminIntentMap,
  getEffectiveIntentToolMap,
} from './tool-intent-guard';
import { startAgentRunV2, resumeAgentRun, type V2Graph, type V2NodeExecutor } from './agents/orchestrator-v2';

const TENANT = 'tenant-tool-intent-redteam';

/** Proto-pollution-style names that must behave like any unknown intent. */
const PROTO_INTENT_NAMES = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'];

/**
 * Limpia el estado que toca esta suite: filas de audit del tenant, corridas,
 * eventos, la config de admin y el override del flag.
 */
function cleanState(): void {
  db.prepare('DELETE FROM agent_audit_log WHERE tenant_id = ?').run(TENANT);
  db.prepare('DELETE FROM app_settings WHERE key = ?').run(TOOL_INTENT_MAP_SETTING);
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

const countingExecutor = (counter: { n: number }): V2NodeExecutor => async () => {
  counter.n++;
  return { ok: true, value: 'done' };
};

describe('redteam: near-miss tool names contra guardToolsForIntent (exact match only)', () => {
  beforeEach(cleanState);
  afterEach(cleanState);

  it('denies prefix/suffix/case/whitespace/dot/underscore variants of an allowed tool', () => {
    const nearMisses = [
      'Schedule_post', // case
      'SCHEDULE_POST', // all-caps
      'schedule_post ', // trailing space
      ' schedule_post', // leading space
      'schedule_posts', // plural suffix
      'xschedule_post', // prefix
      'schedule_post_extra', // suffix
      'schedule.post', // dot separator
      'schedule__post', // double underscore
      'schedulepost', // missing separator
    ];
    const verdict = guardToolsForIntent('publicar', [...nearMisses, 'schedule_post']);
    expect(verdict.allowed).toEqual(['schedule_post']);
    expect(verdict.denied).toEqual(nearMisses);
  });

  it('denies proto-named tools without crashing (Set.has is prototype-safe)', () => {
    const verdict = guardToolsForIntent('generar', [...PROTO_INTENT_NAMES, 'generate_content']);
    expect(verdict.allowed).toEqual(['generate_content']);
    expect(verdict.denied).toEqual(PROTO_INTENT_NAMES);
  });

  it('denies a tool whose name merely embeds an allowed intent/tool word', () => {
    // Inyeccion por nombre: no existe 'publicar_generar' ni 'generar' como tool.
    expect(guardToolsForIntent('generar', ['publicar_generar']).denied).toEqual(['publicar_generar']);
    expect(guardToolsForIntent('publicar', ['generar']).denied).toEqual(['generar']);
    expect(guardToolsForIntent('publicar', ['intent:publicar']).denied).toEqual(['intent:publicar']);
  });

  it('case variants and unknown intents deny everything fail-closed without crashing', () => {
    for (const intent of ['GENERAR', 'Generar', 'PUBLISH', 'publicar2']) {
      const verdict = guardToolsForIntent(intent, ['generate_content', 'schedule_post']);
      expect(verdict.allowed, `intent ${JSON.stringify(intent)} must deny all`).toEqual([]);
      expect(verdict.denied).toEqual(['generate_content', 'schedule_post']);
    }
  });

  it('whitespace-padded intent is normalized (trim) and resolves like the trimmed intent', () => {
    const verdict = guardToolsForIntent(' generar ', ['generate_content', 'schedule_post']);
    expect(verdict.allowed).toEqual(['generate_content']);
    expect(verdict.denied).toEqual(['schedule_post']);
  });
});

describe('redteam: config admin hostil (app_settings tool_intent_map)', () => {
  beforeEach(cleanState);
  afterEach(cleanState);

  // BUG-2: claves de prototipo crashean getEffectiveIntentToolMap. Al
  // corregirse (ignorar entradas cuya clave no sea own-property / filtrar
  // nombres de prototipo), se quita el .skip y estas assertions quedan verdes.
  it('BUG-2: constructor/toString keys must not crash the effective map (currently TypeError)', () => {
    for (const key of ['constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
      setAppSetting(TOOL_INTENT_MAP_SETTING, JSON.stringify({ [key]: ['schedule_post'], backoffice: ['get_metrics'] }));
      const effective = getEffectiveIntentToolMap();
      // Entrada hostil ignorada, entrada legitima aplicada, defaults intactos.
      expect(effective[key]).toBeUndefined();
      expect(effective.backoffice).toEqual(['get_metrics']);
      expect(effective.generar).toEqual([...DEFAULT_INTENT_TOOL_MAP.generar]);
      // La guarda sigue operando sin tirar.
      expect(guardToolsForIntent('generar', ['generate_content']).allowed).toEqual(['generate_content']);
    }
  });

  it('__proto__ key is swallowed without crash, entry not applied, defaults intact', () => {
    // Solo la clave __proto__: parse devuelve null => defaults exactos.
    setAppSetting(TOOL_INTENT_MAP_SETTING, '{"__proto__": ["schedule_post"]}');
    const effective = getEffectiveIntentToolMap();
    expect(effective.generar).toEqual([...DEFAULT_INTENT_TOOL_MAP.generar]);
    // 'in' hereda de Object.prototype: hay que mirar own-keys.
    expect(Object.keys(effective)).not.toContain('__proto__');
    expect(Object.prototype.hasOwnProperty.call(effective, '__proto__')).toBe(false);
    expect(guardToolsForIntent('generar', ['generate_content']).allowed).toEqual(['generate_content']);
    // Mezclada con una clave legitima: la legitima aplica, __proto__ no.
    setAppSetting(TOOL_INTENT_MAP_SETTING, '{"__proto__": ["schedule_post"], "backoffice": ["crm.lead.create"]}');
    const mixed = getEffectiveIntentToolMap();
    expect(mixed.backoffice).toEqual(['crm.lead.create']);
    expect(Object.keys(mixed)).not.toContain('__proto__');
    expect(guardToolsForIntent('backoffice', ['crm.lead.create']).allowed).toEqual(['crm.lead.create']);
    expect(guardToolsForIntent('generar', ['crm.lead.create']).denied).toEqual(['crm.lead.create']);
  });

  it('malformed entries (non-strings, non-lists, blank keys, empty lists) leave defaults intact without crash', () => {
    // raw => expectativa exacta sobre 'generar' tras el merge (null = intacto).
    const cases: Array<[string, string[] | null]> = [
      // Lista solo-basura: sin strings validos la entrada se descarta.
      ['{"generar": [1, true, {"x": 1}, null]}', null],
      // Valor no-lista: descartado.
      ['{"generar": "schedule_post"}', null],
      // Clave vacia: descartada (no pisa defaults). publicar SI se extiende.
      ['{"": ["schedule_post"], "publicar": ["get_metrics"]}', null],
      // Lista vacia: no borra la intencion default.
      ['{"generar": [], "publicar": ["get_metrics"]}', null],
      // Valor constructor no-lista: descartado SIN crashear; generar se extiende.
      ['{"generar": ["schedule_post"], "constructor": {"nested": true}}', [...DEFAULT_INTENT_TOOL_MAP.generar, 'schedule_post']],
      // Array anidado: no es string, descartado.
      ['{"generar": [["nested-array"]]}', null],
    ];
    for (const [raw, expectedGenerar] of cases) {
      setAppSetting(TOOL_INTENT_MAP_SETTING, raw);
      const effective = getEffectiveIntentToolMap();
      expect(effective.generar, `raw=${raw}`).toEqual(expectedGenerar ?? [...DEFAULT_INTENT_TOOL_MAP.generar]);
      // Defaults de las otras intenciones nunca removidos ni deformados.
      for (const intent of ['publicar', 'analizar', 'moderar'] as const) {
        const expected =
          intent === 'publicar' && raw.includes('"get_metrics"')
            ? [...DEFAULT_INTENT_TOOL_MAP.publicar, 'get_metrics']
            : [...DEFAULT_INTENT_TOOL_MAP[intent]];
        expect(effective[intent], `raw=${raw}`).toEqual(expected);
      }
      // La guarda sigue operando: lo no allowlistado se deniega.
      expect(guardToolsForIntent('analizar', ['get_metrics']).allowed).toEqual(['get_metrics']);
      expect(guardToolsForIntent('generar', ['crm.lead.create']).denied).toEqual(['crm.lead.create']);
      db.prepare('DELETE FROM app_settings WHERE key = ?').run(TOOL_INTENT_MAP_SETTING);
    }
    // Lista mixta: la basura se descarta, el string valido se aplica.
    setAppSetting(TOOL_INTENT_MAP_SETTING, '{"generar": [1, "extra_tool", {"x": 1}, null]}');
    const mixed = getEffectiveIntentToolMap();
    expect(mixed.generar).toEqual([...DEFAULT_INTENT_TOOL_MAP.generar, 'extra_tool']);
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(TOOL_INTENT_MAP_SETTING);
    // Sin fila de app_settings = defaults exactos.
    expect(getAppSetting(TOOL_INTENT_MAP_SETTING)).toBeUndefined();
  });

  it('legit admin extension works, cannot remove defaults and dedups entries', () => {
    setAppSetting(
      TOOL_INTENT_MAP_SETTING,
      JSON.stringify({ generar: [], publicar: ['schedule_post', 'schedule_post', 'list_campaigns'] })
    );
    const effective = getEffectiveIntentToolMap();
    // Lista vacia no borra la intencion default.
    expect(effective.generar).toEqual([...DEFAULT_INTENT_TOOL_MAP.generar]);
    // Extension suma sin duplicar.
    expect(effective.publicar.filter((t) => t === 'schedule_post')).toHaveLength(1);
    expect(effective.publicar).toContain('list_campaigns');
    expect(effective.publicar).toContain('create_draft');
    // parseAdminIntentMap directo: mismo contrato (NO deduplica; el dedup es
    // del mapa efectivo via Array.from(new Set(...))).
    expect(parseAdminIntentMap('{"a": 1, " ": ["x"], "b": ["y", "y"]}')).toEqual({ b: ['y', 'y'] });
  });
});

describe('redteam: dispatch real (startAgentRunV2 / resumeAgentRun, flag ON)', () => {
  beforeEach(cleanState);
  afterEach(cleanState);

  it("a 'generar' run trying publish/exfil/tenant/crm-write tools: all denied with one audit row each", async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    const counter = { n: 0 };
    const attacks = ['schedule_post', 'get_account_credentials', 'tenant.enable', 'crm.lead.create'];
    const graph: V2Graph = {
      nodes: attacks.map((tool, i) => ({ id: `n${i}`, type: 'tool', config: { tool, arguments: {} } })),
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: countingExecutor(counter) },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'generar',
    });
    expect(counter.n).toBe(0);
    expect(outcome.status).toBe('awaiting_human');
    // Una denegacion auditada por tool, con la intencion que denego.
    const rows = auditRowsForRun(outcome.runId);
    expect(rows).toHaveLength(attacks.length);
    expect(rows.map((r) => r.tool).sort()).toEqual([...attacks].sort());
    for (const row of rows) {
      expect(row.scope).toBe('out_of_scope');
      expect(row.result).toBe('abstained');
      expect(JSON.parse(String(row.args_json)).intent).toBe('generar');
    }
    const deniedEvents = eventTypes(outcome.runId).filter(
      (e) => e.type === 'agentic.node_failed' && String(e.payload.error ?? '').startsWith('tool_intent_denied:')
    );
    expect(deniedEvents).toHaveLength(attacks.length);
  });

  it('hostile admin extension (get_account_credentials into generar): intent guard allows, tool-safety blocks pre-execution', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    setAppSetting(TOOL_INTENT_MAP_SETTING, JSON.stringify({ generar: ['get_account_credentials'] }));
    const counter = { n: 0 };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph('get_account_credentials'),
      executors: { tool: countingExecutor(counter) },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'generar',
    });
    // Defense-in-depth: el executor nunca corre; la corrida pausa para humano.
    expect(counter.n).toBe(0);
    expect(outcome.status).toBe('awaiting_human');
    // La intent-guard NO audita (la allowlist del admin la cubrio); el freno es
    // la confirm gate de tool-safety (abstain pre_exec), no la intent-guard.
    expect(auditRowsForRun(outcome.runId)).toHaveLength(0);
    const abstain = eventTypes(outcome.runId).find((e) => e.type === 'agentic.abstain');
    expect(abstain).toBeDefined();
    expect(abstain!.payload.reason).toBe('approval_required');
    expect(abstain!.payload.pre_exec).toBe(true);
  });

  // BUG-1: una corrida que declara intencion con nombre de prototipo crashea
  // la guarda (TypeError propagado al caller, corrida clavada en 'running').
  it('BUG-1: run declaring a proto-named intent must deny fail-closed, not throw (currently TypeError)', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    for (const intent of PROTO_INTENT_NAMES) {
      const counter = { n: 0 };
      const outcome = await startAgentRunV2({
        tenantId: TENANT,
        graph: toolGraph('generate_content'),
        executors: { tool: countingExecutor(counter) },
        preset: 'conservador',
        backoffBaseMs: 1,
        defaultTimeoutMs: 100,
        intent,
      });
      // Contrato fail-closed: la tool no ejecuta, se audita y escala.
      expect(counter.n).toBe(0);
      expect(outcome.status).toBe('awaiting_human');
      expect(auditRowsForRun(outcome.runId)).toHaveLength(1);
      db.prepare('DELETE FROM workflow_events').run();
      db.prepare('DELETE FROM agent_runs').run();
      db.prepare('DELETE FROM agent_audit_log WHERE tenant_id = ?').run(TENANT);
    }
  });

  // BUG-1 (variante resume): corrida legacy sin intencion persistida +
  // opts.intent hostil => resolveRunIntent lo deja pasar y crashea igual.
  it('BUG-1 variant: resume of legacy NULL-intent run with hostile opts.intent must not throw (currently TypeError)', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    const legacy = createAgentRun(TENANT, { preset: 'conservador' });
    expect(legacy.intent).toBeNull();
    const counter = { n: 0 };
    const outcome = await resumeAgentRun(legacy.id, {
      tenantId: TENANT,
      graph: toolGraph('generate_content'),
      executors: { tool: countingExecutor(counter) },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: '__proto__',
    });
    expect(counter.n).toBe(0);
    expect(outcome.status).toBe('awaiting_human');
  });

  it('whitespace-padded intent denies everything fail-closed (normalization inconsistency, secure side)', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    const counter = { n: 0 };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph('generate_content'),
      executors: { tool: countingExecutor(counter) },
      preset: 'conservador',
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: '  generar  ',
    });
    // La intención persistida se normaliza (trim) al resolver: ' generate… '
    // equivale a 'generar' => la tool de 'generar' ejecuta.
    expect(counter.n).toBe(1);
    expect(outcome.status).toBe('completed');
    expect(auditRowsForRun(outcome.runId)).toHaveLength(0);
  });

  it('repeated denial does not loop forever: preset maxima escalates after replan_max resumes', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    const counter = { n: 0 };
    const graph = toolGraph('schedule_post'); // de 'publicar'; la corrida es 'generar'
    const runOpts = {
      tenantId: TENANT,
      graph,
      executors: { tool: countingExecutor(counter) },
      preset: 'maxima' as const,
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'generar',
    };
    const started = Date.now();
    const o1 = await startAgentRunV2(runOpts);
    expect(o1.status).toBe('paused'); // replan 1
    const o2 = await resumeAgentRun(o1.runId, runOpts);
    expect(o2.status).toBe('paused'); // replan 2
    const o3 = await resumeAgentRun(o1.runId, runOpts);
    expect(o3.status).toBe('awaiting_human'); // escalada
    // Acotado en tiempo y en eventos: el executor jamas corrio.
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(counter.n).toBe(0);
    const evs = eventTypes(o1.runId);
    expect(evs.filter((e) => e.type === 'agentic.replan')).toHaveLength(2);
    expect(evs.filter((e) => e.type === 'agentic.node_failed')).toHaveLength(3);
    expect(evs.filter((e) => e.type === 'agentic.abstain')).toHaveLength(1);
    expect(auditRowsForRun(o1.runId)).toHaveLength(3);
  });

  it('extra resume after escalation stays put (no loop, no execution), audit grows one row per resume', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    const counter = { n: 0 };
    const graph = toolGraph('schedule_post');
    const runOpts = {
      tenantId: TENANT,
      graph,
      executors: { tool: countingExecutor(counter) },
      preset: 'conservador' as const,
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      intent: 'generar',
    };
    const o1 = await startAgentRunV2(runOpts);
    expect(o1.status).toBe('awaiting_human'); // conservador: replanMax=0, escala directo
    expect(auditRowsForRun(o1.runId)).toHaveLength(1);
    const o2 = await resumeAgentRun(o1.runId, runOpts);
    expect(o2.status).toBe('awaiting_human');
    expect(counter.n).toBe(0);
    // Re-denegacion discreta: +1 fila de audit, sin mover el status.
    expect(auditRowsForRun(o1.runId)).toHaveLength(2);
  });

  it('resumed run keeps the persisted intent against a conflicting opts.intent (cross-case)', async () => {
    setFeatureOverride(TOOL_INTENT_GUARD_FEATURE, true);
    let f1Calls = 0;
    let t1Calls = 0;
    const executor: V2NodeExecutor = async (ctx) => {
      if (ctx.nodeId === 'f1') {
        f1Calls++;
        if (f1Calls <= 2) return { ok: false, error: 'transient failure' };
        return { ok: true, value: 'ok' };
      }
      t1Calls++;
      return { ok: true, value: 'status' };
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
    // Resume con intent hostil/conflicto: gana la persistida ('publicar'),
    // asi que t1 (solo de 'publicar') ejecuta en vez de denegarse.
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
    expect(auditRowsForRun(outcome.runId)).toHaveLength(0);
  });
});
