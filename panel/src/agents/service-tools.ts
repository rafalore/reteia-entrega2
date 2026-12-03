/**
 * service-tools.ts - Tools agénticas de gestión de servicios contratados (CW-106).
 *
 * Expone el catálogo de módulos/servicios del panel como tools ejecutables del
 * runtime agentico (nodos tool_mcp del plan de goals): list_services,
 * service_status, enable_service y disable_service. Operan sobre el MISMO
 * mecanismo que los toggles manuales de Configurar → Módulos (tabla
 * feature_overrides via setFeatureOverride/deleteFeatureOverride de src/db):
 * no hay un sistema paralelo.
 *
 * Guardrails (mismas cualidades que el resto del runtime: opt-in, HITL, audit):
 * - Servicios core (CORE_MODULES): deny-list dura. El agente NO puede
 *   encenderlos ni apagarlos: son el mínimo usable del sistema.
 * - Servicios protegidos (premium o default-OFF como el runtime agentico):
 *   el agente solo puede PROPONER el cambio. La propuesta frena en el gate
 *   HITL (bandeja /admin/agentic/approvals) y el efecto real se aplica recien
 *   cuando un humano aprueba (applyServiceProposal).
 * - Servicios standard (base, no default-OFF): el agente puede cambiarlos
 *   directamente, igual que un humano desde Módulos.
 * - CW-131.1: los overrides son por tenant. Una corrida de un tenant no-owner
 *   (tenantId !== 'default') solo PROPONE cualquier cambio — incluso en
 *   servicios standard: tocar toggles globales desde una cuenta de empresa
 *   queda detras del gate HITL. Solo corridas del owner (o la aprobacion
 *   humana via applyServiceProposal) aplican el efecto, y scoped al tenant.
 * - Todo cambio aplicado se loguea (logger.info + evento de auditoria en la
 *   ruta de aprobación) con actor y resultado.
 *
 * No toca el contrato del plan (goals.ts), el orchestrator v2 ni triggers:
 * tool_mcp ya existia en el catalogo con config libre; estas tools solo
 * despachan por nombre dentro del executor default.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  deleteFeatureOverride,
  getBlackboardEntry,
  getFeatureOverride,
  setFeatureOverride,
} from '../db';
import {
  CORE_MODULES,
  DEFAULT_OFF_FEATURES,
  MODULE_GROUPS,
  MODULES_BY_FEATURE,
} from '../modules';
import { logger } from '../logger';

/**
 * @summary Nombres de las tools de gestión de servicios (dispatch por config.tool).
 */
export const SERVICE_TOOL_NAMES = [
  'list_services',
  'service_status',
  'enable_service',
  'disable_service',
] as const;

export type ServiceToolName = (typeof SERVICE_TOOL_NAMES)[number];

/**
 * @summary True cuando el nombre corresponde a una tool de servicios.
 */
