/**
 * home-tools.ts - Tools agénticas del home agéntico (CW-138, H1).
 *
 * Catálogo dinámico cross-módulo para el asistente del home: wrappers finos
 * sobre servicios existentes (cero lógica de negocio nueva), filtrados por los
 * módulos activos del tenant. Mismo mecanismo que leen los toggles manuales
 * (feature_overrides vía getFeatureOverride): no hay un sistema paralelo (ley
 * de service-tools, CW-106).
 *
 * Tools:
 * - resumen_hoy             (core)   KPIs/alertas/próximas del dashboard.
 * - estado_cuentas_redes    (core)   health check de cuentas conectadas.
 * - proximas_publicaciones  (core)   próximas N publicaciones del calendario.
 * - inbox_pendientes        (social_inbox ON)  conteo + últimos items.
 * - leads_nuevos            (crm_generic_mcp ON) últimos leads canonical.
 * - crear_borrador          (core, WRITE) propuesta HITL; nunca aplica efecto.
 *
 * Guardrails (mismas cualidades que CW-106):
 * - Cualquier write = propuesta con `requires: 'human_approval'`; el efecto
 *   real se aplica recién cuando un humano aprueba en la bandeja
 *   (/admin/agentic/approvals) vía applyHomeProposal. La tool no escribe en
 *   drafts ni en ninguna otra tabla, ni siquiera con approvedBy desde una
 *   corrida: el único caller de aplicación es la ruta de aprobación.
 * - Módulo apagado = tool ausente del catálogo del tenant: el executor la
 *   rechaza como desconocida para ese tenant.
 * - Nunca exponer credenciales: todo resultado pasa por un sanitizer recursivo
 *   que elimina claves token/secret/password/api_key/credential.
 * - Aislamiento por tenant inalterado: las lecturas usan el scope del tenant
 *   de la corrida (CW-94/CW-131.1).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  countSocialInboxItems,
  db,
  getBlackboardEntry,
  getFeatureOverride,
} from '../db';
import { getSocialInboxItems } from '../db';
import { getDashboardAccountHealth, getDashboardUpcomingPublications, loadDashboardSummary } from '../dashboard';
import { CRM_GENERIC_FEATURE } from '../crm/service';
import { serviceState } from './service-tools';
import { logger } from '../logger';

/**
 * @summary Nombres de las tools del home agéntico.
 */
export const HOME_TOOL_NAMES = [
  'resumen_hoy',
  'estado_cuentas_redes',
  'inbox_pendientes',
  'proximas_publicaciones',
  'leads_nuevos',
  'crear_borrador',
] as const;

export type HomeToolName = (typeof HOME_TOOL_NAMES)[number];

/**
 * @summary True cuando el nombre corresponde a una tool del home.
 */
