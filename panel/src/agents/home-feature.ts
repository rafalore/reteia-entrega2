/**
 * home-feature.ts - Feature flag del home agéntico (CW-138, H1/H2).
 *
 * `home_agentico` sigue la misma semántica opt-in que `agentic_runtime`
 * (CW-90): default OFF real vía DEFAULT_OFF_FEATURES en modules.ts; solo
 * corre con un override explicito `enabled = 1`. La resolución es por tenant
 * (CW-131.1): la fila del tenant gana y, si no existe, se hereda la fila
 * global (`tenant_id = ''`). Sin ninguna, apagado (fail-closed).
 *
 * El endpoint de chat (home-routes.ts) gatea con este flag y falla cerrado
 * (404) cuando está OFF: sin wiring en rutas alcanzable con el flag apagado.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getFeatureOverride } from '../db';
import { getCurrentTenantId } from '../tenant';

/** Nombre del feature flag del home agéntico. */
export const HOME_AGENTIC_FEATURE = 'home_agentico';

/**
 * @summary Dice si el home agéntico está habilitado para un tenant.
 * @description Opt-in estricto: solo devuelve true con un override explicito
 * `enabled = 1` (fila del tenant o global). Resolucion identica a
 * isAgenticRuntimeEnabled (CW-131.1).
 * @param tenantId - Tenant a consultar; omitir para resolver el tenant activo
 *   (getCurrentTenantId) y, en background, el global.
 * @returns true solo si el override (tenant o global) prende el flag.
 */
export function isHomeAgenticEnabled(tenantId?: string): boolean {
  return getFeatureOverride(HOME_AGENTIC_FEATURE, tenantId ?? getCurrentTenantId() ?? undefined) === true;
}
