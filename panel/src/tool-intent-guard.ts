/**
 * tool-intent-guard.ts - Guarda determinista de tools por intencion (SOTA fase 4.4, AgentDojo).
 *
 * Cada corrida del orquestador v2 declara una intencion (publicar / generar /
 * analizar / moderar) y esta guarda expone SOLO las herramientas de esa
 * intencion: el mapa es cerrado, los defaults son least-privilege derivados de
 * los nombres reales de tools del repo (ver comentarios por entrada) y todo lo
 * que no esta en la allowlist efectiva se deniega (fail-closed: una intencion
 * desconocida deniega todo).
 *
 * Configuracion por admin: app_settings key `tool_intent_map` con JSON
 * `{ "<intencion>": ["tool", ...] }`. La config del admin AMPLIA los defaults
 * (union por intencion, intenciones nuevas se agregan); JSON invalido o de
 * forma inesperada => se ignoran las entradas rotas y, si no queda nada util,
 * quedan los defaults. Sin fila de app_settings = defaults exactos.
 *
 * Flag `tool_intent_guard` OFF por default (misma semantica que rag_hybrid /
 * reflexion: solo un override local enabled=1 lo prende; ver isToolIntentGuardEnabled).
 * El registro del flag en features/modules/help lo hace el lead en integracion;
 * este modulo no toca esos archivos. OFF = el dispatch del orchestrator es
 * byte a byte el de siempre (la guarda ni siquiera se evalua).
 *
 * Auditoria: cada denegacion se persiste en `agent_audit_log` (append-only,
 * scope 'out_of_scope' / kind 'abstain' / result 'abstained', actor 'agent' —
 * mismo contrato que la abstencion por tool fuera de scope de odoo-tools.ts)
 * y el orchestrator emite el evento de corrida correspondiente.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getAppSetting, getFeatureOverride } from './db';
import { recordAgentAudit } from './agents/odoo-tools';
import { logger } from './logger';

/** Flag de feature: OFF por defecto, opt-in explicito (fail-closed). */
export const TOOL_INTENT_GUARD_FEATURE = 'tool_intent_guard';

/** Clave app_settings con el mapa de ampliacion editable por admin (JSON). */
export const TOOL_INTENT_MAP_SETTING = 'tool_intent_map';

/** Intencion por defecto de una corrida que no declara ninguna. */
export const DEFAULT_TOOL_INTENT = 'generar';

/**
 * @summary Intenciones cerradas del contrato fase 4.4.
 * @description Son las claves del mapa default; la config de admin puede
 * agregar intenciones nuevas, pero estas cuatro siempre existen.
 */
export const TOOL_INTENTS = ['generar', 'publicar', 'analizar', 'moderar'] as const;

export type ToolIntent = (typeof TOOL_INTENTS)[number];

/**
 * @summary Mapa cerrado intencion -> tools (defaults seguros, least privilege).
 * @description Cada nombre es una tool REAL del repo; el comentario por bloque
 * dice de donde sale. Fuera de este mapa quedan, a proposito (deny-by-default;
 * el admin puede sumarlas via `tool_intent_map`):
 *  - get_account_credentials (exfil de credenciales; ademas forbidden en
 *    src/agentic/tool-safety.ts EXFIL_RE).
 *  - accounts.list / accounts.test / entitlements.get / guard_check (admin/cuentas).
 *  - tenant.enable / tenant.set_plan / tenant.suspend (src/mcp/server.ts,
 *    canal MCP inverso Odoo, scope owner) y todo TENANT_TOOL_NAMES
 *    (src/agents/tenant-tools.ts) y SERVICE_TOOL_NAMES
 *    (src/agents/service-tools.ts): gestion de plataforma, no de contenido.
 *  - Escrituras Odoo crm.lead.create/update, sale.quotation.create,
 *    subscription.plan.change, subscription.cancel (src/agents/odoo-tools.ts,
 *    kind 'write': mutativas, quedan para una intencion de backoffice que el
 *    admin defina explicitamente).
 *  - get_deploy_status (infra/deploy) y get_metrics solo en 'analizar'.
 */