export function isHomeTool(name: unknown): name is HomeToolName {
  return typeof name === 'string' && (HOME_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * @summary Item del catálogo tal como lo ve el agente.
 */
export interface HomeToolInfo {
  name: HomeToolName;
  description: string;
  /** true = write: solo propone (gate HITL), nunca aplica efecto directo. */
  write: boolean;
  /** Módulo que la habilita ('core' = siempre disponible con el flag home ON). */
  module: string;
}

/**
 * @summary Sanitizer recursivo: elimina claves que puedan portar credenciales
 * (token/secret/password/api_key/credential, cualquier nivel de anidación).
 */
export function sanitizeHomeValue(value: unknown, keyHint = ''): unknown {
  if (/token|secret|password|api_key|credential/i.test(keyHint)) return undefined;
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .map((v) => sanitizeHomeValue(v, keyHint))
      .filter((v) => v !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const clean = sanitizeHomeValue(v, k);
      if (clean !== undefined) out[k] = clean;
    }
    return out;
  }
  return value;
}

/**
 * @summary Catálogo dinámico del tenant: una tool por módulo activo.
 * @description Las tools core (dashboard/calendario/composer) siempre están;
 * inbox_pendientes exige social_inbox ON y leads_nuevos exige CRM genérico ON
 * (mismo override que leen los toggles manuales). crear_borrador siempre está:
 * es write y por lo tanto siempre propone, nunca aplica.
 * @param tenantId - Scope de estado: fila del tenant con fallback global
 *   (CW-131.1); 'default'/undefined es el owner (fila global).
 */
export function homeToolCatalog(tenantId?: string): HomeToolInfo[] {
  const scope = tenantId && tenantId !== 'default' ? tenantId : undefined;
  const catalog: HomeToolInfo[] = [
    {
      name: 'resumen_hoy',
      description: 'Resumen de hoy: métricas clave, alertas pendientes, salud de cuentas y próximas publicaciones.',
      write: false,
      module: 'core',
    },
    {
      name: 'estado_cuentas_redes',
      description: 'Estado de conexión de cada cuenta de redes sociales (ok, por vencer, error o inactiva).',
      write: false,
      module: 'core',
    },
    {
      name: 'proximas_publicaciones',
      description: 'Próximas publicaciones programadas del calendario (argumento opcional limit, default 5, máx. 10).',
      write: false,
      module: 'core',
    },
    {
      name: 'crear_borrador',
      description: 'Propone un borrador de publicación (title, content, category, keywords, network). NUNCA publica: queda como propuesta para que una persona lo apruebe en la bandeja.',
      write: true,
      module: 'core',
    },
  ];
  if (serviceState('social_inbox', scope) === 'on') {
    catalog.splice(3, 0, {
      name: 'inbox_pendientes',
      description: 'Bandeja de mensajes de redes: cuántos pendientes y no leídos hay y los últimos items.',
      write: false,
      module: 'social_inbox',
    });
  }
  // Paridad con isCrmGenericEnabled (crm/service.ts): fila del tenant (o la
  // del scope 'default' para el owner) y, sin override, la global ('').
  if (getFeatureOverride(CRM_GENERIC_FEATURE, scope ?? 'default') === true) {
    catalog.push({
      name: 'leads_nuevos',
      description: 'Últimos leads capturados del CRM (nombre, email, teléfono, empresa, fuente y fecha).',
      write: false,
      module: CRM_GENERIC_FEATURE,
    });
  }
  return catalog;
}

/**
 * @summary Marca de la propuesta que persiste en el blackboard: al aprobar el
 * gate en la bandeja, applyHomeProposal reconoce este shape y aplica el
 * efecto con el visto bueno humano (mismo patrón que SERVICE_PROPOSAL_KIND).
 */
export const HOME_PROPOSAL_KIND = 'home_proposal';

/**
 * @summary Campos del borrador que la propuesta puede llevar (subset seguro).
 */
export interface HomeDraftPayload {
  title: string;
  content: string;
  content_type: 'post' | 'article';
  category: string;
  country: 'ar' | 'py' | 'both';
  keywords: string;
  network: string | null;
}

export interface HomeProposal {
  __kind: typeof HOME_PROPOSAL_KIND;
  action: 'crear_borrador';
  draft: HomeDraftPayload;
  /** Qué falta para que el cambio tenga efecto real. */
  requires: 'human_approval';
  applied: false;
}

/**
 * @summary Resultado uniforme de runHomeTool.
 */
export type HomeToolResult =
  | { ok: true; value: Record<string, unknown>; guardrail?: string }
  | { ok: false; error: string };

function asLimit(raw: unknown, fallback: number, max: number): number {
  const n = Number((raw as { limit?: unknown })?.limit);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), max);
}

function toolResumenHoy(): HomeToolResult {
  const summary = loadDashboardSummary();
  return {
    ok: true,
    value: {
      metrics: summary.metrics,
      alerts: summary.alerts,
      account_health: summary.accountHealth,
      upcoming: summary.upcoming,
    },
  };
}

function toolEstadoCuentas(): HomeToolResult {
  return { ok: true, value: { accounts: getDashboardAccountHealth() } };
}

function toolProximasPublicaciones(args: unknown): HomeToolResult {
  const limit = asLimit(args, 5, 10);
  return { ok: true, value: { upcoming: getDashboardUpcomingPublications(limit) } };
}

function toolInboxPendientes(): HomeToolResult {
  return {
    ok: true,
    value: {
      pendientes: countSocialInboxItems({ status: 'pending' }),
      no_leidos: countSocialInboxItems({ status: 'unread' }),
      ultimos: getSocialInboxItems({ limit: 5 }),
    },
  };
}

/**
 * @summary Lee los últimos leads del CRM genérico desde crm_sync_queue (el
 * canonical model de CW-81 vive ahí; no hay tabla de leads). Expone solo
 * campos seguros parseados del payload.
 */
