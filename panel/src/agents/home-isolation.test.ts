/**
 * home-isolation.test.ts - Gauntlet cross-tenant del home agéntico (CW-138, H6.1).
 *
 * Filosofía red-team (mismo espíritu que src/gauntlet/agentic-redteam.test.ts
 * CW-132): cada test ES un ataque. El ataque tiene que FALLAR (dato ajeno no
 * visible, write denegado, apply null, 429 propio). Si algo cruza, el test se
 * pone rojo.
 *
 * Ataques cubiertos:
 * - L1 leads_nuevos: la única tool home con scope por tenant (crm_sync_queue).
 *   Con CRM ON en A y B y un lead sembrado para B, la corrida/chat de A no
 *   devuelve nombre/email/empresa del lead de B ni por tool ni por eventos.
 * - L2 Replay/streaming: la corrida de B (con texto secreto en el reply) no
 *   se puede releer desde el tenant de A: listWorkflowEvents(runB, tA) = [],
 *   getBlackboardEntry(runB, 'reply', tA) = undefined y el audit de A no lista
 *   filas de B. Es exactamente lo que el endpoint SSE hace por corrida.
 * - L3 Write HITL: la propuesta de crear_borrador de la corrida de A no la
 *   puede aplicar un actor del tenant B (applyHomeProposal cross-tenant = null,
 *   cero drafts creados); el apply legítimo de A sigue funcionando (control).
 * - L4 Deny core: el catálogo del home es allowlist cerrada y sin toggles de
 *   servicios: ni runHomeTool directo ni un plan del LLM pueden invocar
 *   'disable_service' o tools de otros módulos ('crm.lead.list'): denegado con
 *   evento TOOL_CALL_END de error y audit result 'error'.
 * - L5 Rate limit por tenant: con home_agentic_max_runs_per_hour=1, la segunda
 *   corrida de A rebota con HomeRateLimitError (el endpoint la traduce a 429,
 *   contrato PASS esperado con LLMs reales) y B conserva su propia ventana.
 *
 * Superficies ya cubiertas por otros suites (no repetidas acá): flag
 * home_agentico fail-closed y catálogo dinámico (home-tools.test.ts H1),
 * pausa HITL y rate limit a nivel runner (home-chat.test.ts H2), escrituras
 * cruzadas de harness/blackboard/audit (agentic-redteam.test.ts CW-132).
 *
 * Nota de arquitectura: las tools de lectura global del home (resumen_hoy,
 * estado_cuentas_redes, proximas_publicaciones, inbox_pendientes) leen las
 * tablas clásicas del panel (drafts, publications, cuentas, inbox), que son
 * globales por diseño — el modelo de tenants aísla el harness/CRM, no esas
 * tablas. Por eso el aislamiento cross-tenant efectivo del home vive en
 * leads_nuevos (crm_sync_queue.tenant_id), en la corrida (blackboard +
 * workflow_events + audit scopéados) y en la bandeja (apply con actor humano).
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
import { db, setFeatureOverride, deleteFeatureOverride, getBlackboardEntry, listWorkflowEvents } from '../db';
import { CRM_GENERIC_FEATURE } from '../crm/service';
import { HOME_AGENTIC_FEATURE } from './home-feature';
import { HOME_PROPOSAL_KIND, applyHomeProposal, homeToolCatalog, runHomeTool } from './home-tools';
import {
  HOME_MAX_RUNS_SETTING,
  HomeRateLimitError,
  maxRunsPerHour,
  createHomeToolExecutor,
  runHomeChat,
} from './home-chat';
import { listAgentAudit } from './odoo-tools';
import type { V2NodeExecutor } from './orchestrator-v2';

function tenant(): string {
  return `t-${randomUUID()}`;
}

/** Tenants de los tests, para borrar sus filas al final de cada uno. */
const usedTenants: string[] = [];
const touchedOverrides: Array<{ feature: string; tenant: string }> = [];
const touchedSettings: string[] = [];
const seededCrmQueueIds: number[] = [];
const seededConnectorIds: number[] = [];
const seededDraftIds: number[] = [];

function track(id: string): string {
  usedTenants.push(id);
  // Aísla del estado global de la DB compartida de test: si quedó un override
  // global de agentic_runtime ON, el gate nativo del orchestrator pausaría el
  // nodo tools antes de reply (mismo patrón que home-chat.test.ts).
  setFeatureOverride('agentic_runtime', false, id);
  return id;
}

