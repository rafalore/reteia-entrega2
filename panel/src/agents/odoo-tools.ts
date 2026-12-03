/**
 * odoo-tools.ts - Tools agénticas sobre Odoo con scope limitado (CW-83).
 *
 * Expone un subconjuto EXPLICITO (allowlist estática, deny-by-default) de
 * tools estilo Odoo MCP como tools ejecutables del runtime agentico (nodos
 * tool_mcp del plan de goals): lecturas de CRM/ventas/suscripciones y
 * escrituras protegidas. Cualquier tool fuera de la allowlist NO se ejecuta:
 * el agente se abstiene con un mensaje en español y la abstención queda
 * auditada (scope 'out_of_scope', result 'abstained').
 *
 * Toda ejecución (agente o humano, éxito o error, ejecución o abstención)
 * se persiste en la tabla append-only agent_audit_log: la app solo exporta
 * insert (recordAgentAudit) y select (listAgentAudit); no hay update/delete
 * en código. Esto da la traza agente-vs-humano sobre Odoo sin mecanismos
 * paralelos al resto del runtime.
 *
 * Guardrails (mismas cualidades que el resto del runtime: opt-in, HITL, audit):
 * - Allowlist deny-by-default: el agente solo puede invocar las tools del
 *   mapa estático ODOO_TOOL_SCOPES; nombres fuera de la lista ni siquiera
 *   llegan a Odoo.
 * - Lecturas (kind 'read'): ejecución directa vía el MISMO transporte que el
 *   provisioning de onboarding (POST {ODOO_MCP_URL}/v1/tools/call con
 *   {name, arguments}); si Odoo no está configurado o falla, la tool devuelve
 *   error en español y se audita como 'error'.
 * - Escrituras (kind 'write'): sin approvedBy solo PROPONEN (proposal
 *   __kind 'odoo_proposal' en el blackboard + guardrail
 *   'odoo_write_requires_human_approval'); el efecto real se aplica recién
 *   cuando un humano aprueba el gate en la bandeja (applyOdooProposal), igual
 *   que CW-106/CW-108.
 * - Todo OFF por defecto: las tools solo corren dentro del runtime agentico
 *   (módulo default-OFF) y la allowlist es estática.
 * - PII enmascarada antes de persistir: maskAuditArgs oculta emails (solo la
 *   inicial del local part), teléfonos (solo últimos 3 dígitos) y claves
 *   (api_key/token/secret/password → '***').
 *
 * No toca el contrato del plan (goals.ts), el orchestrator v2 ni triggers:
 * tool_mcp ya existia en el catalogo con config libre; estas tools solo
 * despachan por nombre dentro del executor default.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { randomUUID } from 'node:crypto';
import { db, getBlackboardEntry } from '../db';
import { logger } from '../logger';

/**
 * @summary Scopes Odoo permitidos al agente.
 */
export type OdooScope = 'crm' | 'ventas' | 'suscripciones';

/**
 * @summary Scopes persistibles en el audit log: los de Odoo, el home agéntico
 * (CW-138) y la abstención por tool fuera de la allowlist.
 */
export type AgentAuditScope = OdooScope | 'home' | 'out_of_scope';

/**
 * @summary Clase de acceso de una tool (define el guardrail aplicable).
 * - 'read': lectura standard, ejecución directa.
 * - 'write': escritura protected, solo con aprobación humana (HITL).
 */
export type OdooToolKind = 'read' | 'write';

interface OdooToolDef {
  scope: OdooScope;
  kind: OdooToolKind;
}

/**
 * @summary Allowlist estática tool→(scope, kind). Deny-by-default: lo que no
 * está acá no existe para el agente. Nombres estilo Odoo MCP (dotted), con
 * lecturas standard y escrituras protected.
 */