export function listRecentHomeLeads(tenantId: string | undefined, limit: number): Array<Record<string, unknown>> {
  const scope = tenantId && tenantId !== 'default' ? tenantId : 'default';
  const rows = db
    .prepare(
      `SELECT id, connector_id, entity, status, payload, created_at
       FROM crm_sync_queue
       WHERE tenant_id = ? AND entity = 'lead'
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(scope, limit) as Array<{ id: number; connector_id: number; status: string; payload: string; created_at: string }>;
  return rows.map((row) => {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(row.payload || '{}') as Record<string, unknown>;
    } catch {
      payload = {};
    }
    const pick = (...keys: string[]): unknown => {
      for (const k of keys) {
        const v = payload[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return undefined;
    };
    return {
      id: row.id,
      nombre: pick('nombre', 'name', 'full_name', 'contact_name'),
      email: pick('email', 'mail'),
      telefono: pick('telefono', 'phone', 'mobile'),
      empresa: pick('empresa', 'company', 'company_name', 'organizacion'),
      fuente: pick('fuente', 'source', 'origin'),
      estado: row.status,
      created_at: row.created_at,
    };
  });
}

function toolLeadsNuevos(args: unknown, tenantId?: string): HomeToolResult {
  const limit = asLimit(args, 5, 10);
  return { ok: true, value: { leads: listRecentHomeLeads(tenantId, limit) } };
}

function buildDraftPayload(args: unknown): HomeDraftPayload | { error: string } {
  const a = (args ?? {}) as Record<string, unknown>;
  const title = String(a.title ?? '').trim();
  const content = String(a.content ?? '').trim();
  if (!title || !content) {
    return { error: 'La tool "crear_borrador" necesita arguments.title y arguments.content (no vacíos).' };
  }
  const contentType = a.content_type === 'article' ? 'article' : 'post';
  const country = a.country === 'ar' || a.country === 'py' ? a.country : 'both';
  return {
    title: title.slice(0, 300),
    content: content.slice(0, 20000),
    content_type: contentType,
    category: String(a.category ?? 'general').trim().slice(0, 100) || 'general',
    country,
    keywords: String(a.keywords ?? '').trim().slice(0, 500),
    network: a.network ? String(a.network).trim().slice(0, 50) : null,
  };
}

/**
 * @summary Fault injection para tests (CW-200): cuando está activa, runHomeTool
 *   falla de forma controlada para la tool indicada ('error' = ok:false,
 *   'throw' = excepción). Solo determinismo de la vista: null en producción.
 */
let homeToolFault: { tool: HomeToolName; mode: 'error' | 'throw' } | null = null;

export function __setHomeToolFaultForTest(tool: HomeToolName | null, mode: 'error' | 'throw' = 'error'): void {
  homeToolFault = tool ? { tool, mode } : null;
}

/**
 * @summary Punto de entrada de las tools del home (lo invoca el executor del
 * nodo tool del grafo del chat, ver home-chat.ts).
 * @param tool - Una de HOME_TOOL_NAMES.
 * @param args - Argumentos del paso (limit, title, content, ...).
 * @param opts.tenantId - Tenant de la corrida ('default'/undefined = owner).
 */
export function runHomeTool(
  tool: HomeToolName,
  args: unknown,
  opts?: { tenantId?: string }
): HomeToolResult {
  const scope = opts?.tenantId && opts.tenantId !== 'default' ? opts.tenantId : undefined;
  const allowed = homeToolCatalog(scope);
  const info = allowed.find((t) => t.name === tool);
  if (!info) {
    return {
      ok: false,
      error: `Tool no disponible para este tenant (módulo apagado o desconocida): "${tool}".`,
    };
  }

  // Test hook (CW-200): fuerza el fallo de una tool para la regresión de
  // determinismo de la vista (/admin/home). null = sin fallo (producción).
  if (homeToolFault && homeToolFault.tool === tool) {
    if (homeToolFault.mode === 'throw') {
      throw new Error(`home tool fault injection: ${tool}`);
    }
    return { ok: false, error: `home tool fault injection: ${tool}` };
  }

  let result: HomeToolResult;
  switch (tool) {
    case 'resumen_hoy':
      result = toolResumenHoy();
      break;
    case 'estado_cuentas_redes':
      result = toolEstadoCuentas();
      break;
    case 'proximas_publicaciones':
      result = toolProximasPublicaciones(args);
      break;
    case 'inbox_pendientes':
      result = toolInboxPendientes();
      break;
    case 'leads_nuevos':
      result = toolLeadsNuevos(args, opts?.tenantId);
      break;
    case 'crear_borrador': {
      const draft = buildDraftPayload(args);
      if ('error' in draft) return { ok: false, error: draft.error };
      // Guardrail write HITL: SIN efecto real. La propuesta frena en la bandeja
      // y el borrador se crea recién al aprobar (applyHomeProposal).
      const proposal: HomeProposal = {
        __kind: HOME_PROPOSAL_KIND,
        action: 'crear_borrador',
        draft,
        requires: 'human_approval',
        applied: false,
      };
      result = { ok: true, value: { proposal, applied: false }, guardrail: 'home_write_requires_human_approval' };
      break;
    }
  }

  if (!result.ok) return result;
  return { ...result, value: sanitizeHomeValue(result.value) as Record<string, unknown> };
}

/**
 * @summary Crea el borrador de una propuesta home en drafts (status 'pending',
 * el equivalente a "en revisión" del schema). Única escritura del módulo y
 * solo la ejecuta applyHomeProposal con actor humano.
 */
export function applyHomeDraft(proposal: HomeProposal, approvedBy: string, tenantId?: string): { draftId: number } {
  const d = proposal.draft;
  const res = db
    .prepare(
      `INSERT INTO drafts (title, content, content_type, hero_image, hero_alt, category, country, status, keywords, network)
       VALUES (?, ?, ?, NULL, NULL, ?, ?, 'pending', ?, ?)`
    )
    .run(d.title, d.content, d.content_type, d.category, d.country, d.keywords, d.network);
  const draftId = Number(res.lastInsertRowid);
  logger.info(
    `[home-tools] crear_borrador aplicado (draft #${draftId}) tras aprobación de ${approvedBy} (tenant=${tenantId ?? 'default'})`
  );
  return { draftId };
}

/**
 * @summary Aplica la propuesta de un nodo del home cuando el humano aprueba el
 * gate en la bandeja. Lee el artefacto del blackboard; si es una propuesta
 * home, crea el borrador con el actor humano.
 * @returns null si el nodo no tiene propuesta home (no hace nada); caso
 *   contrario el resultado con el efecto ya aplicado (o error). Ante un run
 *   inexistente o un blackboard ilegible también devuelve null: está pensado
 *   para la ruta de aprobación, donde runOr404 ya validó.
 */
export function applyHomeProposal(
  runId: string,
  nodeId: string,
  tenantId: string,
  approvedBy: string
): HomeToolResult | null {
  let entry: ReturnType<typeof getBlackboardEntry>;
  try {
    entry = getBlackboardEntry(runId, nodeId, tenantId);
  } catch {
    return null;
  }
  if (!entry) return null;
  let artifact: unknown;
  try {
    artifact = JSON.parse(entry.value_json);
  } catch {
    artifact = entry.value_json;
  }
  // El artefacto del nodo tools es { tool_results: [{ tool, ok, value }] }:
  // la propuesta vive en el value del resultado de crear_borrador.
  const results = (artifact as { tool_results?: Array<{ value?: { proposal?: Partial<HomeProposal> } }> })?.tool_results;
  const proposal = Array.isArray(results)
    ? results.find((r) => r?.value?.proposal?.__kind === HOME_PROPOSAL_KIND)?.value?.proposal
    : (artifact as { proposal?: Partial<HomeProposal> }).proposal;
  if (
    !proposal ||
    proposal.__kind !== HOME_PROPOSAL_KIND ||
    proposal.action !== 'crear_borrador' ||
    typeof proposal.draft !== 'object' ||
    proposal.draft === null ||
    proposal.applied !== false
  ) {
    return null;
  }
  try {
    const applied = applyHomeDraft(proposal as HomeProposal, approvedBy, tenantId);
    return { ok: true, value: { applied: true, action: 'crear_borrador', ...applied } };
  } catch (err) {
    return { ok: false, error: `No se pudo crear el borrador: ${(err as Error).message}` };
  }
}
