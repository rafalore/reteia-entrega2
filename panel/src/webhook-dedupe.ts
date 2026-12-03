/**
 * webhook-dedupe.ts - Idempotencia de eventos de webhook y tolerance de timestamp.
 *
 * @module webhook-dedupe
 *
 * Los webhooks entrantes se pueden repetir (retries del provider, redes, o
 * reenvio malicioso de un evento capturado). Sin idempotencia, un replay
 * duplica efectos (items de inbox, publicaciones, disparos de automatizacion).
 * Este modulo mantiene un registro en memoria de event_id vistos por scope
 * con TTL de 24h: el primer arribo procesa, los replays responden 200
 * marcados como duplicated sin re-ejecutar efectos.
 *
 * Alcance: proceso unico (el panel corre como un solo proceso Bun). No es
 * dedupe distribuido; si el panel escalara a multiples workers habria que
 * mover esto a una tabla SQLite compartida.
 *
 * Tambien expone isTimestampFresh: tolerance de 5 minutos sobre el header de
 * timestamp (epoch s/ms o ISO 8601). Ausencia -> true (los senders existentes
 * todavia no mandan timestamp; se acepta durante la transicion).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const DEFAULT_TOLERANCE_MS = 5 * 60 * 1000; // 5 min
const MAX_ENTRIES = 10_000;

/** key `${scope}:${id}` -> expiry epoch ms. */
const seen = new Map<string, number>();

let lastSweep = 0;
const SWEEP_INTERVAL_MS = 60 * 1000;

function sweepIfDue(now: number): void {
  if (now - lastSweep < SWEEP_INTERVAL_MS) return;
  lastSweep = now;
  for (const [key, expiry] of seen) {
    if (expiry <= now) seen.delete(key);
  }
  // Proteccion de memoria: si un scope recibe mas de MAX_ENTRIES eventos
  // distintos en 24h, se caen los mas viejos (peor caso, replay tardio).
  while (seen.size > MAX_ENTRIES) {
    const oldest = seen.keys().next().value;
    if (oldest === undefined) break;
    seen.delete(oldest);
  }
}

/**
 * @summary Marca un evento como visto y dice si es un replay duplicado.
 * @param scope - Namespace del endpoint (p. ej. 'reteia-inbound', 'automation:zapier').
 * @param id - Identificador del evento (event_id / id del payload).
 * @param ttlMs - Cuanto tiempo se recuerda el evento. Default 24h.
 * @returns true si el evento ya fue visto dentro del TTL (no reprocesar).
 */
export function isDuplicateEvent(scope: string, id: string, ttlMs: number = DEFAULT_TTL_MS): boolean {
  const key = `${scope}:${id}`;
  const now = Date.now();
  sweepIfDue(now);
  const expiry = seen.get(key);
  if (expiry !== undefined && expiry > now) return true;
  seen.set(key, now + ttlMs);
  return false;
}

/**
 * @summary Tolerance de freshness para el header de timestamp de un webhook.
 * @param value - Header timestamp: epoch segundos, epoch milisegundos o ISO 8601.
 * @param toleranceMs - Ventana +/- permitida. Default 5 minutos.
 * @returns true si el timestamp es fresco o ausente; false si es viejo o invalido.
 */
export function isTimestampFresh(value: string | undefined, toleranceMs: number = DEFAULT_TOLERANCE_MS): boolean {
  if (!value) return true;
  const t = value.trim();
  if (!t) return true;
  let ms: number;
  if (/^\d+$/.test(t)) {
    const n = Number.parseInt(t, 10);
    ms = t.length >= 13 ? n : n * 1000;
  } else {
    const parsed = Date.parse(t);
    if (Number.isNaN(parsed)) return false;
    ms = parsed;
  }
  return Math.abs(Date.now() - ms) <= toleranceMs;
}

/** @summary Limpia el registro (tests). */
export function resetWebhookDedupe(): void {
  seen.clear();
  lastSweep = 0;
}