export const ODOO_TOOL_SCOPES: Readonly<Record<string, OdooToolDef>> = Object.freeze({
  // CRM
  'crm.lead.list': { scope: 'crm', kind: 'read' },
  'crm.lead.get': { scope: 'crm', kind: 'read' },
  'crm.lead.create': { scope: 'crm', kind: 'write' },
  'crm.lead.update': { scope: 'crm', kind: 'write' },
  // Ventas
  'sale.quotation.list': { scope: 'ventas', kind: 'read' },
  'sale.quotation.create': { scope: 'ventas', kind: 'write' },
  'sale.order.list': { scope: 'ventas', kind: 'read' },
  'sale.order.get': { scope: 'ventas', kind: 'read' },
  // Suscripciones
  'subscription.plan.list': { scope: 'suscripciones', kind: 'read' },
  'subscription.plan.change': { scope: 'suscripciones', kind: 'write' },
  'subscription.cancel': { scope: 'suscripciones', kind: 'write' },
});

/**
 * @summary Nombres de las tools Odoo permitidas (dispatch por config.tool).
 */
export const ODOO_TOOL_NAMES = Object.keys(ODOO_TOOL_SCOPES) as Array<keyof typeof ODOO_TOOL_SCOPES>;

export type OdooToolName = (typeof ODOO_TOOL_NAMES)[number];

/**
 * @summary True cuando el nombre corresponde a una tool Odoo allowlistada.
 */
export function isOdooTool(name: unknown): name is OdooToolName {
  return typeof name === 'string' && name in ODOO_TOOL_SCOPES;
}

/**
 * @summary Heurística de nombres estilo Odoo MCP (segmentos en minúscula
 * separados por puntos: crm.lead.list, sale.order.get, ...). El executor
 * tool_mcp rutea cualquier nombre así hacia runOdooTool, que aplica
 * deny-by-default: los allowlistados ejecutan y el resto se abstienen
 * auditados (scope 'out_of_scope'). Sin esto, una tool fuera de la lista
 * caería en el stub default sin efecto ni traza.
 */
export function isOdooMcpName(name: unknown): name is string {
  return typeof name === 'string' && /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/.test(name);
}

/**
 * @summary Resuelve el scope de una tool. Devuelve null si la tool queda
 * fuera de la allowlist (deny-by-default).
 */
export function resolveOdooToolScope(tool: string): OdooScope | null {
  return ODOO_TOOL_SCOPES[tool]?.scope ?? null;
}

/**
 * @summary Kind (read/write) de una tool allowlistada; null fuera de la lista.
 */
export function odooToolKind(tool: string): OdooToolKind | null {
  return ODOO_TOOL_SCOPES[tool]?.kind ?? null;
}

// ---------------------------------------------------------------------------
// Masking PII antes de persistir el audit log.
// ---------------------------------------------------------------------------

const SECRET_KEY_PATTERN = /api[_-]?key|token|secret|password/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[\d\s().-]{6,20}$/;

function maskEmail(value: string): string {
  const [local, domain] = value.split('@');
  if (!domain) return '***';
  const initial = local.charAt(0).toLowerCase();
  return `${initial || 'x'}***@${domain}`;
}

function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  const tail = digits.slice(-3);
  return `***${tail}`;
}

/**
 * @summary Enmascara PII de forma recursiva: emails → j***@dominio.com,
 * teléfonos → ***últimos-3, claves (api_key/token/secret/password) → '***'.
 * Arrays y objetos anidados se procesan en profundidad; el resto de valores
 * queda como está.
 */
export function maskAuditArgs(value: unknown, keyHint = ''): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (SECRET_KEY_PATTERN.test(keyHint)) return '***';
    if (EMAIL_PATTERN.test(value)) return maskEmail(value);
    if (PHONE_PATTERN.test(value) && /\d/.test(value)) return maskPhone(value);
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => maskAuditArgs(v, keyHint));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = maskAuditArgs(v, k);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Audit log append-only (agent_audit_log): solo insert + select.
// ---------------------------------------------------------------------------

/**
 * @summary Fila de agent_audit_log.
 */