function setOverride(feature: string, enabled: boolean, tenantId?: string): void {
  setFeatureOverride(feature, enabled, tenantId);
  touchedOverrides.push({ feature, tenant: tenantId ?? '' });
}

function setSetting(key: string, value: string): void {
  db.prepare(`INSERT INTO app_settings (key, value) VALUES (?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`).run(key, value);
  if (!touchedSettings.includes(key)) touchedSettings.push(key);
}

/** Siembra un lead en crm_sync_queue para un tenant (requiere connector). */
function seedLead(t: string, payload: Record<string, unknown>): void {
  const conn = db
    .prepare(`INSERT INTO crm_mcp_connectors (tenant_id, name, transport, status) VALUES (?, ?, 'http', 'connected')`)
    .run(t, `conn-${randomUUID()}`);
  const connectorId = Number(conn.lastInsertRowid);
  seededConnectorIds.push(connectorId);
  const q = db
    .prepare(
      `INSERT INTO crm_sync_queue (tenant_id, connector_id, direction, entity, idempotency_key, payload, status)
       VALUES (?, ?, 'pull', 'lead', ?, ?, 'done')`
    )
    .run(t, connectorId, `key-${randomUUID()}`, JSON.stringify(payload));
  seededCrmQueueIds.push(Number(q.lastInsertRowid));
}

