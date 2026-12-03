/*
 * entitlements.ts - Resolver de entitlements por tenant (slice S2).
 *
 * Devuelve los flags del bundle firmado con SgChat (ai-bridge/ACUERDOS.md
 * "ENTITLEMENTS CONTRACT v2") para un tenant, con dos backends segun el env
 * ENTITLEMENTS_BACKEND:
 *
 * - standalone (default): deriva del license-server local (src/license.ts).
 *   Todos los tenants de la instancia comparten su licencia; el dueño
 *   (isOwner) siempre resuelve todo habilitado.
 * - platform: cliente de entitlements con snapshot fail-safe (workflow §5.1).
 *   Dos transportes segun env:
 *   a) MCP Odoo (slice S3, se usa si ODOO_MCP_URL esta definido): pull directo
 *      por tools/call HTTP (POST {ODOO_MCP_URL}/v1/tools/call con body
 *      { name, arguments: { tenant_id } }). Tool configurable
 *      (ODOO_MCP_TOOL, default 'entitlements.get'), auth Bearer opcional
 *      (ODOO_MCP_API_KEY, vacio = sin header), timeout corto
 *      (ODOO_MCP_TIMEOUT_MS, default 3000 ms).
 *   b) REST firmado (fallback si ODOO_MCP_URL no esta definido): pull a
 *      ENTITLEMENTS_PLATFORM_URL con ENTITLEMENTS_PLATFORM_API_KEY, body
 *      { tenant_id }, response { tenant_id, status, plan, flags,
 *      partner_id, fetched_at }.
 *
 * Fail-safe firmado (NUNCA fail-open): plataforma caida/timeout/403 ->
 * ultimo snapshot cacheado (tabla entitlement_snapshots, TTL corto ~60s);
 * sin snapshot fresco -> tier gratis. Un tenant suspended bloquea todo.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: tenant.ts, features.ts,
 * license.ts, scripts/migrate.ts (tabla entitlement_snapshots).
 * License: see the LICENSE file at the project root.
 */
import { db } from './db';
import { getLicenseStatus, licenseAllowsFeature } from './license';
import { logger } from './logger';
import type { TenantContext } from './tenant';
import { z } from 'zod';

/**
 * @summary Estado comercial del tenant segun el contrato de entitlements.
 */
export type EntitlementStatus = 'active' | 'suspended';

/**
 * @summary Entitlements resueltos de un tenant (shape del contrato §5.1).
 */
export interface TenantEntitlements {
  tenantId: string;
  status: EntitlementStatus;
  plan: string;
  /** Flags del bundle; los numericos (social_networks, users_seats) son topes. */
  flags: Record<string, number | boolean>;
  partnerId: string | null;
  /** Epoch ms en que se resolvio (fetched_at del contrato). */
  fetchedAt: number;
}

/**
 * @summary Flags del bundle firmado: lado Reteia (ai-bridge/ACUERDOS.md).
 */
export const RETEIA_BUNDLE_FLAGS = [
  'blog_content',
  'social_networks',
  'publishing_calendar',
  'brand_assets',
  // Cuotas mensuales por tenant (slice S8a): tope de llamadas LLM y de posts.
  'llm_calls_month',
  'posts_month',
] as const;

/**
 * @summary Flags compartidos del bundle (los setea la venta del bundle).
 */
export const SHARED_BUNDLE_FLAGS = [
  'users_seats',
  'tenant_active',
  'observability',
  'white_label',
] as const;

export const BUNDLE_FLAGS = [...RETEIA_BUNDLE_FLAGS, ...SHARED_BUNDLE_FLAGS] as const;
export type BundleFlag = (typeof BUNDLE_FLAGS)[number];

/**
 * @summary Valores por defecto del tier gratis: fail-closed y usable.
 *
 * Nunca todo habilitado: el tenant sigue pudiendo entrar (tenant_active) pero
 * sin las capacidades de pago del bundle. Es el piso garantizado cuando la
 * plataforma no responde y no hay snapshot fresco.
 */
export const FREE_TIER_FLAGS: Record<BundleFlag, number | boolean> = {
  blog_content: false,
  social_networks: 0,
  publishing_calendar: false,
  brand_assets: false,
  llm_calls_month: 100,
  posts_month: 20,
  users_seats: 1,
  tenant_active: true,
  observability: false,
  white_label: false,
};

