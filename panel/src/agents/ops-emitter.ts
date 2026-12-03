/**
 * ops-emitter.ts - Emisor de eventos operativos del panel hacia el motor de
 * notificaciones de SgChat (NotifierEvent@1.0.0, contrato FROZEN en
 * /mnt/mail/shared/contracts/notifier_event_v1.json).
 *
 * Ownership split (coordinado con SgChat/Veneia, CT 2010):
 * - SgChat owns la notification engine + transports + ABM de destinatarios.
 * - Reteia (este modulo) SOLO EMITE eventos y no consume ninguno.
 * - `src/agents/notifications.ts` (banner HITL in-panel) NO se extiende para
 *   ops: es aviso al usuario del panel, no alerting cross-sistema.
 * - Nunca se emiten eventos `handoff.*`: eso es del engine de Veneia.
 *
 * Eventos ops.* (set cerrado por contrato):
 * - ops.llm_down       (critical): una ruta/sector LLM fallo de forma sostenida.
 * - ops.degraded       (warning):  degradacion con salvata (fallback local).
 * - ops.breaker_open   (critical): breaker abierto (API-only hoy: no hay breaker
 *   en el panel; el helper queda listo para cuando exista).
 * - ops.latency_high   (warning):  latencia sostenida alta (API-only hoy).
 * - ops.error_rate_high (high):     tasa de error sostenida alta (API-only hoy).
 *
 * Gates (todo OFF-by-default):
 * - Global: env `OPS_NOTIFIER_ENABLED` (default off). Apagado = no-op
 *   byte-identico, sin costo.
 * - Por tenant: opt-in en `app_settings` bajo la key
 *   `ops_notifier_enabled:<tenantId>` (mismo patron per-tenant que
 *   `home_brief:<tenantId>:*`). Los eventos platform-global (tenant_id null)
 *   solo pasan por el gate global.
 * - Endpoint: env `OPS_NOTIFIER_ENDPOINT`. Vacio = no-op local con log debug
 *   (no sale red).
 *
 * Transporte: fire-and-forget con timeout (5s) y fail-open absoluto: un
 * transporte que falla NUNCA tira ni retrasa al llamador.
 *
 * Senales cableadas hoy (reales):
 * - orchestrator-v2: nodo llm agotado/fallido -> ops.llm_down.
 * - orchestrator-v2: nodo llm salvado por fallback Ollama -> ops.degraded.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getAppSetting, setAppSetting } from '../db';
import { getTenantTimezone } from '../time-context';
import { logger } from '../logger';

// ============================================================================
// Contrato NotifierEvent@1.0.0 (shape exacto, FROZEN)
// ============================================================================

/**
 * @summary Tipos de evento operativos emitibles (set cerrado del contrato).
 */
export const OPS_EVENT_TYPES = [
  'ops.llm_down',
  'ops.degraded',
  'ops.breaker_open',
  'ops.latency_high',
  'ops.error_rate_high',
] as const;

export type OpsEventType = (typeof OPS_EVENT_TYPES)[number];

/**
 * @summary Severidades del contrato (enum cerrado).
 */
export type OpsSeverity = 'info' | 'warning' | 'high' | 'critical';

/**
 * @summary Evento NotifierEvent tal como sale hacia el endpoint de SgChat.
 * @description Shape exacto del contrato: `{tenant_id|null, event_type, area,
 * severity, dedupe_key, payload, summary}`. `dedupe_key` =
 * `<event_type>:<domain_id>`; para ops.* `domain_id` = route/sector id.
 */
export interface OpsNotifierEvent {
  /** Tenant origen; null = platform-global (scope super_admin/partner). */
  tenant_id: string | null;
  /** Tipo de evento (set cerrado, ver {@link OPS_EVENT_TYPES}). */
  event_type: OpsEventType;
  /** Area del catalogo extensible; para ops.* siempre 'ops'. */
  area: string;
  /** Severidad (enum cerrado del contrato). */
  severity: OpsSeverity;
  /** Formato contract: `<event_type>:<domain_id>`. */
  dedupe_key: string;
  /** Datos duros del evento (libre por event_type). */
  payload: Record<string, unknown>;
  /** Resumen legible; fail-open a solo datos duros (null si no hay). */
  summary: string | null;
}

// ============================================================================
// Gates
// ============================================================================

/**
 * @summary Gate global (env `OPS_NOTIFIER_ENABLED`, OFF por default).
 * @description Lee el env en cada llamada asi los tests pueden fliparlo sin
 * reiniciar el proceso. Cualquier valor distinto de 'true' = apagado.
 */
export function isOpsNotifierGloballyEnabled(): boolean {
  return (process.env.OPS_NOTIFIER_ENABLED || '').trim().toLowerCase() === 'true';
}

/**
 * @summary Key de app_settings del opt-in per-tenant.
 * @description Mismo patron que `home_brief:<tenantId>:*`: app_settings con
 * segmento de tenant en la key, sin tabla nueva.
 */
export function opsNotifierOptInKey(tenantId: string): string {
  return `ops_notifier_enabled:${tenantId}`;
}