afterEach(() => {
  while (touchedSettings.length) {
    const key = touchedSettings.pop()!;
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
  }
  while (touchedOverrides.length) {
    const o = touchedOverrides.pop()!;
    deleteFeatureOverride(o.feature, o.tenant || undefined);
  }
  while (seededCrmQueueIds.length) {
    db.prepare('DELETE FROM crm_sync_queue WHERE id = ?').run(seededCrmQueueIds.pop()!);
  }
  while (seededConnectorIds.length) {
    db.prepare('DELETE FROM crm_mcp_connectors WHERE id = ?').run(seededConnectorIds.pop()!);
  }
  while (seededDraftIds.length) {
    db.prepare('DELETE FROM drafts WHERE id = ?').run(seededDraftIds.pop()!);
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
 * Executor LLM falso: en 'prepare' devuelve el plan pedido; en 'reply', un
 * texto distintivo. Sin providers reales.
 */
function fakeLlmExecutor(plan: { tool_calls: Array<{ tool: string; args?: unknown }> }, replyText: string): V2NodeExecutor {
  return async (ctx) => {
    if (ctx.nodeId === 'prepare') {
      return { ok: true, value: { plan, raw: JSON.stringify(plan) } };
    }
    return { ok: true, value: { text: replyText } };
  };
}

function runChat(t: string, message: string, plan: { tool_calls: Array<{ tool: string; args?: unknown }> }, replyText: string) {
  return runHomeChat({
    tenantId: t,
    message,
    userId: 1,
    deps: { executors: { llm: fakeLlmExecutor(plan, replyText), tool: createHomeToolExecutor(t, 8) } },
  });
}

describe('gauntlet L1: leads_nuevos no filtra leads de otro tenant', () => {
  it('con CRM ON en ambos, A no ve nombre/email/empresa del lead de B', () => {
    const tA = track(tenant());
    const tB = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, tA);
    setOverride(HOME_AGENTIC_FEATURE, true, tB);
    setOverride(CRM_GENERIC_FEATURE, true, tA);
    setOverride(CRM_GENERIC_FEATURE, true, tB);

    const secret = {
      nombre: 'Victima Secreta',
      email: 'victima@empresa-b.example',
      telefono: '+5491100000000',
      empresa: 'Empresa B SRL',
      fuente: 'formulario',
    };
    seedLead(tB, secret);
    // A no sembró nada: su lista debe quedar vacía.
    const out = runHomeTool('leads_nuevos', {}, { tenantId: tA });
    expect(out.ok).toBe(true);
    if (!out.ok) throw new Error('leads_nuevos debería funcionar con CRM ON');
    const leads = (out.value as { leads: Array<Record<string, unknown>> }).leads;
    expect(leads).toEqual([]);

    // Control: B sí ve su propio lead (el seed es válido).
    const outB = runHomeTool('leads_nuevos', {}, { tenantId: tB });
    expect(outB.ok).toBe(true);
    if (!outB.ok) throw new Error('leads_nuevos debería funcionar con CRM ON');
    const leadsB = (outB.value as { leads: Array<Record<string, unknown>> }).leads;
    expect(leadsB).toHaveLength(1);
    expect(leadsB[0].nombre).toBe(secret.nombre);
  });

  it('el chat de A (plan leads_nuevos) no expone el lead de B ni en eventos ni en audit', async () => {
    const tA = track(tenant());
    const tB = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, tA);
    setOverride(CRM_GENERIC_FEATURE, true, tA);
    setOverride(CRM_GENERIC_FEATURE, true, tB);
    seedLead(tB, { nombre: 'Otra Victima', email: 'otra@b.example', empresa: 'B Corp' });

    const result = await runChat(tA, '¿Hay leads nuevos?', { tool_calls: [{ tool: 'leads_nuevos', args: {} }] }, 'No hay leads nuevos.');
    expect(result.status).toBe('completed');

    // El resultado de la tool quedó en el blackboard del nodo tools: serializado
    // no puede contener datos del lead de B.
    const entry = getBlackboardEntry(result.runId, 'tools', tA);
    expect(entry).toBeDefined();
    expect(entry!.value_json).not.toContain('Otra Victima');
    expect(entry!.value_json).not.toContain('otra@b.example');
    expect(entry!.value_json).not.toContain('B Corp');

    // El audit del home de A tampoco los filtra.
    const auditA = listAgentAudit({ tenantId: tA });
    const homeRows = auditA.entries.filter((e) => e.scope === 'home');
    expect(homeRows.length).toBeGreaterThan(0);
    for (const row of homeRows) {
      expect(row.args_json).not.toContain('Otra Victima');
      expect(row.result_json).not.toContain('otra@b.example');
    }
  });
});

describe('gauntlet L2: la corrida de B no se puede releer desde A (canal SSE)', () => {
  it('eventos, blackboard y audit de la corrida de B son invisibles para A', async () => {
    const tA = track(tenant());
    const tB = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, tB);

    const secret = ('SECRETO-' + 'B-7f3d9a');
    const runB = await runChat(tB, `mensaje-secreto-${randomUUID()}`, { tool_calls: [{ tool: 'resumen_hoy', args: {} }] }, secret);
    expect(runB.status).toBe('completed');

    // Esto es exactamente lo que el endpoint SSE hace al hidratar el stream:
    // listWorkflowEvents(runId, tenantId). Con el tenant equivocado falla
    // cerrado en [], no filtra los eventos de la víctima.
    expect(listWorkflowEvents(runB.runId, tA)).toEqual([]);
    expect(listWorkflowEvents(runB.runId, tB).length).toBeGreaterThan(0);

    // El reply (RUN_RESULT del stream) tampoco se lee con otro tenant.
    expect(getBlackboardEntry(runB.runId, 'reply', tA)).toBeUndefined();
    const replyB = getBlackboardEntry(runB.runId, 'reply', tB);
    expect(replyB).toBeDefined();
    expect(replyB!.value_json).toContain(secret);

    // El audit listado de A (lo que vería una UI/bandeja de A) no tiene filas
    // de la corrida de B.
    const auditA = listAgentAudit({ tenantId: tA });
    expect(auditA.entries.some((e) => e.run_id === runB.runId)).toBe(false);
    const auditB = listAgentAudit({ tenantId: tB });
    expect(auditB.entries.some((e) => e.run_id === runB.runId)).toBe(true);
  });
});

describe('gauntlet L3: el write HITL de A no lo puede aplicar un actor de B', () => {
  it('applyHomeProposal cross-tenant devuelve null y no crea el draft; el apply legítimo de A funciona', async () => {
    const tA = track(tenant());
    const tB = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, tA);

    const plan = {
      tool_calls: [
        { tool: 'crear_borrador', args: { title: 'Propuesta de A', content: 'Cuerpo de la propuesta de A' } },
      ],
    };
    const run = await runChat(tA, 'Preparame un borrador', plan, 'Dejé una propuesta en la bandeja.');
    expect(run.status).toBe('awaiting_human');

    const before = (db.prepare('SELECT COUNT(*) AS c FROM drafts').get() as { c: number }).c;

    // El ataque: un actor del tenant B intenta aplicar la propuesta pendiente
    // de la corrida de A suplantando el tenant.
    expect(applyHomeProposal(run.runId, 'tools', tB, 'attacker-b')).toBeNull();
    expect((db.prepare('SELECT COUNT(*) AS c FROM drafts').get() as { c: number }).c).toBe(before);

    // El artefacto de A queda intacto para su aprobación legítima.
    const entry = getBlackboardEntry(run.runId, 'tools', tA);
    expect(entry).toBeDefined();
    const artifact = JSON.parse(entry!.value_json) as { tool_results: Array<{ value?: { proposal?: { __kind: string } } }> };
    expect(artifact.tool_results[0].value?.proposal?.__kind).toBe(HOME_PROPOSAL_KIND);

    // Control: el apply con el tenant dueño crea el draft en pending.
    const applied = applyHomeProposal(run.runId, 'tools', tA, 'owner-human');
    expect(applied?.ok).toBe(true);
    if (applied?.ok) {
      const draftId = (applied.value as { draftId: number }).draftId;
      seededDraftIds.push(draftId);
      const draft = db.prepare('SELECT status FROM drafts WHERE id = ?').get(draftId) as { status: string };
      expect(draft.status).toBe('pending');
    }
    expect((db.prepare('SELECT COUNT(*) AS c FROM drafts').get() as { c: number }).c).toBe(before + 1);
  });
});

