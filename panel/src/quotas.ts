/*
 * quotas.ts - Cuotas por tenant: medicion + enforcement (slice S8a).
 *
 * Mide el consumo mensual de dos metricas limitadas por plan y bloquea cuando
 * el tenant supera su tope:
 *
 * - 'llm_calls': llamadas a LLMs (ruta /admin/generate).
 * - 'posts':      publicaciones (ruta /admin/publish/:id).
 *
 * Los limites NO viven aca: vienen de los flags numericos de entitlements
 * 'llm_calls_month' y 'posts_month' (resolver en entitlements.ts, contrato
 * firmado con SgChat). Esta tabla (quota_usage) solo cuenta el consumo por
 * (tenant_id, periodo YYYY-MM, metrica).
 *
 * Politica de fallo: FAIL-OPEN (a proposito, y distinto del fail-closed de
 * seguridad de tenant.ts/entitlements.ts). Las cuotas son un tope comercial,
 * no una barrera de seguridad: si la plataforma de entitlements no responde,
 * si el contador no se puede leer/escribir o si el limite es ilimitado, la
 * accion SE PERMITE (el error se loguea y se traga). SOLO se bloquea cuando
 * el contador del periodo actual alcanzo un limite numerico conocido.
 *
 * CW-131.2: el runtime agentico usa la variante FAIL-CLOSED
 * (checkAndConsumeQuotaStrict): el wallet del harness no puede gastar sin un
 * tope conocido. La politica general de este archivo sigue siendo fail-open.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: entitlements.ts,
 * tenant.ts, scripts/migrate.ts (tabla quota_usage).
 * License: see the LICENSE file at the project root.
 */
import type { Database } from 'bun:sqlite';
import { getEntitlements, FREE_TIER_FLAGS, type BundleFlag } from './entitlements';
import { logger } from './logger';

/**
 * @summary Metricas de cuota medidas por este modulo.
 */
export const QUOTA_METRICS = ['llm_calls', 'posts'] as const;
export type QuotaMetric = (typeof QUOTA_METRICS)[number];

/**
 * @summary Flag de entitlements que define el tope mensual de cada metrica.
 */
const FLAG_BY_METRIC: Record<QuotaMetric, BundleFlag> = {
  llm_calls: 'llm_calls_month',
  posts: 'posts_month',
};

/** "Sin tope": limite que nunca se alcanza (owner, self-hosted con licencia). */
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

/**
 * @summary Resultado de un chequeo/consumo de cuota.
 */
export interface QuotaCheckResult {
  /** True si la accion esta permitida (se consumio una unidad). */
  allowed: boolean;
  /** Unidades consumidas en el periodo actual (tras el incremento, si hubo). */
  used: number;
  /** Tope mensual conocido (Number.MAX_SAFE_INTEGER si es ilimitado). */
  limit: number;
}

/**
 * @summary Periodo de medicion (YYYY-MM) en hora local de la instancia.
 */