export interface AgentAuditEntry {
  id: string;
  tenant_id: string;
  run_id: string | null;
  goal_id: string | null;
  tool: string;
  scope: AgentAuditScope;
  kind: 'read' | 'write' | 'abstain';
  args_json: string;
  result_json: string;
  result: 'success' | 'error' | 'abstained' | 'pending_approval';
  actor: 'agent' | 'human';
  actor_id: string | null;
  created_at: string;
}

export interface RecordAgentAuditInput {
  tenantId: string;
  runId?: string | null;
  goalId?: string | null;
  tool: string;
  scope: AgentAuditScope;
  kind: 'read' | 'write' | 'abstain';
  /** Argumentos a persistir: se enmascaran con maskAuditArgs antes del insert. */
  args?: unknown;
  /** Resultado a persistir: se enmascara con maskAuditArgs antes del insert. */
  resultValue?: unknown;
  result: 'success' | 'error' | 'abstained' | 'pending_approval';
  actor: 'agent' | 'human';
  actorId?: string | null;
}

/**
 * @summary Inserta una fila en agent_audit_log (única vía de escritura: la
 * tabla es append-only y este módulo no exporta update/delete).
 */
export function recordAgentAudit(input: RecordAgentAuditInput): AgentAuditEntry {
  const entry: AgentAuditEntry = {
    id: randomUUID(),
    tenant_id: input.tenantId,
    run_id: input.runId ?? null,
    goal_id: input.goalId ?? null,
    tool: input.tool,
    scope: input.scope,
    kind: input.kind,
    args_json: JSON.stringify(maskAuditArgs(input.args ?? {})),
    result_json: JSON.stringify(maskAuditArgs(input.resultValue ?? {})),
    result: input.result,
    actor: input.actor,
    actor_id: input.actorId ?? null,
    created_at: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO agent_audit_log
      (id, tenant_id, run_id, goal_id, tool, scope, kind, args_json, result_json, result, actor, actor_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.id,
    entry.tenant_id,
    entry.run_id,
    entry.goal_id,
    entry.tool,
    entry.scope,
    entry.kind,
    entry.args_json,
    entry.result_json,
    entry.result,
    entry.actor,
    entry.actor_id,
    entry.created_at
  );
  return entry;
}

export interface ListAgentAuditFilters {
  tenantId: string;
  scope?: string;
  actor?: string;
  result?: string;
  from?: string;
  to?: string;
  page?: number;
  perPage?: number;
}

export interface ListAgentAuditPage {
  entries: AgentAuditEntry[];
  total: number;
  page: number;
  perPage: number;
}

/**
 * @summary Lista el audit log con filtros y paginación (solo lectura).
 * Filtros de scope/actor/result se validan contra las listas cerradas para
 * no inyectar valores arbitrarios en el WHERE.
 */
export function listAgentAudit(filters: ListAgentAuditFilters): ListAgentAuditPage {
  const where: string[] = ['tenant_id = ?'];
  const params: string[] = [filters.tenantId];
  if (filters.scope && ['crm', 'ventas', 'suscripciones', 'out_of_scope'].includes(filters.scope)) {
    where.push('scope = ?');
    params.push(filters.scope);
  }
  if (filters.actor && ['agent', 'human'].includes(filters.actor)) {
    where.push('actor = ?');
    params.push(filters.actor);
  }
  if (filters.result && ['success', 'error', 'abstained', 'pending_approval'].includes(filters.result)) {
    where.push('result = ?');
    params.push(filters.result);
  }
  if (filters.from) {
    where.push('created_at >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    where.push('created_at <= ?');
    params.push(filters.to.endsWith('Z') || filters.to.includes(' ') ? filters.to : `${filters.to}T23:59:59.999Z`);
  }
  const whereSql = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM agent_audit_log WHERE ${whereSql}`).get(...params) as { n: number }).n;
  const perPage = Math.min(Math.max(filters.perPage ?? 50, 1), 100);
  const pages = Math.max(Math.ceil(total / perPage), 1);
  const page = Math.min(Math.max(filters.page ?? 1, 1), pages);
  const offset = (page - 1) * perPage;
  const rows = db
    .prepare(`SELECT * FROM agent_audit_log WHERE ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, perPage, offset) as unknown as AgentAuditEntry[];
  return { entries: rows, total, page, perPage };
}

// ---------------------------------------------------------------------------
// Transporte Odoo MCP (el mismo que provisioning de onboarding).
// ---------------------------------------------------------------------------

export interface OdooCallDeps {
  odooBaseUrl?: string;
  odooApiKey?: string;
  odooFetch?: typeof fetch;
  odooTimeoutMs?: number;
}

const ODOO_TIMEOUT_DEFAULT_MS = 8000;

interface OdooCallOutcome {
  ok: boolean;
  value?: unknown;
  error?: string;
}

async function callOdooMcpTool(tool: string, args: Record<string, unknown>, deps?: OdooCallDeps): Promise<OdooCallOutcome> {
  const baseUrl = (deps?.odooBaseUrl ?? process.env.ODOO_MCP_URL ?? '').trim();
  if (!baseUrl) {
    return { ok: false, error: 'Odoo MCP no configurado en esta instalación (falta ODOO_MCP_URL). Configurá la integración y reintentá.' };
  }
  const apiKey = (deps?.odooApiKey ?? process.env.ODOO_MCP_API_KEY ?? '').trim();
  const doFetch = deps?.odooFetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${baseUrl.replace(/\/+$/, '')}/v1/tools/call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ name: tool, arguments: args }),
      signal: AbortSignal.timeout(deps?.odooTimeoutMs ?? ODOO_TIMEOUT_DEFAULT_MS),
    });
  } catch {
    return { ok: false, error: `Odoo no respondió a tiempo. Reintentá cuando vuelva.` };
  }
  if (!res.ok) {
    const snippet = (await res.text().catch(() => '')).slice(0, 200);
    return { ok: false, error: `Odoo rechazó la llamada (HTTP ${res.status})${snippet ? `: ${snippet}` : ''}.` };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // 2xx sin JSON: Odoo aceptó la llamada pero respondió inesperado.
  }
  const result = (body as { result?: unknown })?.result ?? body;
  return { ok: true, value: result };
}

