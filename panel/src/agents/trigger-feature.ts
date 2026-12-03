/**
 * trigger-feature.ts - Feature flags por tipo de trigger (CW-93, slice 1).
 *
 * Mismo patron opt-in estricto que agentic_runtime (runtime-feature.ts): cada
 * tipo de trigger (webhook/schedule/inbox/rss) tiene su flag
 * `agentic_trigger_<tipo>` que solo prende con un override explicito
 * `enabled = 1`. Sin override, apagado: nunca se prende solo, y ningun preset
 * de modulos lo prende (DEFAULT_OFF_FEATURES en modules.ts).
 *
 * Ademas del flag propio, disparar un trigger exige el runtime agentico
 * prendido (isAgenticRuntimeEnabled): los triggers son una pieza del runtime,
 * no un modulo independiente.
 *
 * CW-131.1: los flags se resuelven por tenant (fila del tenant gana, luego la
 * global `tenant_id = ''`).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getFeatureOverride } from '../db';
import type { TriggerType } from './triggers';

/**
 * @summary Nombre del feature flag de cada tipo de trigger.
 */
export function triggerFeatureName(type: TriggerType): string {
  return `agentic_trigger_${type}`;
}

/**
 * @summary Dice si un tipo de trigger esta habilitado.
 * @description Opt-in estricto: solo true con override explicito. Sin override
 * o con override false, apagado (fail-closed). Resolucion por tenant (CW-131.1):
 * fila del tenant gana, luego la global.
 * @param tenantId - Tenant a consultar; omitir para el global.
 */
export function isTriggerTypeEnabled(type: TriggerType, tenantId?: string): boolean {
  return getFeatureOverride(triggerFeatureName(type), tenantId) === true;
}