/**
 * @summary Defaults de flags por plan (negocio). Odoo empuja plan + overrides;
 * lo que no venga explicito se resuelve con el default del plan, no con el
 * tier gratis (salvo plan desconocido -> fail-closed al tier gratis).
 */
export const PLAN_DEFAULT_FLAGS: Record<string, Record<BundleFlag, number | boolean>> = {
  starter: FREE_TIER_FLAGS,
  pro: {
    blog_content: true,
    social_networks: 5,
    publishing_calendar: true,
    brand_assets: true,
    llm_calls_month: 1000,
    posts_month: 200,
    users_seats: 5,
    tenant_active: true,
    observability: true,
    white_label: false,
  },
};

/**
 * @summary Defaults del plan (case-insensitive). Plan desconocido/ausente ->
 * tier gratis (fail-closed).
 */
export function planDefaultFlags(plan: string | null | undefined): Record<BundleFlag, number | boolean> {
  const key = (plan ?? '').trim().toLowerCase();
  const defaults = PLAN_DEFAULT_FLAGS[key];
  return { ...(defaults ?? FREE_TIER_FLAGS) };
}

/** "Sin tope" para los limits de licencia que no definen un maximo. */
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

/**
 * @summary Opciones de resolucion (utiles para tests; en produccion manda el env).
 */
export interface EntitlementsOptions {
  backend?: 'standalone' | 'platform';
  fetcher?: typeof fetch;
  now?: number;
}

const CACHE_TTL_DEFAULT_MS = 60_000;
const PLATFORM_TIMEOUT_DEFAULT_MS = 3_000;
const ODOO_MCP_TOOL_DEFAULT = 'entitlements.get';
const ODOO_MCP_TIMEOUT_DEFAULT_MS = 3_000;

/**
 * @summary Cache en memoria del backend plataforma (evita un fetch por request).
 */
const platformCache = new Map<string, TenantEntitlements>();

/**
 * @summary Vacia el cache en memoria del backend plataforma (uso en tests).
 */
export function resetEntitlementsCache(): void {
  platformCache.clear();
}

function cacheTtlMs(): number {
  const raw = Number(process.env.ENTITLEMENTS_CACHE_TTL_MS || 0);
  return Number.isFinite(raw) && raw > 0 ? raw : CACHE_TTL_DEFAULT_MS;
}

function platformTimeoutMs(): number {
  const raw = Number(process.env.ENTITLEMENTS_TIMEOUT_MS || 0);
  return Number.isFinite(raw) && raw > 0 ? raw : PLATFORM_TIMEOUT_DEFAULT_MS;
}

/**
 * @summary Timeout del pull MCP a Odoo (env ODOO_MCP_TIMEOUT_MS, default 3s).
 */
function odooMcpTimeoutMs(): number {
  const raw = Number(process.env.ODOO_MCP_TIMEOUT_MS || 0);
  return Number.isFinite(raw) && raw > 0 ? raw : ODOO_MCP_TIMEOUT_DEFAULT_MS;
}

/**
 * @summary Tool MCP de Odoo a invocar (env ODOO_MCP_TOOL, default razonable).
 */
function odooMcpTool(): string {
  const tool = (process.env.ODOO_MCP_TOOL || '').trim();
  return tool || ODOO_MCP_TOOL_DEFAULT;
}

/**
 * @summary Schema tolerante de la respuesta del tool de Odoo.
 *
 * Acepta tanto snake_case (tenant_id, partner_id, fetched_at) como camelCase
 * (tenantId, partnerId, fetchedAt) segun lo que emita el MCP. Tan estricto
 * como la validacion REST: status fuera del contrato o flags no objeto
 * descartan el payload entero (fail-safe).
 */
const odooEntitlementsSchema = z.object({
  tenant_id: z.string().optional(),
  tenantId: z.string().optional(),
  status: z.enum(['active', 'suspended']),
  plan: z.string().optional(),
  flags: z.record(z.string(), z.unknown()),
  partner_id: z.string().nullable().optional(),
  partnerId: z.string().nullable().optional(),
  fetched_at: z.union([z.string(), z.number()]).optional(),
  fetchedAt: z.union([z.string(), z.number()]).optional(),
});