/**
 * @summary Opt-in per-tenant del ops notifier (OFF por default).
 * @param tenantId - Tenant a consultar.
 * @returns true solo si el tenant tiene `ops_notifier_enabled:<tenantId>` = 'true'.
 */
export function isOpsNotifierEnabledForTenant(tenantId: string): boolean {
  try {
    return getAppSetting(opsNotifierOptInKey(tenantId)) === 'true';
  } catch {
    return false;
  }
}

/**
 * @summary Persiste el opt-in per-tenant del ops notifier.
 * @param tenantId - Tenant a configurar.
 * @param enabled - true = el tenant opta a recibir/emitir eventos ops.
 */
export function setOpsNotifierOptIn(tenantId: string, enabled: boolean): void {
  setAppSetting(opsNotifierOptInKey(tenantId), enabled ? 'true' : 'false');
}

/**
 * @summary Resuelve si un evento dado puede emitirse.
 * @description Global apagado => nada (byte-identico). Tenant null
 * (platform-global) => solo gate global. Tenant concreto => global + opt-in
 * del tenant. Falla cerrado: cualquier error de lectura = no emitir.
 */
export function opsNotifierAllows(tenantId: string | null): boolean {
  if (!isOpsNotifierGloballyEnabled()) return false;
  if (tenantId === null) return true;
  return isOpsNotifierEnabledForTenant(tenantId);
}

// ============================================================================
// Transporte (fire-and-forget, fail-open, con timeout)
// ============================================================================

const TRANSPORT_TIMEOUT_MS = 5_000;

type OpsTransport = (event: OpsNotifierEvent) => void | Promise<void>;

let injectedTransport: OpsTransport | null = null;

/**
 * @summary Inyecta el transporte usado por el emisor (tests only).
 * @description Mismo patron que `__setProviderExecutorForTest` en llm.ts:
 * sin argumento restaura el transporte HTTP default.
 * @param fn - Transporte a usar, u omitir para restaurar el default.
 */
export function __setOpsTransportForTest(fn?: OpsTransport): void {
  injectedTransport = fn || null;
}

/**
 * @summary Transporte default: POST JSON al endpoint configurado.
 * @description Endpoint vacio = no-op local con log (no sale red). Timeout con
 * AbortController; cualquier fallo se loguea y se traga (fail-open).
 */