// ---------------------------------------------------------------------------
// Ejecución de tools (dispatch del executor tool_mcp).
// ---------------------------------------------------------------------------

/**
 * @summary Contexto de ejecución: tenant/run/goal de la corrida y actor
 * aprobador (solo vía applyOdooProposal). deps permite inyectar el transporte
 * (tests) y el fetch real usa ODOO_MCP_URL/ODOO_MCP_API_KEY por defecto.
 */
export interface OdooToolOpts extends OdooCallDeps {
  tenantId?: string;
  runId?: string | null;
  goalId?: string | null;
  approvedBy?: string;
}

/**
 * @summary Resultado uniforme de runOdooTool.
 */
export type OdooToolResult =
  | { ok: true; value: Record<string, unknown>; guardrail?: string }
  | { ok: false; error: string };

function auditMeta(opts?: OdooToolOpts) {
  return {
    tenantId: opts?.tenantId ?? 'default',
    runId: opts?.runId ?? null,
    goalId: opts?.goalId ?? null,
  };
}

/**
 * @summary Punto de entrada de las tools Odoo (lo invoca el executor default
 * de tool_mcp del goal-runner).
 * @param tool - Nombre estilo Odoo MCP. Fuera de la allowlist: abstención
 *   auditada (scope 'out_of_scope', result 'abstained') y mensaje en español.
 * @param args - Argumentos del paso (config.arguments o config.inputs).
 * @param opts - Contexto de la corrida, transporte y actor aprobador.
 */