/**
 * @summary Selecciona el backend segun env (default standalone).
 */
function resolveBackend(opts: EntitlementsOptions): 'standalone' | 'platform' {
  if (opts.backend) return opts.backend;
  return process.env.ENTITLEMENTS_BACKEND === 'platform' ? 'platform' : 'standalone';
}

/**
 * @summary Resuelve los entitlements de un tenant.
 *
 * @param tenantId - Tenant a resolver (obligatorio salvo para el dueño).
 * @param ctx - Contexto de tenant del request (partner_id, isOwner).
 * @param opts - Overrides para tests (backend, fetcher, now).
 * @returns Entitlements del tenant; nunca lanza por fallos del backend.
 */
export async function getEntitlements(
  tenantId: string,
  ctx: TenantContext,
  opts: EntitlementsOptions = {}
): Promise<TenantEntitlements> {
  const now = opts.now ?? Date.now();
  if (ctx.isOwner) {
    return ownerEntitlements(tenantId, ctx, now);
  }
  if (resolveBackend(opts) === 'platform') {
    return resolvePlatform(tenantId, ctx, opts, now);
  }
  return resolveStandalone(tenantId, ctx, now);
}

/**
 * @summary Entitlements del dueño: todo habilitado, sin tocas ni gates.
 */
function ownerEntitlements(tenantId: string, ctx: TenantContext, now: number): TenantEntitlements {
  const flags: Record<BundleFlag, number | boolean> = {
    blog_content: true,
    social_networks: NO_LIMIT,
    publishing_calendar: true,
    brand_assets: true,
    llm_calls_month: NO_LIMIT,
    posts_month: NO_LIMIT,
    users_seats: NO_LIMIT,
    tenant_active: true,
    observability: true,
    white_label: true,
  };
  return {
    tenantId,
    status: 'active',
    plan: 'owner',
    flags,
    partnerId: ctx.partnerId,
    fetchedAt: now,
  };
}

/**
 * @summary Tier gratis: piso fail-closed cuando no hay datos del tenant.
 */
function freeTierEntitlements(tenantId: string, ctx: TenantContext, now: number): TenantEntitlements {
  return {
    tenantId,
    status: 'active',
    plan: 'free',
    flags: { ...FREE_TIER_FLAGS },
    partnerId: ctx.partnerId,
    fetchedAt: now,
  };
}

/**
 * @summary Backend standalone: deriva los flags del license-server local.
 *
 * Todos los tenants comparten la licencia de la instancia. Espeja la semantica
 * de hasFeature(): licencia ausente = permitido (self-hosted sin licenciar);
 * licencia vencida/revocada = tenant suspended (bloqueo total). Los limits del
 * token (social_accounts, team_members) alimentan los flags numericos.
 */
async function resolveStandalone(
  tenantId: string,
  ctx: TenantContext,
  now: number
): Promise<TenantEntitlements> {
  const status = await getLicenseStatus();
  const licensed = status.valid || status.status === 'missing';
  const flags: Record<BundleFlag, number | boolean> = {
    blog_content: licensed,
    social_networks: licensed ? (status.limits.social_accounts ?? NO_LIMIT) : 0,
    publishing_calendar: licensed,
    brand_assets: licensed,
    // Self-hosted: las cuotas mensuales son una herramienta de la plataforma/vendedor;
    // una instalacion con licencia valida (o sin licenciar) no se limita a si misma.
    llm_calls_month: licensed ? NO_LIMIT : 0,
    posts_month: licensed ? NO_LIMIT : 0,
    users_seats: licensed ? (status.limits.team_members ?? NO_LIMIT) : 0,
    tenant_active: licensed,
    observability: licensed,
    white_label: licensed ? await licenseAllowsFeature('white_label') : false,
  };
  return {
    tenantId,
    status: licensed ? 'active' : 'suspended',
    plan: status.tier || 'standalone',
    flags,
    partnerId: ctx.partnerId,
    fetchedAt: now,
  };
}

