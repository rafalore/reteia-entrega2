/**
 * tenant-tools.ts - Tools agénticas de gestión de tenants (CW-108).
 *
 * Expone el ABM de tenants del dueño como tools ejecutables del runtime
 * agentico (nodos tool_mcp del plan de goals): list_tenants, tenant_get,
 * create_tenant, update_tenant, suspend_tenant y reactivate_tenant. Operan
 * sobre el MISMO mecanismo que las rutas manuales del dueño (src/tenants.ts):
 * no hay un sistema paralelo.
 *
 * Guardrails (mismas cualidades que el resto del runtime: opt-in, HITL, audit,
 * aislamiento fail-closed):
 * - Tenant 'default' (instalacion del dueno): deny-list dura para suspend.
 *   El agente NO puede suspender la propia instalacion.
 * - Acciones protegidas (create_tenant, suspend_tenant, reactivate_tenant):
 *   el agente solo puede PROPONER el cambio. La propuesta frena en el gate
 *   HITL (bandeja /admin/agentic/approvals) y el efecto real se aplica recien
 *   cuando un humano aprueba (applyTenantProposal).
 * - update_tenant: la regla es que solo toca metadata no sensible (name y
 *   partner_id), igual que la edicion manual. Si el plan pide cambiar plan,
 *   limites o estado, la tool lo rechaza y remite a suspend_tenant /
 *   reactivate_tenant (estado) o a entitlements (plan/limites): esas vias son
 *   las que tienen gate humano o viven fuera del panel.
 * - Lecturas (list_tenants, tenant_get): estandar, pero con aislamiento
 *   fail-closed: una corrida de un tenant que no es 'default' solo ve su
 *   propio tenant (ni lista ni detalle de ajenos). El dueño (corrida en
 *   'default') ve todo.
 * - Baseline minimo al crear: crear un tenant NO toca feature_overrides (los
 *   toggles son por instancia): el tenant nuevo arranca con el nucleo de 8
 *   siempre activo y el resto segun los toggles globales (los default-OFF
 *   siguen OFF). La activacion progresiva se hace desde Configurar → Modulos
 *   o el wizard /admin/wizard/modules, igual para todos los tenants.
 * - Todo cambio aplicado se loguea (logger.info + evento de auditoria en la
 *   ruta de aprobacion) con actor y resultado.
 *
 * No toca el contrato del plan (goals.ts), el orchestrator v2 ni triggers:
 * tool_mcp ya existia en el catalogo con config libre; estas tools solo
 * despachan por nombre dentro del executor default.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getBlackboardEntry } from '../db';
import {
  createTenant,
  getTenant,
  listTenants,
  setTenantStatus,
  updateTenant,
  type TenantRow,
} from '../tenants';
import { DEFAULT_TENANT_ID } from '../tenant';
import { logger } from '../logger';

/**
 * @summary Nombres de las tools de gestión de tenants (dispatch por config.tool).
 */
export const TENANT_TOOL_NAMES = [
  'list_tenants',
  'tenant_get',
  'create_tenant',
  'update_tenant',
  'suspend_tenant',
  'reactivate_tenant',
] as const;

export type TenantToolName = (typeof TENANT_TOOL_NAMES)[number];

/**
 * @summary True cuando el nombre corresponde a una tool de tenants.
 */