export const DEFAULT_INTENT_TOOL_MAP: Readonly<Record<ToolIntent, readonly string[]>> = Object.freeze({
  generar: Object.freeze([
    // MCP server (src/mcp/server.ts, buildToolsList)
    'generate_content',
    'create_draft',
    'list_drafts',
    'get_content_inventory',
    // Home agéntico (src/agents/home-tools.ts HOME_TOOL_NAMES; crear_borrador
    // es write proposal-gated: propone, nunca aplica — tool-safety.ts)
    'crear_borrador',
  ]),
  publicar: Object.freeze([
    // MCP server (src/mcp/server.ts)
    'schedule_post',
    'create_draft',
    'list_drafts',
    'get_publication_status',
    // Home agéntico (src/agents/home-tools.ts)
    'crear_borrador',
    'proximas_publicaciones',
  ]),
  analizar: Object.freeze([
    // MCP server (src/mcp/server.ts)
    'get_metrics',
    'get_recent_analytics',
    'get_publication_status',
    'get_content_inventory',
    'list_published_content',
    'list_campaigns',
    'list_drafts',
    // Home agéntico (src/agents/home-tools.ts)
    'resumen_hoy',
    'estado_cuentas_redes',
    'leads_nuevos',
    // Odoo reads (src/agents/odoo-tools.ts ODOO_TOOL_SCOPES, kind 'read')
    'crm.lead.list',
    'crm.lead.get',
    'sale.quotation.list',
    'sale.order.list',
    'sale.order.get',
    'subscription.plan.list',
  ]),
  moderar: Object.freeze([
    // MCP server (src/mcp/server.ts; social_reply es mutativa con gate HITL
    // por default — tool-safety.ts)
    'social_list_inbound',
    'social_reply',
    // Home agéntico (src/agents/home-tools.ts)
    'inbox_pendientes',
  ]),
});

/**
 * @summary Resultado de la guarda: particion de las tools pedidas.
 */
export interface ToolIntentGuardResult {
  /** Tools que la intencion efectiva permite (en el orden pedido). */
  allowed: string[];
  /** Tools denegadas (fuera de la allowlist o intencion desconocida). */
  denied: string[];
}

/**
 * @summary Opt-in estricto del flag tool_intent_guard (fail-closed).
 * @description Solo un override local explicito `enabled = 1` lo prende; sin
 * fila o con enabled=0 queda apagado.
 */
export function isToolIntentGuardEnabled(): boolean {
  return getFeatureOverride(TOOL_INTENT_GUARD_FEATURE) === true;
}

/**
 * @summary Parseo tolerante del JSON de ampliacion del admin.
 * @description Forma esperada: objeto plano intencion -> array de strings.
 * Cualquier desviacion (JSON roto, no-objeto, array, valores no-lista) se
 * ignora entrada por entrada; entradas sin nombre util o con lista vacia se
 * descartan. Devuelve null cuando no hay nada usable (=> caller usa defaults).
 */
export function parseAdminIntentMap(raw: string | undefined): Record<string, string[]> | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  // Null-prototype: claves como '__proto__' quedan como propiedades propias
  // (visibles) en vez de mutar el prototipo en silencio.
  const out: Record<string, string[]> = Object.create(null);
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const intent = typeof key === 'string' ? key.trim() : '';
    if (!intent) continue;
    // Claves prototipo ('__proto__', 'constructor', 'toString', ...): se
    // descartan — son intenciones inválidas por construcción y aunque el
    // null-prototype las haría inofensivas, no tiene sentido aceptarlas.
    if (Object.prototype.hasOwnProperty.call(Object.prototype, intent)) continue;
    if (!Array.isArray(value)) continue;
    const tools = value.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
    if (tools.length > 0) out[intent] = tools;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * @summary Mapa efectivo intencion -> tools: defaults + ampliacion del admin.
 * @description Union por intencion (el admin suma, nunca saca); las intenciones
 * nuevas del admin se agregan al mapa. Sin config o config invalida = defaults
 * (copia fresca, el caller puede mutar lo que devuelva).
 */