/**
 * @summary Backend plataforma: pull de entitlements con snapshot fail-safe.
 *
 * 1. Cache en memoria fresco (TTL ~60s).
 * 2. Pull segun transporte:
 *    - ODOO_MCP_URL definido -> MCP Odoo por tools/call (fetchOdooEntitlements).
 *    - Si no -> REST a ENTITLEMENTS_PLATFORM_URL (fetchPlatformEntitlements).
 *    Respuesta valida -> persiste snapshot y devuelve. Cualquier fallo ->
 *    cadena fail-safe.
 * 3. Snapshot fresco de entitlement_snapshots.
 * 4. Tier gratis (NUNCA todo habilitado).
 */
async function resolvePlatform(
  tenantId: string,
  ctx: TenantContext,
  opts: EntitlementsOptions,
  now: number
): Promise<TenantEntitlements> {
  const ttl = cacheTtlMs();
  const cached = platformCache.get(tenantId);
  if (cached && now - cached.fetchedAt < ttl) {
    return cached;
  }

  const doFetch = opts.fetcher ?? fetch;
  const mcpUrl = (process.env.ODOO_MCP_URL || '').trim();

  if (mcpUrl) {
    // Backend MCP Odoo (slice S3): pull directo por tools/call.
    const ent = await fetchOdooEntitlements(tenantId, doFetch);
    if (ent) {
      saveSnapshot(ent);
      platformCache.set(tenantId, ent);
      return ent;
    }
    logger.warn(
      `[entitlements] Odoo MCP no disponible para tenant ${tenantId}; usando fail-safe.`
    );
  } else {
    try {
      const ent = await fetchPlatformEntitlements(tenantId, opts);
      saveSnapshot(ent);
      platformCache.set(tenantId, ent);
      return ent;
    } catch (err: any) {
      logger.warn(
        `[entitlements] Plataforma no disponible para tenant ${tenantId}; usando fail-safe:`,
        err?.message || err
      );
    }
  }

  const snapshot = readSnapshot(tenantId, now, ttl);
  if (snapshot) {
    platformCache.set(tenantId, snapshot);
    return snapshot;
  }
  return freeTierEntitlements(tenantId, ctx, now);
}

/**
 * @summary Cliente del shape MCP `entitlements.get` (workflow §5.1).
 * @throws {Error} Si el endpoint no esta configurado, la red falla, la respuesta
 *   es 403/5xx o el payload no valida el shape minimo del contrato.
 */
async function fetchPlatformEntitlements(
  tenantId: string,
  opts: EntitlementsOptions
): Promise<TenantEntitlements> {
  const baseUrl = (process.env.ENTITLEMENTS_PLATFORM_URL || '').trim();
  if (!baseUrl) {
    throw new Error('ENTITLEMENTS_PLATFORM_URL no configurado (modo platform).');
  }
  const apiKey = (process.env.ENTITLEMENTS_PLATFORM_API_KEY || '').trim();

  const doFetch = opts.fetcher ?? fetch;
  const res = await doFetch(baseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({ tenant_id: tenantId }),
    signal: AbortSignal.timeout(platformTimeoutMs()),
  });

  if (!res.ok) {
    // 403 = tenant fuera de scope: fail-closed (nunca flags vacios).
    throw new Error(`entitlements.get respondio ${res.status}.`);
  }

  const data = (await res.json().catch(() => null)) as any;
  if (!data || typeof data !== 'object') {
    throw new Error('entitlements.get devolvio un payload invalido.');
  }
  const status = data.status;
  if (status !== 'active' && status !== 'suspended') {
    throw new Error('entitlements.get devolvio un status invalido.');
  }
  if (!data.flags || typeof data.flags !== 'object' || Array.isArray(data.flags)) {
    throw new Error('entitlements.get devolvio flags invalidos.');
  }

  // Flags ausentes: default fail-closed al tier gratis por flag.
  const flags: Record<string, number | boolean> = { ...FREE_TIER_FLAGS };
  for (const [key, value] of Object.entries(data.flags as Record<string, unknown>)) {
    if (typeof value === 'number' || typeof value === 'boolean') {
      flags[key] = value;
    }
  }

  return {
    tenantId: String(data.tenant_id || tenantId),
    status,
    plan: String(data.plan || ''),
    flags,
    partnerId: (data.partner_id as string | null) ?? null,
    fetchedAt: Date.now(),
  };
}