export function isServiceTool(name: unknown): name is ServiceToolName {
  return typeof name === 'string' && (SERVICE_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * @summary Clase de riesgo de un servicio (define el guardrail aplicable).
 * - 'core': módulo base sin toggle: inmodificable por el agente (deny-list).
 * - 'protected': premium o default-OFF: cambio solo con aprobación humana (HITL).
 * - 'standard': resto de los toggleables: cambio directo permitido.
 */
export type ServiceRisk = 'core' | 'protected' | 'standard';

const CORE_IDS: ReadonlySet<string> = new Set(CORE_MODULES.map((m) => m.id));

/**
 * @summary Clasifica un servicio por riesgo. Devuelve null si no existe.
 */
export function serviceRisk(feature: string): ServiceRisk | null {
  if (CORE_IDS.has(feature)) return 'core';
  const info = MODULES_BY_FEATURE.get(feature);
  if (!info) return null;
  if (info.premium || DEFAULT_OFF_FEATURES.has(feature)) return 'protected';
  return 'standard';
}

/**
 * @summary Estado efectivo de un servicio (misma semántica que modules.ts):
 * los default-OFF quedan apagados salvo override explicito true; el resto
 * queda encendido salvo override false. Con tenantId, la fila del tenant gana
 * y se hereda la global (CW-131.1).
 */
export function serviceState(feature: string, tenantId?: string): 'on' | 'off' {
  const override = getFeatureOverride(feature, resolveOverrideScope(tenantId));
  if (override === true) return 'on';
  if (override === false) return 'off';
  return DEFAULT_OFF_FEATURES.has(feature) ? 'off' : 'on';
}

/**
 * @summary Scope de override para un actor: las corridas del owner usan el
 * tenant simbolico 'default' y escriben/leen la fila global (''); cualquier
 * otro tenant opera sobre su propia fila (CW-131.1).
 */
function resolveOverrideScope(tenantId?: string): string | undefined {
  return tenantId && tenantId !== 'default' ? tenantId : undefined;
}

/**
 * @summary Aplica un cambio de estado sobre feature_overrides, con la MISMA
 * semántica que el toggle manual de modules-routes.ts, scoped al tenant del
 * actor (CW-131.1): corridas de owner escriben la fila global; las de otro
 * tenant, su fila propia.
 */
function applyServiceChange(
  action: 'enable_service' | 'disable_service',
  feature: string,
  tenantId?: string
): 'on' | 'off' {
  const scope = resolveOverrideScope(tenantId);
  if (action === 'disable_service') {
    setFeatureOverride(feature, false, scope);
    return 'off';
  }
  // enable: los default-OFF necesitan override explicito true; el resto vuelve
  // al default (borrando el override OFF).
  if (DEFAULT_OFF_FEATURES.has(feature)) {
    setFeatureOverride(feature, true, scope);
  } else {
    deleteFeatureOverride(feature, scope);
  }
  return 'on';
}

/**
 * @summary Item de servicio tal como lo ve el agente (lenguaje simple).
 */
export interface ServiceListItem {
  feature: string;
  label: string;
  description: string;
  group: string;
  state: 'on' | 'off';
  risk: ServiceRisk;
  /** false solo para servicios core (inmodificables). */
  actionable: boolean;
}

/**
 * @summary Catálogo completo: grupos toggleables + servicios core (solo lectura).
 */
export interface ServiceCatalog {
  groups: Array<{ id: string; label: string; description: string; modules: ServiceListItem[] }>;
  core: Array<{ id: string; label: string; description: string }>;
  manageUrl: string;
}

/**
 * @summary Arma el catálogo de servicios con su estado actual.
 * @param tenantId - Scope de estado: fila del tenant con fallback global.
 */
export function listServices(tenantId?: string): ServiceCatalog {
  return {
    groups: MODULE_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      description: g.description,
      modules: g.modules.map((m) => ({
        feature: m.feature,
        label: m.label,
        description: m.description,
        group: g.label,
        state: serviceState(m.feature, tenantId),
        risk: serviceRisk(m.feature) ?? 'standard',
        actionable: true,
      })),
    })),
    core: CORE_MODULES.map((m) => ({ id: m.id, label: m.label, description: m.description })),
    manageUrl: '/admin/modules',
  };
}

/**
 * @summary Marca de la propuesta que persiste en el blackboard: al aprobar el
 * gate en la bandeja, applyServiceProposal reconoce este shape y aplica el
 * cambio con el visto bueno humano.
 */
export const SERVICE_PROPOSAL_KIND = 'service_proposal';

export interface ServiceProposal {
  __kind: typeof SERVICE_PROPOSAL_KIND;
  action: 'enable_service' | 'disable_service';
  feature: string;
  label: string;
  /** Riesgo real del servicio: 'standard' cuando un tenant no-owner propone un
   * cambio que un humano del owner aplicaría directo (CW-131.1). */
  risk: 'protected' | 'standard';
  /** Qué falta para que el cambio tenga efecto real. */
  requires: 'human_approval';
  applied: false;
}

/**
 * @summary Resultado uniforme de runServiceTool.
 */
export type ServiceToolResult =
  | { ok: true; value: Record<string, unknown>; guardrail?: string }
  | { ok: false; error: string };

function asFeature(raw: unknown): string | null {
  const feature = String((raw as { feature?: unknown })?.feature ?? '').trim();
  return feature || null;
}

/**
 * @summary Punto de entrada de las tools de servicios (lo invoca el executor
 * default de tool_mcp del goal-runner).
 * @param tool - Una de SERVICE_TOOL_NAMES.
 * @param args - Argumentos del paso (config.arguments o config.inputs del nodo).
 * @param opts.approvedBy - Actor humano que aprobó (solo vía applyServiceProposal).
 * @param opts.tenantId - Tenant de la corrida: 'default'/undefined es el owner
 *   (togglea la fila global); otro tenant propone cualquier cambio y, al
 *   aprobarse, aplica sobre su propia fila (CW-131.1).
 */
