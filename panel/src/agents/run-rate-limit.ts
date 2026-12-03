/**
 * @module run-rate-limit
 * @summary Rate-limit de corridas de agentes por tenant (CW-131.4).
 * @description Tope simple por ventana deslizante de 1 hora sobre
 * `agent_runs.created_at` (ISO-8601 UTC, comparacion lexicografica valida):
 * un tenant no puede crear mas de N corridas por hora, pase lo que pase con
 * el cupo de goals concurrentes (CW-94). Frena tanto ejecuciones disparadas a
 * mano como tormentas de encolados/drains, que de otro modo seguirian creando
 * corridas mientras haya cupo de cola.
 *
 * Default: 20 corridas/hora/tenant. Override con `AGENTIC_MAX_RUNS_PER_HOUR`
 * (entero > 0; valores invalidos caen al default). El limit es por tenant:
 * el tenant 'default' tiene su propia ventana.
 *
 * Decision: la ventana es deslizante (se cuenta lo creado en la ultima hora),
 * no fija por reloj, para no dar picos gratis al arrancar cada hora en punto.
 */
import { db } from '../db';

/** Ventana deslizante: 1 hora. */
export const RUN_RATE_WINDOW_MS = 60 * 60 * 1000;

/** Default de corridas por hora por tenant (override: AGENTIC_MAX_RUNS_PER_HOUR). */
export const DEFAULT_MAX_RUNS_PER_HOUR = 20;

/**
 * @summary Limite efectivo de corridas/hora: env AGENTIC_MAX_RUNS_PER_HOUR si
 * es un entero > 0, si no el default. Fail-safe: nunca devuelve < 1.
 */
export function maxRunsPerHour(): number {
  const raw = Number(process.env.AGENTIC_MAX_RUNS_PER_HOUR);
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return DEFAULT_MAX_RUNS_PER_HOUR;
}

/**
 * @summary Cuenta corridas creadas del tenant desde `sinceIso` (inclusive).
 * @param tenantId - Tenant dueño de las corridas.
 * @param sinceIso - Cota inferior ISO-8601 UTC (lexicografica = cronologica).
 */
export function recentRunsCount(tenantId: string, sinceIso: string): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE tenant_id = ? AND created_at >= ?`)
    .get(tenantId, sinceIso) as { n: number };
  return row.n;
}

/**
 * @summary Evalua el rate-limit para un tenant en un instante dado.
 * @param tenantId - Tenant que quiere crear una corrida.
 * @param now - Instante de evaluacion (default: ahora; inyectable en tests).
 * @returns allowed=false cuando la ventana ya tiene `limit` corridas.
 */
export function checkRunRateLimit(
  tenantId: string,
  now: Date = new Date()
): { allowed: boolean; limit: number; count: number } {
  const limit = maxRunsPerHour();
  const since = new Date(now.getTime() - RUN_RATE_WINDOW_MS).toISOString();
  const count = recentRunsCount(tenantId, since);
  return { allowed: count < limit, limit, count };
}