/**
 * @summary Cliente MCP del tool de entitlements de Odoo (slice S3).
 *
 * Habla directo con el MCP de Odoo (sin shim intermedio): POST
 * {ODOO_MCP_URL}/v1/tools/call con body { name: <tool>, arguments:
 * { tenant_id } } y auth Bearer opcional (ODOO_MCP_API_KEY). Tolera tanto
 * snake_case como camelCase en la respuesta y, si viene envuelta en el
 * envelope MCP ({ result: {...} }), la desempaqueta.
 *
 * @returns Entitlements normalizados, o null en cualquier fallo (timeout,
 *   error HTTP, JSON invalido o payload fuera del contrato) para que el
 *   fail-safe de resolvePlatform actue. NUNCA lanza.
 */
async function fetchOdooEntitlements(
  tenantId: string,
  fetcher: typeof fetch,
  opts: { timeoutMs?: number } = {}
): Promise<TenantEntitlements | null> {
  const baseUrl = (process.env.ODOO_MCP_URL || '').trim();
  if (!baseUrl) return null;
  const apiKey = (process.env.ODOO_MCP_API_KEY || '').trim();
  const timeoutMs = opts.timeoutMs ?? odooMcpTimeoutMs();

  try {
    const res = await fetcher(`${baseUrl.replace(/\/+$/, '')}/v1/tools/call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ name: odooMcpTool(), arguments: { tenant_id: tenantId } }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      // 403 = tenant fuera de scope; 5xx = Odoo caido: fail-closed igual que REST.
      return null;
    }

    const data = (await res.json().catch(() => null)) as any;
    // Envelope MCP ({ result: ... }) o payload directo: aceptamos ambos.
    const payload = data?.result && typeof data.result === 'object' ? data.result : data;
    const parsed = odooEntitlementsSchema.safeParse(payload);
    if (!parsed.success) {
      return null;
    }

    // Flags ausentes o de tipo raro: default fail-closed al tier gratis por flag.
    const flags: Record<string, number | boolean> = { ...FREE_TIER_FLAGS };
    for (const [key, value] of Object.entries(parsed.data.flags)) {
      if (typeof value === 'number' || typeof value === 'boolean') {
        flags[key] = value;
      }
    }

    return {
      tenantId: String(parsed.data.tenant_id ?? parsed.data.tenantId ?? tenantId),
      status: parsed.data.status,
      plan: String(parsed.data.plan ?? ''),
      flags,
      partnerId: parsed.data.partner_id ?? parsed.data.partnerId ?? null,
      fetchedAt: Date.now(),
    };
  } catch {
    // Timeout, red caida o JSON invalido: null para que el fail-safe decida.
    return null;
  }
}

/**
 * @summary Persiste el ultimo snapshot exitoso del tenant (upsert).
 */
function saveSnapshot(ent: TenantEntitlements): void {
  db.prepare(
    `INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at)
     VALUES (?, ?, ?)
     ON CONFLICT(tenant_id) DO UPDATE SET
       payload = excluded.payload,
       fetched_at = excluded.fetched_at`
  ).run(ent.tenantId, JSON.stringify(ent), new Date(ent.fetchedAt).toISOString());
}

/**
 * @summary Lee el snapshot del tenant solo si respeta fetched_at + TTL.
 */
function readSnapshot(tenantId: string, now: number, ttlMs: number): TenantEntitlements | null {
  const row = db
    .prepare('SELECT payload, fetched_at FROM entitlement_snapshots WHERE tenant_id = ?')
    .get(tenantId) as { payload: string; fetched_at: string } | undefined;
  if (!row) return null;
  const fetchedAt = Date.parse(row.fetched_at);
  if (!Number.isFinite(fetchedAt) || now - fetchedAt >= ttlMs) return null;
  try {
    const ent = JSON.parse(row.payload) as TenantEntitlements;
    if (ent.status !== 'active' && ent.status !== 'suspended') return null;
    if (!ent.flags || typeof ent.flags !== 'object') return null;
    return ent;
  } catch {
    return null;
  }
}