export function getEffectiveIntentToolMap(): Record<string, string[]> {
  // Null-prototype: una intención como 'constructor'/'__proto__' nunca resuelve
  // por la prototype chain (redteam BUG-2: esparcir Object.prototype tira).
  const effective: Record<string, string[]> = Object.create(null);
  for (const [intent, tools] of Object.entries(DEFAULT_INTENT_TOOL_MAP)) {
    effective[intent] = [...tools];
  }
  const admin = parseAdminIntentMap(getAppSetting(TOOL_INTENT_MAP_SETTING));
  if (!admin) return effective;
  for (const [intent, tools] of Object.entries(admin)) {
    effective[intent] = Array.from(new Set([...(effective[intent] ?? []), ...tools]));
  }
  return effective;
}

/**
 * @summary Guarda determinista: parte las tools pedidas segun la intencion.
 * @description Fail-closed de punta a punta: intencion desconocida (ausente del
 * mapa efectivo) => todo va a denied. Solo nombres exactos de la allowlist
 * pasan (sin regex ni prefijos: una tool no listada no existe para la guarda).
 * @param intent - Intencion declarada de la corrida.
 * @param toolNames - Tools que la corrida quiere ejecutar.
 * @param map - Mapa a usar (tests; default: el efectivo con config de admin).
 */
export function guardToolsForIntent(
  intent: string,
  toolNames: string[],
  map?: Record<string, string[]>
): ToolIntentGuardResult {
  const effective = map ?? getEffectiveIntentToolMap();
  // hasOwn + Array: si el mapa llega como objeto plano (tests) o con claves
  // prototipo ('constructor', '__proto__'), nunca resolvemos por la prototype
  // chain ni esparcimos valores no iterables (redteam BUG-1).
  const key = typeof intent === 'string' ? intent.trim() : '';
  const allowlist = Object.hasOwn(effective, key) && Array.isArray(effective[key]) ? effective[key] : undefined;
  const allowedSet = new Set(allowlist ?? []);
  const allowed: string[] = [];
  const denied: string[] = [];
  for (const tool of toolNames) {
    if (allowedSet.has(tool)) allowed.push(tool);
    else denied.push(tool);
  }
  return { allowed, denied };
}

/**
 * @summary Resuelve la intencion declarada de una corrida.
 * @description La intencion es un campo de la corrida (V2RunOptions.intent en
 * orchestrator-v2): si el caller declara algo se respeta tal cual (la guarda
 * fail-closed se encarga de lo desconocido); si no declara nada util, default
 * 'generar' (contrato fase 4.4). La derivacion desde el goal queda para el
 * caller que arma la corrida (goal-runner), que puede pasarla explicitamente.
 */
export function resolveRunIntent(declared: unknown): string {
  return typeof declared === 'string' && declared.trim().length > 0 ? declared.trim() : DEFAULT_TOOL_INTENT;
}

/**
 * @summary Persiste la denegacion de una tool en agent_audit_log (append-only).
 * @description Mismo contrato que la abstencion por tool fuera de scope de
 * odoo-tools.ts: scope 'out_of_scope', kind 'abstain', result 'abstained',
 * actor 'agent'. Fail-silently: si el insert falla, loguea y no tumba al
 * caller (la denegacion en si ya quedo en el evento de la corrida).
 */
export function auditIntentToolDenial(input: {
  tenantId: string;
  runId: string | null;
  goalId: string | null;
  nodeId: string;
  tool: string;
  intent: string;
}): void {
  try {
    recordAgentAudit({
      tenantId: input.tenantId,
      runId: input.runId,
      goalId: input.goalId,
      tool: input.tool,
      scope: 'out_of_scope',
      kind: 'abstain',
      result: 'abstained',
      actor: 'agent',
      args: { node_id: input.nodeId, intent: input.intent },
      resultValue: { reason: 'tool_outside_intent_allowlist' },
    });
  } catch (err) {
    logger.warn(
      '[tool-intent-guard] no se pudo auditar la denegacion:',
      err instanceof Error ? err.message : err
    );
  }
}