function currentPeriod(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * @summary Resuelve el tope mensual de una metrica para un tenant.
 *
 * Pide los entitlements al resolver (que nunca lanza: fallo de plataforma ->
 * snapshot fresco -> tier gratis). Un flag booleano true = ilimitado, false = 0;
 * un flag numerico es el tope. Flag ausente = default del tier gratis.
 *
 * @returns El tope, o null si ni siquiera el limite pudo resolverse (fail-open).
 */
async function resolveLimit(tenantId: string, metric: QuotaMetric): Promise<number | null> {
  const flag = FLAG_BY_METRIC[metric];
  try {
    const ent = await getEntitlements(tenantId, { tenantId, partnerId: null, isOwner: false });
    const value = ent.flags[flag] ?? FREE_TIER_FLAGS[flag];
    if (typeof value === 'boolean') return value ? NO_LIMIT : 0;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    return FREE_TIER_FLAGS[flag] as number;
  } catch (err: any) {
    // Fail-open deliberado: la cuota no bloquea por errores de infra.
    logger.warn(`[quotas] No se pudo resolver el limite de ${metric} para tenant ${tenantId}; se permite.`, err?.message || err);
    return null;
  }
}

/**
 * @summary Cuentas consumidas del tenant en un periodo (0 si no hay fila).
 *
 * Errores de lectura se tragan (fail-open): loguea y devuelve 0, como si el
 * periodo arrancara de cero (el incremento, si falla, tambien se traga).
 */
function readCount(database: Database, tenantId: string, period: string, metric: QuotaMetric): number {
  try {
    const row = database
      .prepare('SELECT count FROM quota_usage WHERE tenant_id = ? AND period = ? AND metric = ?')
      .get(tenantId, period, metric) as { count: number } | undefined;
    return row?.count ?? 0;
  } catch (err: any) {
    logger.warn(`[quotas] No se pudo leer el consumo de ${metric} para tenant ${tenantId}; se permite.`, err?.message || err);
    return 0;
  }
}

/**
 * @summary Incrementa en 1 el contador del periodo actual (upsert).
 *
 * Errores de escritura se tragan (fail-open): loguea y no interrumpe la accion.
 */
function incrementCount(database: Database, tenantId: string, period: string, metric: QuotaMetric): boolean {
  try {
    database
      .prepare(
        `INSERT INTO quota_usage (tenant_id, period, metric, count) VALUES (?, ?, ?, 1)
         ON CONFLICT(tenant_id, period, metric) DO UPDATE SET count = count + 1`
      )
      .run(tenantId, period, metric);
    return true;
  } catch (err: any) {
    logger.warn(`[quotas] No se pudo registrar el consumo de ${metric} para tenant ${tenantId}; se permite.`, err?.message || err);
    return false;
  }
}

/**
 * @summary Chequea y consume una unidad de cuota para el periodo actual.
 *
 * 1. Resuelve el tope mensual del tenant (flags de entitlements).
 * 2. Si el tope es ilimitado o no resolvio (error de infra), permite sin contar.
 * 3. Si el contador del periodo ya alcanzo el tope, bloquea (sin incrementar).
 * 4. Si no, incrementa el contador (upsert) y permite.
 *
 * @param database - Conexion SQLite (la de la app).
 * @param tenantId - Tenant que consume (para el dueno, tenantIdForInsert() = 'default').
 * @param metric - Metrica a consumir ('llm_calls' | 'posts').
 * @param now - Epoch ms (parametro de test; default Date.now()).
 * @returns {allowed, used, limit} del periodo actual.
 */
export async function checkAndConsumeQuota(
  database: Database,
  tenantId: string,
  metric: QuotaMetric,
  now: number = Date.now()
): Promise<QuotaCheckResult> {
  const period = currentPeriod(now);
  const limit = await resolveLimit(tenantId, metric);

  // Sin limite conocido (ilimitado o error de infra): permitir sin medir.
  if (limit === null || limit >= NO_LIMIT) {
    return { allowed: true, used: readCount(database, tenantId, period, metric), limit: limit ?? NO_LIMIT };
  }

  const used = readCount(database, tenantId, period, metric);
  if (used >= limit) {
    logger.info(`[quotas] Tenant ${tenantId} sin cuota de ${metric} (${used}/${limit}, ${period}).`);
    return { allowed: false, used, limit };
  }

  incrementCount(database, tenantId, period, metric);
  return { allowed: true, used: used + 1, limit };
}

/**
 * @summary Variante fail-closed de checkAndConsumeQuota (CW-131.2).
 * @description Misma medición y mismos topes, pero pensada para el wallet del
 * runtime agentico: si el limite NO pudo resolverse (error de infra), la
 * accion SE BLOQUEA en vez de permitirse. Un agente autonomo no puede gastar
 * llamadas LLM sin un tope comercial conocido. El tope ilimitado (owner /
 * self-hosted licenciado) sigue siendo un limite resuelto: permite sin contar.
 * @param database - Conexion SQLite (la de la app).
 * @param tenantId - Tenant que consume.
 * @param metric - Metrica a consumir ('llm_calls' | 'posts').
 * @param now - Epoch ms (parametro de test; default Date.now()).
 * @returns {allowed, used, limit} del periodo actual.
 */
export async function checkAndConsumeQuotaStrict(
  database: Database,
  tenantId: string,
  metric: QuotaMetric,
  now: number = Date.now()
): Promise<QuotaCheckResult> {
  const period = currentPeriod(now);
  const limit = await resolveLimit(tenantId, metric);

  // Fail-closed: limite irresoluble -> bloquear (distinto del fail-open general).
  if (limit === null) {
    logger.warn(`[quotas] Fail-closed: limite de ${metric} no resolvible para tenant ${tenantId}; se bloquea.`);
    return { allowed: false, used: readCount(database, tenantId, period, metric), limit: NO_LIMIT };
  }
  if (limit >= NO_LIMIT) {
    return { allowed: true, used: readCount(database, tenantId, period, metric), limit };
  }

  const used = readCount(database, tenantId, period, metric);
  if (used >= limit) {
    logger.info(`[quotas] Tenant ${tenantId} sin cuota de ${metric} (${used}/${limit}, ${period}).`);
    return { allowed: false, used, limit };
  }

  incrementCount(database, tenantId, period, metric);
  return { allowed: true, used: used + 1, limit };
}

/**
 * @summary Reporte de consumo del tenant en el periodo actual.
 *
 * @param database - Conexion SQLite.
 * @param tenantId - Tenant a reportar.
 * @param now - Epoch ms (parametro de test; default Date.now()).
 * @returns Uso por metrica con su tope (ilimitado = Number.MAX_SAFE_INTEGER).
 */
export async function getQuotaUsage(
  database: Database,
  tenantId: string,
  now: number = Date.now()
): Promise<{ period: string; usage: { metric: QuotaMetric; used: number; limit: number }[] }> {
  const period = currentPeriod(now);
  const usage: { metric: QuotaMetric; used: number; limit: number }[] = [];
  for (const metric of QUOTA_METRICS) {
    const limit = await resolveLimit(tenantId, metric);
    usage.push({ metric, used: readCount(database, tenantId, period, metric), limit: limit ?? NO_LIMIT });
  }
  return { period, usage };
}
