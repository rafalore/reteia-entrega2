/**
 * runtime-feature.ts - Feature flag del runtime agentico v2 (CW-90, slice 3).
 *
 * `agentic_runtime` es el unico modulo con default OFF real: a diferencia del
 * resto (default ON salvo override explicito), el runtime agentico solo corre
 * con un override activo (`enabled = 1`). El preset Total del catalogo de
 * modulos usa el borrado de override para "prender" modulos, lo que en este
 * caso lo deja apagado: prenderlo exige el toggle individual o
 * `setFeatureOverride('agentic_runtime', true)`.
 *
 * CW-131.1: el override es por tenant. La fila especifica del tenant gana;
 * si no existe, hereda la fila global (`tenant_id = ''`). Sin parametro, se
 * resuelve el tenant del contexto activo (getCurrentTenantId) y, fuera de un
 * request, el global.
 *
 * OFF-by-default: sin wiring en rutas; este helper solo es consumido por el
 * runtime y sus tests (CW-92+).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getFeatureOverride } from '../db';
import { getCurrentTenantId } from '../tenant';

/**
 * @summary Dice si el runtime agentico v2 esta habilitado para un tenant.
 * @description Opt-in estricto: solo devuelve true con un override explicito
 * `enabled = 1`. Resolucion por tenant (CW-131.1): fila del tenant gana, luego
 * la global; sin ninguna, apagado (fail-closed).
 * @param tenantId - Tenant a consultar; omitir para resolver el tenant activo
 *   (getCurrentTenantId) y, en background, el global.
 * @param userId - Usuario a consultar (reservado, hoy no filtra).
 * @returns true solo si el override (tenant o global) prende el flag.
 */
export function isAgenticRuntimeEnabled(tenantId?: string, _userId?: number): boolean {
  return getFeatureOverride('agentic_runtime', tenantId ?? getCurrentTenantId() ?? undefined) === true;
}
