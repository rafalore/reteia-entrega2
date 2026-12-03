/*
 * panel/src/license.ts
 *
 * Reteia local feature/limit resolution.
 *
 * The external license-server system was removed: plans and tenants are now
 * managed from the Odoo company registry, which pushes `tenant.enable` /
 * `tenant.set_plan` / `tenant.suspend` through MCP into the local tenant
 * registry (src/tenant.ts + src/entitlements.ts).
 *
 * This module now resolves against a perpetual local state:
 *   - Every feature is allowed (all premium features included).
 *   - Every numeric limit is unlimited (limit null -> always allowed).
 *   - Local per-module on/off overrides (setFeatureOverrideProvider, wired by
 *     db.ts) still apply: an override can turn a module OFF, never ON.
 *
 * Responsibilities:
 *   - Generate and persist a unique instance identifier.
 *   - Report the perpetual license status (no network, no cache TTL).
 *   - Check feature flags and numeric limits (always allowed unless a local
 *     override disables the feature).
 *   - Count current usage for social accounts, users, posts, image generations,
 *     video renders and storage, for usage dashboards.
 *
 * Related files:
 *   - panel/src/db.ts            Brand settings persistence and DB helpers.
 *   - panel/src/logger.ts        Structured logging.
 *   - panel/src/entitlements.ts  Tenant/entitlement model (Odoo MCP push).
 */

import { randomUUID } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { db } from './db';
import { logger } from './logger';

const ENV_PATH = resolve(import.meta.dir, '../.env');

/**
 * @summary Effective path of the .env file where setEnvVar/getInstanceId persist.
 * Tests override it via test-setup.ts (RETEIA_ENV_PATH) to isolate writes
 * (INSTANCE_ID) from the panel's real .env.
 */
function envFilePath(): string {
  return process.env.RETEIA_ENV_PATH ?? ENV_PATH;
}

/**
 * @summary Current license status. The license system is gone, so the status
 * is perpetual: always valid, owner tier, every premium feature enabled and
 * no numeric limits.
 */
export interface LicenseStatus {
  valid: boolean;
  status: 'active' | 'trial' | 'expired' | 'revoked' | 'missing';
  tier: string;
  features: string[];
  limits: Record<string, number>;
  instanceId: string;
  expiresAt: number | null;
  reason?: string;
}

/**
 * Features that used to require an explicit entry in the license token. The
 * perpetual status enables all of them; the set is kept to report the
 * effective feature list and to document which modules were premium.
 */
const PREMIUM_FEATURES = new Set([
  'ads',
  'video_generation',
  'ai_image_editor',
  'employee_advocacy',
  'influencer_crm',
  'sgchat_integration',
  'paid_reports',
  'white_label',
  'api_access',
]);

/**
 * @summary Perpetual license status shared by every resolver in this module.
 * Built once; contains no network-derived or time-sensitive data.
 */
const PERPETUAL_STATUS: LicenseStatus = {
  valid: true,
  status: 'active',
  tier: 'owner',
  features: Array.from(PREMIUM_FEATURES),
  limits: {},
  instanceId: '',
  expiresAt: null,
};

/**
 * @summary Reads the instance identifier from env or generates one and persists it.
 * @returns The instance id.
 * @example
 *   const id = getInstanceId();
 */
export function getInstanceId(): string {
  let id = process.env.INSTANCE_ID;
  if (!id) {
    id = randomUUID();
    setEnvVar('INSTANCE_ID', id);
  }
  return id;
}

/**
 * @summary Persist an environment variable to the panel .env file.
 * @param key - Variable name.
 * @param value - Variable value.
 */
function setEnvVar(key: string, value: string) {
  process.env[key] = value;
  try {
    let content = '';
    const envPath = envFilePath();
    if (existsSync(envPath)) {
      content = readFileSync(envPath, 'utf-8');
    }
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`^${escapedKey}=.*$`, 'm');
    const line = `${key}=${value}`;
    if (regex.test(content)) {
      content = content.replace(regex, line);
    } else {
      content += `${line}\n`;
    }
    writeFileSync(envPath, content);
  } catch (err: any) {
    logger.warn(`[license] No se pudo escribir ${key} en .env:`, err.message);
  }
}

/**
 * @summary Returns the perpetual license status. Kept async (and accepting an
 * ignored TTL) for backwards compatibility with existing callers.
 * @param _ttlMs - Ignored; kept for signature compatibility.
 * @returns LicenseStatus, always valid/active/owner with no limits.
 * @example
 *   const status = await getLicenseStatus();
 */
export async function getLicenseStatus(_ttlMs?: number): Promise<LicenseStatus> {
  return PERPETUAL_STATUS;
}

/**
 * @summary Kept as a no-op for API compatibility (there is no cache anymore).
 */
export function invalidateLicenseCache() {
  // No-op: the license status is perpetual and never cached.
}

/**
 * @summary Alias for invalidateLicenseCache.
 */
export function resetLicenseCache() {
  // No-op: the license status is perpetual and never cached.
}