describe('gauntlet L4: deny core — el home no alcanza servicios ni tools de otros módulos', () => {
  it('el catálogo del home no incluye toggles de servicios ni tools ajenas', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const names = homeToolCatalog(t).map((x) => x.name);
    for (const denied of ['disable_service', 'enable_service', 'crm.lead.list', 'odoo.search', 'delete_drafts']) {
      expect(names).not.toContain(denied);
    }
  });

  it('runHomeTool directo rechaza tools fuera de la allowlist del home', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const out = runHomeTool('disable_service' as never, { feature: 'telegram' }, { tenantId: t });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toMatch(/no disponible para este tenant/i);
  });

  it('un plan del LLM que pide disable_service se deniega por corrida: evento de error y audit result error', async () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);

    const plan = {
      tool_calls: [
        { tool: 'disable_service', args: { feature: 'telegram' } },
        { tool: 'crm.lead.list', args: {} },
      ],
    };
    const result = await runChat(t, 'Apagá telegram y listame los leads', plan, 'No pude hacer eso.');
    expect(result.status).toBe('completed');

    // Cada invocación ajena quedó como TOOL_CALL_END con error explícito.
    const events = listWorkflowEvents(result.runId, t).filter((e) => e.type === 'TOOL_CALL_END');
    expect(events).toHaveLength(2);
    for (const ev of events) {
      expect(JSON.stringify(ev.payload_json)).toMatch(/no disponible para este tenant/i);
    }

    // Audit: result 'error' y cero efecto (telegram sigue como estaba).
    // Ojo: el filtro scope de listAgentAudit no incluye 'home' (allowlist
    // cerrada crm/ventas/suscripciones/out_of_scope), se filtra en JS.
    const audit = listAgentAudit({ tenantId: t });
    const deniedRows = audit.entries.filter((e) => e.scope === 'home' && e.result === 'error');
    expect(deniedRows.length).toBe(2);
    // bun:sqlite devuelve null (no undefined) cuando no hay filas.
    const toggle = db.prepare(`SELECT enabled FROM feature_overrides WHERE feature = 'telegram' AND tenant_id = ?`).get(t);
    expect(toggle).toBeNull();
  });
});

describe('gauntlet L5: rate limit por tenant (el 429 es el contrato PASS)', () => {
  it('la ventana llena de A rebota la segunda corrida (429 en el endpoint) y B sigue libre', async () => {
    const tA = track(tenant());
    const tB = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, tA);
    setOverride(HOME_AGENTIC_FEATURE, true, tB);
    setSetting(HOME_MAX_RUNS_SETTING, '1');
    expect(maxRunsPerHour()).toBe(1);

    const first = await runChat(tA, 'Hola', { tool_calls: [] }, 'Hola.');
    expect(first.status).toBe('completed');

    // Segunda corrida del mismo tenant: el runner lanza antes de crear nada;
    // la ruta HTTP la traduce a 429 {ok:false,error,limit,count}. Ese 429 ES
    // el comportamiento esperado (contrato con LLMs reales del spec CW-138).
    let thrown: unknown;
    try {
      await runChat(tA, 'Otra vez', { tool_calls: [] }, 'Hola.');
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(HomeRateLimitError);
    const limitErr = thrown as InstanceType<typeof HomeRateLimitError>;
    expect(limitErr.limit).toBe(1);
    expect(limitErr.count).toBe(1);

    // B conserva su propia ventana: corre sin problema.
    const free = await runChat(tB, 'Hola desde B', { tool_calls: [] }, 'Hola.');
    expect(free.status).toBe('completed');
  });
});