async function postToEndpoint(event: OpsNotifierEvent): Promise<void> {
  const endpoint = (process.env.OPS_NOTIFIER_ENDPOINT || '').trim();
  if (!endpoint) {
    logger.info(
      `[ops-emitter] OPS_NOTIFIER_ENDPOINT vacio: evento ${event.dedupe_key} recolectado localmente (no-op).`
    );
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRANSPORT_TIMEOUT_MS);
  try {
    await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
      signal: controller.signal,
    });
  } catch (err: any) {
    logger.error(`[ops-emitter] transporte fallo para ${event.dedupe_key} (fail-open):`, err?.message || err);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @summary Despacha el evento fire-and-forget: nunca espera, nunca tira.
 */
function dispatch(event: OpsNotifierEvent): void {
  try {
    const transport = injectedTransport || postToEndpoint;
    const result = transport(event);
    if (result && typeof (result as Promise<void>).catch === 'function') {
      (result as Promise<void>).catch((err: any) => {
        logger.error(
          `[ops-emitter] transporte fallo para ${event.dedupe_key} (fail-open):`,
          err?.message || err
        );
      });
    }
  } catch (err: any) {
    logger.error(`[ops-emitter] transporte fallo para ${event.dedupe_key} (fail-open):`, err?.message || err);
  }
}

// ============================================================================
// API de emision
// ============================================================================

/**
 * @summary Input de {@link emitOpsEvent}.
 */
export interface EmitOpsEventInput {
  /** Tenant origen; null = platform-global. */
  tenantId: string | null;
  /** Tipo de evento ops.* (cerrado). */
  eventType: OpsEventType;
  /** Route/sector id que fallo (el domain_id del dedupe_key). */
  domainId: string;
  severity: OpsSeverity;
  /** Datos duros del evento (se le agrega contexto temporal del tenant). */
  payload?: Record<string, unknown>;
  /** Resumen legible (null = solo datos duros). */
  summary?: string | null;
}

/**
 * @summary Emite un evento operativo segun el contrato NotifierEvent@1.0.0.
 * @description Gating (global + opt-in tenant) ANTES de cualquier costo: con
 * todo apagado no toca red ni DB de settings mas alla del chequeo de opt-in.
 * Fire-and-forget: devuelve el evento armado o null si quedo gateado; nunca
 * tira ni bloquea al llamador.
 * @returns El evento emitido, o null si el gate lo detuvo (o ante error interno).
 */
export function emitOpsEvent(input: EmitOpsEventInput): OpsNotifierEvent | null {
  try {
    if (!opsNotifierAllows(input.tenantId)) return null;

    const domainId = String(input.domainId || '').trim() || 'unknown';
    const event: OpsNotifierEvent = {
      tenant_id: input.tenantId,
      event_type: input.eventType,
      area: 'ops',
      severity: input.severity,
      dedupe_key: `${input.eventType}:${domainId}`,
      payload: {
        ...input.payload,
        domain_id: domainId,
        emitted_at: new Date().toISOString(),
        timezone: getTenantTimezone(),
      },
      summary: input.summary ?? null,
    };
    dispatch(event);
    return event;
  } catch (err: any) {
    logger.error('[ops-emitter] error interno emitiendo (fail-open):', err?.message || err);
    return null;
  }
}

// ============================================================================
// Helpers tipados por evento (uno por ops.* del contrato)
// ============================================================================

export interface OpsHelperOptions {
  tenantId?: string | null;
  payload?: Record<string, unknown>;
  summary?: string | null;
  severity?: OpsSeverity;
}

/**
 * @summary Emite `ops.llm_down` para una ruta/sector LLM caido.
 * @param domainId - Route/sector id (p. ej. `goal-<id>`, nombre de ruta LLM).
 * @param opts - tenantId, payload extra y summary (datos duros).
 */
export function emitOpsLlmDown(domainId: string, error: string, opts: OpsHelperOptions = {}): OpsNotifierEvent | null {
  return emitOpsEvent({
    tenantId: opts.tenantId ?? null,
    eventType: 'ops.llm_down',
    domainId,
    severity: opts.severity ?? 'high',
    payload: { error, ...opts.payload },
    summary: opts.summary ?? `Ruta/sector LLM caido: ${domainId}. Error: ${error}`,
  });
}

/**
 * @summary Emite `ops.degraded` cuando una degradacion se salvo con fallback.
 * @param domainId - Route/sector id degradado.
 * @param detail - Que degradacion ocurrio (p. ej. 'fallback:ollama').
 */
export function emitOpsDegraded(domainId: string, detail: string, opts: OpsHelperOptions = {}): OpsNotifierEvent | null {
  return emitOpsEvent({
    tenantId: opts.tenantId ?? null,
    eventType: 'ops.degraded',
    domainId,
    severity: opts.severity ?? 'warning',
    payload: { detail, ...opts.payload },
    summary: opts.summary ?? `Servicio degradado en ${domainId}: ${detail}`,
  });
}

/**
 * @summary Emite `ops.breaker_open` (API-only hoy: el panel no tiene breaker).
 */
export function emitOpsBreakerOpen(domainId: string, detail: string, opts: OpsHelperOptions = {}): OpsNotifierEvent | null {
  return emitOpsEvent({
    tenantId: opts.tenantId ?? null,
    eventType: 'ops.breaker_open',
    domainId,
    severity: opts.severity ?? 'critical',
    payload: { detail, ...opts.payload },
    summary: opts.summary ?? `Breaker abierto en ${domainId}: ${detail}`,
  });
}

/**
 * @summary Emite `ops.latency_high` (API-only hoy: falta sampler de latencia).
 * @param latencyMs - Latencia observada.
 * @param thresholdMs - Umbral superado.
 */
export function emitOpsLatencyHigh(domainId: string, latencyMs: number, thresholdMs: number, opts: OpsHelperOptions = {}): OpsNotifierEvent | null {
  return emitOpsEvent({
    tenantId: opts.tenantId ?? null,
    eventType: 'ops.latency_high',
    domainId,
    severity: opts.severity ?? 'warning',
    payload: { latency_ms: latencyMs, threshold_ms: thresholdMs, ...opts.payload },
    summary: opts.summary ?? `Latencia alta en ${domainId}: ${latencyMs}ms (umbral ${thresholdMs}ms)`,
  });
}

/**
 * @summary Emite `ops.error_rate_high` (API-only hoy: falta sampler de errores).
 * @param errorRate - Tasa observada (0 a 1).
 * @param thresholdRate - Umbral superado (0 a 1).
 */
export function emitOpsErrorRateHigh(domainId: string, errorRate: number, thresholdRate: number, opts: OpsHelperOptions = {}): OpsNotifierEvent | null {
  return emitOpsEvent({
    tenantId: opts.tenantId ?? null,
    eventType: 'ops.error_rate_high',
    domainId,
    severity: opts.severity ?? 'high',
    payload: { error_rate: errorRate, threshold_rate: thresholdRate, ...opts.payload },
    summary: opts.summary ?? `Tasa de error alta en ${domainId}: ${(errorRate * 100).toFixed(1)}% (umbral ${(thresholdRate * 100).toFixed(1)}%)`,
  });
}

/**
 * @summary Domain id (sector) de una corrida agentica para dedupe_key ops.*.
 * @description El "sector" que se fue stale: el goal si la corrida es de un
 * goal, o el preset como catalogo grueso. Coalesce el burst de fallas de una
 * misma corrida/sector en una sola alerta por ventana (lado SgChat).
 */
export function opsDomainIdForRun(run: { goal_id: string | null; preset: string }): string {
  return run.goal_id ? `goal-${run.goal_id}` : `preset-${run.preset}`;
}