/**
 * Optional local override provider, registered by db.ts. Returns the local
 * on/off state for a feature (true/false) or undefined when no override was
 * persisted (default behavior: every feature ON).
 * Kept as a pluggable function to avoid a db.ts <-> license.ts import cycle.
 */
type FeatureOverrideProvider = (feature: string) => boolean | undefined;
// Stored on globalThis instead of a module-level binding: db.ts calls
// setFeatureOverrideProvider at its own top level, and because of the
// license.ts <-> db.ts import cycle any module-level binding in this file
// would still be in the temporal dead zone at that point. A hoisted function
// declaration accessing globalThis is always safe, whatever the eval order.
function getFeatureOverrideStore(): { provider?: FeatureOverrideProvider } {
  const g = globalThis as Record<string, unknown>;
  g.__reteiaFeatureOverride ??= {};
  return g.__reteiaFeatureOverride as {
    provider?: FeatureOverrideProvider;
  };
}

/**
 * @summary Register (or clear) the local feature override provider.
 * @param provider - Function returning the override for a feature, or undefined.
 */
export function setFeatureOverrideProvider(provider: FeatureOverrideProvider | undefined): void {
  getFeatureOverrideStore().provider = provider;
}

/**
 * @summary Pure license-level check: does the current plan allow the feature?
 * With the license system removed, every feature is always allowed; local
 * overrides are applied by hasFeature, not here.
 * @param _featureName - Feature identifier.
 * @returns Always true.
 */
export async function licenseAllowsFeature(_featureName: string): Promise<boolean> {
  return true;
}

/**
 * @summary Checks whether a feature flag is enabled.
 * @param featureName - Feature identifier.
 * @returns True unless a local override turned the feature OFF.
 * @example
 *   const enabled = await hasFeature('ads');
 */
export async function hasFeature(featureName: string): Promise<boolean> {
  // A local override can only narrow access: turning a module OFF locally is
  // always allowed; turning ON is a no-op because everything is allowed.
  const override = getFeatureOverrideStore().provider?.(featureName);
  return override !== false;
}

/**
 * @summary Synchronous license-level check for use inside HTML rendering.
 * @param _featureName - Feature identifier.
 * @returns Always true.
 */
export function licenseAllowsFeatureSync(_featureName: string): boolean {
  return true;
}

/**
 * @summary Synchronous version of hasFeature for use inside HTML rendering.
 * @param featureName - Feature identifier.
 * @returns True unless a local override turned the feature OFF.
 */
export function hasFeatureSync(featureName: string): boolean {
  const override = getFeatureOverrideStore().provider?.(featureName);
  return override !== false;
}

/**
 * @summary Checks a numeric limit. Limits no longer exist, so this always allows.
 * @param _name - Limit key.
 * @param _currentValue - Current usage value.
 * @returns Always true.
 * @example
 *   const ok = await checkLimit('social_accounts', 5);
 */
export async function checkLimit(_name: string, _currentValue: number): Promise<boolean> {
  return true;
}

// --------------------------------------------------------------------------
// Plan usage counters (limits are gone; these feed usage dashboards only)
// --------------------------------------------------------------------------

const SOCIAL_ACCOUNT_TABLES = [
  'linkedin_accounts',
  'twitter_accounts',
  'facebook_accounts',
  'instagram_accounts',
  'bluesky_accounts',
  'tiktok_accounts',
  'pinterest_accounts',
  'google_business_accounts',
  'youtube_accounts',
  'threads_accounts',
  'mastodon_accounts',
  'reddit_accounts',
  'whatsapp_accounts',
  'telegram_accounts',
];

/**
 * @summary Return the ISO timestamp for the first day of the current month.
 * @returns ISO 8601 string.
 */
function startOfMonthIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01T00:00:00.000Z`;
}

/**
 * @summary Counts all connected social accounts across every supported network.
 * @returns Total social account count.
 * @example
 *   const total = countSocialAccounts();
 */
export function countSocialAccounts(): number {
  let total = 0;
  for (const table of SOCIAL_ACCOUNT_TABLES) {
    try {
      const row = db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number } | undefined;
      total += row?.c ?? 0;
    } catch {
      // Table may not exist in all schemas; ignore.
    }
  }
  return total;
}

/**
 * @summary Async wrapper for countSocialAccounts.
 * @returns Total social account count.
 */
export async function countSocialAccountsAsync(): Promise<number> {
  return countSocialAccounts();
}

/**
 * @summary Counts active panel users.
 * @returns User count.
 */
export function countUsers(): number {
  const row = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number } | undefined;
  return row?.c ?? 0;
}

/**
 * @summary Async wrapper for countUsers.
 * @returns User count.
 */
export async function countUsersAsync(): Promise<number> {
  return countUsers();
}

/**
 * @summary Counts publications scheduled, published or created in the current month.
 * @returns Post count.
 */
export function countPostsThisMonth(): number {
  const start = startOfMonthIso();
  const row = db.prepare(`
    SELECT COUNT(*) as c FROM publications
    WHERE created_at >= ? OR scheduled_at >= ? OR published_at >= ?
  `).get(start, start, start) as { c: number } | undefined;
  return row?.c ?? 0;
}

/**
 * @summary Async wrapper for countPostsThisMonth.
 * @returns Post count.
 */
export async function countPostsThisMonthAsync(): Promise<number> {
  return countPostsThisMonth();
}

/**
 * @summary Counts image generations recorded in the current month.
 * @returns Image generation count.
 */
export function countImageGenerationsThisMonth(): number {
  try {
    const start = startOfMonthIso();
    const row = db.prepare('SELECT COUNT(*) as c FROM image_generations WHERE created_at >= ?').get(start) as { c: number } | undefined;
    return row?.c ?? 0;
  } catch {
    return 0;
  }
}

/**
 * @summary Async wrapper for countImageGenerationsThisMonth.
 * @returns Image generation count.
 */
export async function countImageGenerationsThisMonthAsync(): Promise<number> {
  return countImageGenerationsThisMonth();
}

/**
 * @summary Counts video renders recorded in the current month.
 * @returns Video render count.
 */
export function countVideoRendersThisMonth(): number {
  const start = startOfMonthIso();
  const row = db.prepare('SELECT COUNT(*) as c FROM video_jobs WHERE created_at >= ?').get(start) as { c: number } | undefined;
  return row?.c ?? 0;
}

/**
 * @summary Async wrapper for countVideoRendersThisMonth.
 * @returns Video render count.
 */
export async function countVideoRendersThisMonthAsync(): Promise<number> {
  return countVideoRendersThisMonth();
}

/**
 * @summary Returns approximate storage usage in megabytes.
 * @returns Storage used in MB.
 */
export function countStorageMb(): number {
  try {
    const row = db.prepare('SELECT COALESCE(SUM(size_bytes), 0) as total FROM media_assets').get() as { total: number } | undefined;
    if (row && row.total > 0) {
      return Math.round(row.total / 1024 / 1024);
    }
  } catch {
    // fallthrough to heuristic
  }

  try {
    const assets = db.prepare('SELECT COUNT(*) as c FROM media_assets').get() as { c: number };
    const variants = db.prepare('SELECT COUNT(*) as c FROM image_variants').get() as { c: number };
    const videos = db.prepare('SELECT COUNT(*) as c FROM video_jobs').get() as { c: number };
    return Math.round(assets.c * 5 + variants.c * 5 + videos.c * 50);
  } catch {
    return 0;
  }
}

/**
 * @summary Async wrapper for countStorageMb.
 * @returns Storage used in MB.
 */
export async function countStorageMbAsync(): Promise<number> {
  return countStorageMb();
}

/**
 * @summary Reads the licensed limits synchronously. Limits no longer exist, so
 * this always returns an empty map (every limit is unlimited).
 * @returns Empty limit map.
 */
export function getLicenseLimitsSync(): Record<string, number> {
  return {};
}

/**
 * @summary Synchronous version of enforceLimit for use inside synchronous creation
 * helpers. Without limits, usage is always allowed.
 * @param _name - Limit key.
 * @param current - Current usage value.
 * @returns Always { allowed: true, current }.
 */
export function enforceLimitSync(
  _name: string,
  current: number,
): { allowed: boolean; limit?: number; current: number; message?: string } {
  return { allowed: true, current };
}

/**
 * @summary Enforces a numeric plan limit asynchronously. Without limits, usage
 * is always allowed.
 * @param _name - Limit key.
 * @param current - Current usage value.
 * @returns Always { allowed: true, current }.
 * @example
 *   const result = await enforceLimit('social_accounts', countSocialAccounts());
 */
export async function enforceLimit(
  _name: string,
  current: number,
): Promise<{ allowed: boolean; limit?: number; current: number; message?: string }> {
  return { allowed: true, current };
}

/**
 * @summary Returns current usage for every tracked resource. Limits are always
 * null (unlimited) and usage is always allowed.
 * @returns Map of resource keys to current/limit/allowed tuples.
 * @example
 *   const usage = await getPlanUsage();
 */
export async function getPlanUsage(): Promise<
  Record<string, { current: number; limit: number | null; allowed: boolean }>
> {
  const keys = [
    'social_accounts',
    'team_members',
    'posts_per_month',
    'image_generations_per_month',
    'video_renders_per_month',
    'storage_mb',
  ];
  const counts = await Promise.all([
    countSocialAccountsAsync(),
    countUsersAsync(),
    countPostsThisMonthAsync(),
    countImageGenerationsThisMonthAsync(),
    countVideoRendersThisMonthAsync(),
    countStorageMbAsync(),
  ]);

  const result: Record<string, { current: number; limit: number | null; allowed: boolean }> = {};
  for (let i = 0; i < keys.length; i++) {
    result[keys[i]] = {
      current: counts[i],
      limit: null,
      allowed: true,
    };
  }
  return result;
}