export function runServiceTool(
  tool: ServiceToolName,
  args: unknown,
  opts?: { approvedBy?: string; tenantId?: string }
): ServiceToolResult {
  if (tool === 'list_services') {
    return { ok: true, value: { services: listServices(resolveOverrideScope(opts?.tenantId)) } };
  }

  const feature = asFeature(args);
  if (!feature) {
    return { ok: false, error: `La tool "${tool}" necesita arguments.feature (nombre del servicio).` };
  }

  if (tool === 'service_status') {
    const risk = serviceRisk(feature);
    if (!risk) {
      return { ok: false, error: `Servicio desconocido: "${feature}". Usá list_services para ver los disponibles.` };
    }
    const info = MODULES_BY_FEATURE.get(feature);
    return {
      ok: true,
      value: {
        feature,
        label: info?.label ?? CORE_MODULES.find((m) => m.id === feature)?.label ?? feature,
        state: serviceState(feature, resolveOverrideScope(opts?.tenantId)),
        risk,
        actionable: risk !== 'core',
        manageUrl: '/admin/modules',
      },
    };
  }

  // enable_service / disable_service
  const risk = serviceRisk(feature);
  if (!risk) {
    return { ok: false, error: `Servicio desconocido: "${feature}". Usá list_services para ver los disponibles.` };
  }
  if (risk === 'core') {
    return {
      ok: false,
      error: `El servicio "${feature}" es parte del mínimo del sistema y no se puede encender ni apagar.`,
    };
  }
  // CW-131.1: desde una corrida de tenant no-owner, TODO cambio de toggle es
  // una propuesta HITL (incluso servicios standard): tocar overrides globales
  // desde una cuenta de empresa exige un humano del owner. El owner/default
  // (o un approvedBy humano) sigue aplicando directo.
  const tenantScoped = resolveOverrideScope(opts?.tenantId) !== undefined;
  if ((risk === 'protected' || tenantScoped) && !opts?.approvedBy) {
    const info = MODULES_BY_FEATURE.get(feature);
    const proposal: ServiceProposal = {
      __kind: SERVICE_PROPOSAL_KIND,
      action: tool,
      feature,
      label: info?.label ?? feature,
      risk,
      requires: 'human_approval',
      applied: false,
    };
    // Sin efecto real: el guardrail fuerza el gate HITL (approval 'always' u
    // 'on_guardrail_fail') y el cambio se aplica recién al aprobar (bandeja).
    return {
      ok: true,
      value: { proposal, applied: false },
      guardrail: 'service_change_requires_human_approval',
    };
  }

  const state = applyServiceChange(tool, feature, opts?.tenantId);
  logger.info(
    `[service-tools] ${tool} "${feature}" aplicado (risk=${risk}, actor=${opts?.approvedBy ?? 'agent'}, tenant=${opts?.tenantId ?? 'default'}) → state=${state}`
  );
  return { ok: true, value: { applied: true, action: tool, feature, state } };
}

/**
 * @summary Aplica la propuesta de un nodo tool_mcp cuando el humano aprueba el
 * gate en la bandeja. Lee el artefacto del blackboard; si es una propuesta de
 * servicio protegido, la ejecuta con el actor humano.
 * @returns null si el nodo no tiene propuesta de servicio (no hace nada);
 *   caso contrario el resultado de la tool con el efecto ya aplicado (o error).
 *   Ante un run inexistente o un blackboard ilegible tambien devuelve null:
 *   esta pensado para la ruta de aprobacion, donde runOr404 ya valido.
 */
export function applyServiceProposal(
  runId: string,
  nodeId: string,
  tenantId: string,
  approvedBy: string
): ServiceToolResult | null {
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
  const proposal = (artifact as { proposal?: Partial<ServiceProposal> })?.proposal;
  if (
    !proposal ||
    proposal.__kind !== SERVICE_PROPOSAL_KIND ||
    (proposal.action !== 'enable_service' && proposal.action !== 'disable_service') ||
    typeof proposal.feature !== 'string'
  ) {
    return null;
  }
  const result = runServiceTool(proposal.action, { feature: proposal.feature }, { approvedBy, tenantId });
  logger.info(
    `[service-tools] propuesta ${proposal.action} "${proposal.feature}" ${result.ok ? 'aplicada' : 'falló'} tras aprobación de ${approvedBy}`
  );
  return result;
}