export function isTenantTool(name: unknown): name is TenantToolName {
  return typeof name === 'string' && (TENANT_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * @summary Clase de riesgo de una acción sobre tenants (define el guardrail).
 * - 'protected': create/suspend/reactivate: solo con aprobación humana (HITL).
 * - 'standard': lecturas y metadata no sensible: acción directa permitida.
 */
export type TenantRisk = 'protected' | 'standard';

/**
 * @summary Clasifica una tool de tenants por riesgo.
 */
export function tenantRisk(tool: TenantToolName): TenantRisk {
  if (tool === 'create_tenant' || tool === 'suspend_tenant' || tool === 'reactivate_tenant') {
    return 'protected';
  }
  return 'standard';
}

/**
 * @summary Opciones de contexto de ejecución.
 * @param tenantId - Tenant de la corrida que ejecuta la tool (ctx del executor).
 *   'default' (o ausente) = corrida del dueño: ve todos los tenants. Cualquier
 *   otro valor = corrida de un tenant: aislamiento fail-closed, solo se ve a
 *   sí mismo.
 * @param approvedBy - Actor humano que aprobó (solo vía applyTenantProposal).
 */
export interface TenantToolOpts {
  tenantId?: string;
  approvedBy?: string;
}

function isOwnerScope(opts?: TenantToolOpts): boolean {
  return !opts?.tenantId || opts.tenantId === DEFAULT_TENANT_ID;
}

function field(raw: unknown, name: string): string | null {
  const value = String((raw as Record<string, unknown>)?.[name] ?? '').trim();
  return value || null;
}

function toListItem(t: TenantRow) {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    status: t.status,
    partner_id: t.partner_id,
    created_at: t.created_at,
  };
}

/**
 * @summary Resultado uniforme de runTenantTool.
 */
export type TenantToolResult =
  | { ok: true; value: Record<string, unknown>; guardrail?: string }
  | { ok: false; error: string };

/**
 * @summary Punto de entrada de las tools de tenants (lo invoca el executor
 * default de tool_mcp del goal-runner).
 * @param tool - Una de TENANT_TOOL_NAMES.
 * @param args - Argumentos del paso (config.arguments o config.inputs del nodo).
 * @param opts - Contexto de la corrida (tenant) y actor aprobador.
 */
export function runTenantTool(
  tool: TenantToolName,
  args: unknown,
  opts?: TenantToolOpts
): TenantToolResult {
  const owner = isOwnerScope(opts);

  // ------------------------------------------------------------------
  // Lecturas (standard) con aislamiento fail-closed.
  // ------------------------------------------------------------------
  if (tool === 'list_tenants') {
    const rows = owner
      ? listTenants()
      : listTenants().filter((t) => t.id === opts!.tenantId);
    return {
      ok: true,
      value: { tenants: rows.map(toListItem), manageUrl: '/admin/tenants' },
    };
  }

  if (tool === 'tenant_get') {
    const id = field(args, 'tenant_id');
    if (!id) {
      return { ok: false, error: 'La tool "tenant_get" necesita arguments.tenant_id.' };
    }
    if (!owner && id !== opts!.tenantId) {
      return { ok: false, error: 'Aislamiento: solo podés ver el tenant de tu propia corrida.' };
    }
    const tenant = getTenant(id);
    if (!tenant) {
      return { ok: false, error: `No encontramos el tenant "${id}". Usá list_tenants para ver los disponibles.` };
    }
    return { ok: true, value: { tenant: toListItem(tenant), manageUrl: '/admin/tenants' } };
  }

  // ------------------------------------------------------------------
  // update_tenant (standard): solo metadata no sensible. Plan, límites y
  // estado NO se aceptan acá: tienen su vía propia (suspend/reactivate con
  // gate humano; entitlements para plan/límites).
  // ------------------------------------------------------------------
  if (tool === 'update_tenant') {
    const id = field(args, 'tenant_id');
    if (!id) {
      return { ok: false, error: 'La tool "update_tenant" necesita arguments.tenant_id.' };
    }
    if (!owner && id !== opts!.tenantId) {
      return { ok: false, error: 'Aislamiento: solo podés editar el tenant de tu propia corrida.' };
    }
    const raw = (args ?? {}) as Record<string, unknown>;
    if ('status' in raw || 'plan' in raw || 'limits' in raw) {
      return {
        ok: false,
        error: 'update_tenant solo toca metadata (name, partner_id). Para estado usá suspend_tenant/reactivate_tenant (con aprobación humana); plan y límites viven en entitlements.',
      };
    }
    const name = field(args, 'name');
    const partnerId = field(args, 'partner_id') ?? undefined;
    if (!name) {
      return { ok: false, error: 'La tool "update_tenant" necesita arguments.name (nombre comercial).' };
    }
    const result = updateTenant(id, { name, partner_id: partnerId });
    if (!result.ok) return { ok: false, error: result.error };
    logger.info(
      `[tenant-tools] update_tenant "${id}" aplicado (actor=${opts?.approvedBy ?? 'agent'}) name="${name}"`
    );
    return { ok: true, value: { applied: true, action: tool, tenant_id: id, name } };
  }

  // ------------------------------------------------------------------
  // Acciones protegidas: sin aprobación humana solo se PROPONE (frena en
  // el gate HITL); con approvedBy (vía applyTenantProposal) se aplica.
  // ------------------------------------------------------------------
  if (tool === 'create_tenant') {
    const name = field(args, 'name');
    const slug = field(args, 'slug');
    if (!name || !slug) {
      return { ok: false, error: 'La tool "create_tenant" necesita arguments.name y arguments.slug.' };
    }
    const partnerId = field(args, 'partner_id') ?? undefined;
    if (!opts?.approvedBy) {
      const proposal: TenantProposal = {
        __kind: TENANT_PROPOSAL_KIND,
        action: 'create_tenant',
        args: { name, slug, ...(partnerId ? { partner_id: partnerId } : {}) },
        risk: 'protected',
        requires: 'human_approval',
        applied: false,
      };
      return {
        ok: true,
        value: { proposal, applied: false },
        guardrail: 'tenant_change_requires_human_approval',
      };
    }
    const result = createTenant({ name, slug, partner_id: partnerId });
    if (!result.ok) return { ok: false, error: result.error };
    // Baseline mínimo: la creación NO toca feature_overrides (toggles por
    // instancia): el tenant nuevo queda con el núcleo de 8 y los default-OFF
    // siguen OFF (activación progresiva desde Configurar → Módulos).
    logger.info(
      `[tenant-tools] create_tenant "${slug}" aplicado (actor=${opts.approvedBy}) → baseline mínimo (sin overrides)`
    );
    const created = getTenant(slug);
    return { ok: true, value: { applied: true, action: tool, tenant: created ? toListItem(created) : { id: slug } } };
  }

  const id = field(args, 'tenant_id');
  if (!id) {
    return { ok: false, error: `La tool "${tool}" necesita arguments.tenant_id.` };
  }
  if (!owner && id !== opts!.tenantId) {
    return { ok: false, error: 'Aislamiento: solo podés tocar el tenant de tu propia corrida.' };
  }
  if (tool === 'suspend_tenant' && id === DEFAULT_TENANT_ID) {
    return {
      ok: false,
      error: 'El tenant "default" es tu propia instalación y no se puede suspender ni por agente.',
    };
  }
  const status = tool === 'suspend_tenant' ? 'suspended' : 'active';
  if (!opts?.approvedBy) {
    const proposal: TenantProposal = {
      __kind: TENANT_PROPOSAL_KIND,
      action: tool,
      args: { tenant_id: id },
      risk: 'protected',
      requires: 'human_approval',
      applied: false,
    };
    return {
      ok: true,
      value: { proposal, applied: false },
      guardrail: 'tenant_change_requires_human_approval',
    };
  }
  const result = setTenantStatus(id, status);
  if (!result.ok) return { ok: false, error: result.error };
  logger.info(
    `[tenant-tools] ${tool} "${id}" aplicado (actor=${opts.approvedBy}) → status=${status}`
  );
  return { ok: true, value: { applied: true, action: tool, tenant_id: id, status } };
}

/**
 * @summary Marca de la propuesta que persiste en el blackboard: al aprobar el
 * gate en la bandeja, applyTenantProposal reconoce este shape y aplica el
 * cambio con el visto bueno humano.
 */
export const TENANT_PROPOSAL_KIND = 'tenant_proposal';

export interface TenantProposal {
  __kind: typeof TENANT_PROPOSAL_KIND;
  action: 'create_tenant' | 'suspend_tenant' | 'reactivate_tenant';
  args: Record<string, unknown>;
  risk: 'protected';
  /** Qué falta para que el cambio tenga efecto real. */
  requires: 'human_approval';
  applied: false;
}

/**
 * @summary Aplica la propuesta de un nodo tool_mcp cuando el humano aprueba el
 * gate en la bandeja. Lee el artefacto del blackboard; si es una propuesta de
 * tenant protegido, la ejecuta con el actor humano.
 * @returns null si el nodo no tiene propuesta de tenant (no hace nada);
 *   caso contrario el resultado de la tool con el efecto ya aplicado (o error).
 *   Ante un run inexistente o un blackboard ilegible tambien devuelve null
 *   (getBlackboardEntry tira TypeError con runId inexistente: runBelongsToTenant).
 */
export function applyTenantProposal(
  runId: string,
  nodeId: string,
  tenantId: string,
  approvedBy: string
): TenantToolResult | null {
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
  const proposal = (artifact as { proposal?: Partial<TenantProposal> })?.proposal;
  if (
    !proposal ||
    proposal.__kind !== TENANT_PROPOSAL_KIND ||
    (proposal.action !== 'create_tenant' &&
      proposal.action !== 'suspend_tenant' &&
      proposal.action !== 'reactivate_tenant') ||
    typeof proposal.action !== 'string'
  ) {
    return null;
  }
  const result = runTenantTool(proposal.action, proposal.args ?? {}, { tenantId, approvedBy });
  logger.info(
    `[tenant-tools] propuesta ${proposal.action} ${result.ok ? 'aplicada' : 'falló'} tras aprobación de ${approvedBy}`
  );
  return result;
}