export async function runOdooTool(
  tool: string,
  args: unknown,
  opts?: OdooToolOpts
): Promise<OdooToolResult> {
  const meta = auditMeta(opts);
  const def = ODOO_TOOL_SCOPES[tool];

  // Deny-by-default: la tool no existe para el agente.
  if (!def) {
    recordAgentAudit({
      ...meta,
      tool,
      scope: 'out_of_scope',
      kind: 'abstain',
      args,
      result: 'abstained',
      actor: 'agent',
    });
    return {
      ok: false,
      error: `La tool "${tool}" queda fuera de mi scope sobre Odoo (solo CRM, ventas y suscripciones allowlistadas). No la ejecuté.`,
    };
  }

  const argsObj = (args ?? {}) as Record<string, unknown>;

  // Escritura protected sin aprobación humana: solo propone (gate HITL).
  if (def.kind === 'write' && !opts?.approvedBy) {
    const proposal: OdooProposal = {
      __kind: ODOO_PROPOSAL_KIND,
      action: tool,
      args: argsObj,
      scope: def.scope,
      risk: 'protected',
      requires: 'human_approval',
      applied: false,
    };
    recordAgentAudit({
      ...meta,
      tool,
      scope: def.scope,
      kind: 'write',
      args: argsObj,
      resultValue: { proposal, applied: false },
      result: 'pending_approval',
      actor: 'agent',
    });
    return {
      ok: true,
      value: { proposal, applied: false },
      guardrail: 'odoo_write_requires_human_approval',
    };
  }

  // Lectura standard o escritura con approvedBy: llamada real a Odoo MCP.
  const outcome = await callOdooMcpTool(tool, argsObj, opts);
  recordAgentAudit({
    ...meta,
    tool,
    scope: def.scope,
    kind: def.kind,
    args: argsObj,
    resultValue: outcome.ok ? { response: outcome.value } : { error: outcome.error },
    result: outcome.ok ? 'success' : 'error',
    actor: opts?.approvedBy ? 'human' : 'agent',
    actorId: opts?.approvedBy ?? null,
  });
  if (!outcome.ok) {
    return { ok: false, error: outcome.error! };
  }
  logger.info(
    `[odoo-tools] ${tool} ejecutado (scope=${def.scope}, kind=${def.kind}, actor=${opts?.approvedBy ?? 'agent'})`
  );
  return { ok: true, value: { tool, response: outcome.value } };
}

/**
 * @summary Marca de la propuesta que persiste en el blackboard: al aprobar el
 * gate en la bandeja, applyOdooProposal reconoce este shape y ejecuta la
 * escritura con el visto bueno humano.
 */
export const ODOO_PROPOSAL_KIND = 'odoo_proposal';

export interface OdooProposal {
  __kind: typeof ODOO_PROPOSAL_KIND;
  action: string;
  args: Record<string, unknown>;
  scope: OdooScope;
  risk: 'protected';
  /** Qué falta para que el cambio tenga efecto real. */
  requires: 'human_approval';
  applied: false;
}

/**
 * @summary Aplica la propuesta de un nodo tool_mcp cuando el humano aprueba el
 * gate en la bandeja. Lee el artefacto del blackboard; si es una propuesta
 * Odoo protegida, la ejecuta con el actor humano.
 * @returns null si el nodo no tiene propuesta Odoo (no hace nada); caso
 *   contrario el resultado de la tool con el efecto ya aplicado (o error).
 *   Ante un run inexistente o un blackboard ilegible tambien devuelve null:
 *   esta pensado para la ruta de aprobacion, donde runOr404 ya valido.
 */
export async function applyOdooProposal(
  runId: string,
  nodeId: string,
  tenantId: string,
  approvedBy: string
): Promise<OdooToolResult | null> {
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
  const proposal = (artifact as { proposal?: Partial<OdooProposal> })?.proposal;
  if (
    !proposal ||
    proposal.__kind !== ODOO_PROPOSAL_KIND ||
    typeof proposal.action !== 'string' ||
    !ODOO_TOOL_SCOPES[proposal.action] ||
    ODOO_TOOL_SCOPES[proposal.action].kind !== 'write'
  ) {
    return null;
  }
  const result = await runOdooTool(proposal.action, proposal.args ?? {}, {
    tenantId,
    runId,
    approvedBy,
  });
  logger.info(
    `[odoo-tools] propuesta ${proposal.action} ${result.ok ? 'aplicada' : 'falló'} tras aprobación de ${approvedBy}`
  );
  return result;
}
