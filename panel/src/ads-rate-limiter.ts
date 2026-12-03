import { db } from './db';
import { logger } from './logger';

export const ADS_PLATFORMS = [
  'meta_ads',
  'linkedin_ads',
  'x_ads',
  'tiktok_ads',
  'pinterest_ads',
] as const;

export type AdsPlatform = (typeof ADS_PLATFORMS)[number];

export type RateLimitBucket = 'default' | 'buc' | 'insights';

export interface RateLimitState {
  platform: string;
  bucket: string;
  remaining: number;
  reset_at: string | null;
  updated_at: string;
}

interface ParsedHeaders {
  bucket: RateLimitBucket;
  remaining: number;
  resetAt: Date | null;
}

function ensureTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ad_rate_limit_state (
      platform TEXT NOT NULL,
      bucket TEXT NOT NULL,
      remaining INTEGER NOT NULL DEFAULT 0,
      reset_at TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (platform, bucket)
    );
    CREATE INDEX IF NOT EXISTS idx_ad_rate_limit_state_reset ON ad_rate_limit_state(reset_at);
    CREATE INDEX IF NOT EXISTS idx_ad_rate_limit_state_updated ON ad_rate_limit_state(updated_at);
  `);
}
ensureTable();

function defaultRemaining(platform: AdsPlatform, bucket: RateLimitBucket): number {
  if (platform === 'meta_ads') {
    return bucket === 'insights' ? 5 : 5000;
  }
  if (platform === 'linkedin_ads') return 500;
  if (platform === 'x_ads') return 300;
  if (platform === 'tiktok_ads') return 1000;
  if (platform === 'pinterest_ads') return 400;
  return 1000;
}

export class RateLimiter {
  private cache = new Map<string, RateLimitState>();

  private key(platform: string, bucket: string): string {
    return `${platform}:${bucket}`;
  }

  private rowToState(row: Record<string, unknown>): RateLimitState {
    return {
      platform: String(row.platform),
      bucket: String(row.bucket),
      remaining: Number(row.remaining) || 0,
      reset_at: row.reset_at ? String(row.reset_at) : null,
      updated_at: String(row.updated_at),
    };
  }

  private fetchFromDb(platform: string, bucket: string): RateLimitState | undefined {
    const row = db
      .prepare('SELECT * FROM ad_rate_limit_state WHERE platform = ? AND bucket = ?')
      .get(platform, bucket) as Record<string, unknown> | undefined;
    return row ? this.rowToState(row) : undefined;
  }

  private saveToDb(platform: string, bucket: string, remaining: number, resetAt: Date | null) {
    db.prepare(
      `
      INSERT INTO ad_rate_limit_state (platform, bucket, remaining, reset_at, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(platform, bucket) DO UPDATE SET
        remaining = excluded.remaining,
        reset_at = excluded.reset_at,
        updated_at = excluded.updated_at
    `
    ).run(platform, bucket, Math.max(0, Math.floor(remaining)), resetAt ? resetAt.toISOString() : null);
  }

  /**
   * Returns the current rate-limit state for a platform/bucket, loading from the
   * in-memory cache or the database and falling back to a platform default.
   * @param platform - Ads platform identifier.
   * @param bucket - Rate-limit bucket (default, buc or insights).
   * @returns Current remaining calls, reset timestamp and last update time.
   */
  getState(platform: AdsPlatform, bucket: RateLimitBucket = 'default'): RateLimitState {
    const k = this.key(platform, bucket);
    let state = this.cache.get(k);
    if (!state) {
      state = this.fetchFromDb(platform, bucket) ?? {
        platform,
        bucket,
        remaining: defaultRemaining(platform, bucket),
        reset_at: null,
        updated_at: new Date().toISOString(),
      };
      this.cache.set(k, state);
    }
    return state;
  }

  /**
   * Updates the rate-limit state for a platform/bucket and persists it to SQLite.
   * @param platform - Ads platform identifier.
   * @param bucket - Rate-limit bucket.
   * @param remaining - Remaining calls available.
   * @param resetAt - Optional timestamp when the bucket will reset.
   */
  updateState(platform: AdsPlatform, bucket: RateLimitBucket, remaining: number, resetAt: Date | null) {
    const state = this.getState(platform, bucket);
    state.remaining = Math.max(0, Math.floor(remaining));
    state.reset_at = resetAt ? resetAt.toISOString() : null;
    state.updated_at = new Date().toISOString();
    this.saveToDb(platform, bucket, state.remaining, resetAt);
  }

  private parseMetaBuc(headers: Headers): ParsedHeaders | undefined {
    const raw = headers.get('x-business-use-case-usage') ?? headers.get('X-Business-Use-Case-Usage');
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const accountKeys = Object.keys(parsed);
      if (!accountKeys.length) return undefined;
      const data = parsed[accountKeys[0]];
      if (!data || typeof data !== 'object') return undefined;
      const d = data as Record<string, unknown>;
      const waitMinutes = Number(d.estimated_time_to_regain_access) || 0;
      const callCount = Number(d.call_count) || 0;
      const resetAt = waitMinutes > 0 ? new Date(Date.now() + waitMinutes * 60 * 1000) : null;
      const remaining = waitMinutes > 0 ? 0 : Math.max(0, defaultRemaining('meta_ads', 'buc') - callCount);
      return { bucket: 'buc', remaining, resetAt };
    } catch {
      return undefined;
    }
  }

  private parseMetaInsightsThrottle(headers: Headers): ParsedHeaders | undefined {
    const raw = headers.get('x-fb-ads-insights-throttle') ?? headers.get('X-FB-Ads-Insights-Throttle');
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const waitMinutes = Number(parsed.estimated_time_to_regain_access) || 0;
      const callCount = Number(parsed.call_count) || 0;
      const resetAt = waitMinutes > 0 ? new Date(Date.now() + waitMinutes * 60 * 1000) : null;
      const remaining = waitMinutes > 0 ? 0 : Math.max(0, defaultRemaining('meta_ads', 'insights') - callCount);
      return { bucket: 'insights', remaining, resetAt };
    } catch {
      return undefined;
    }
  }

  private parseStandardHeaders(headers: Headers): { remaining?: number; reset?: number } {
    const remaining =
      headers.get('x-ratelimit-remaining') ??
      headers.get('X-RateLimit-Remaining') ??
      headers.get('x-rate-limit-remaining') ??
      headers.get('X-Rate-Limit-Remaining');
    const reset =
      headers.get('x-ratelimit-reset') ??
      headers.get('X-RateLimit-Reset') ??
      headers.get('x-rate-limit-reset') ??
      headers.get('X-Rate-Limit-Reset');
    return {
      remaining: remaining !== null ? Number(remaining) : undefined,
      reset: reset !== null ? Number(reset) : undefined,
    };
  }

  private resetDateFromSeconds(value: number): Date | null {
    if (!value || !Number.isFinite(value)) return null;
    if (value > 1_000_000_000_000) {
      return new Date(value);
    }
    if (value > 1_000_000_000) {
      return new Date(value * 1000);
    }
    return new Date(Date.now() + value * 1000);
  }

  /**
   * Parses rate-limit headers from an HTTP response and updates internal state.
   * Handles Meta-specific BUC and insights throttling plus standard headers.
   * @param platform - Ads platform the response belongs to.
   * @param response - HTTP response whose headers should be inspected.
   */
  parseHeaders(platform: AdsPlatform, response: Response): void {
    const headers = response.headers;
    if (platform === 'meta_ads') {
      const buc = this.parseMetaBuc(headers);
      if (buc) this.updateState(platform, buc.bucket, buc.remaining, buc.resetAt);
      const insights = this.parseMetaInsightsThrottle(headers);
      if (insights) this.updateState(platform, insights.bucket, insights.remaining, insights.resetAt);
    }
    const std = this.parseStandardHeaders(headers);
    if (std.remaining !== undefined && !Number.isNaN(std.remaining)) {
      this.updateState(platform, 'default', std.remaining, this.resetDateFromSeconds(std.reset ?? 0));
    }
  }

  /**
   * Espera hasta tener disponibilidad en el bucket indicado.
   * Si no hay slots suficientes, espera hasta reset_at (o aplica backoff exponencial con jitter).
   */
  async waitForSlot(platform: AdsPlatform, cost = 1, bucket: RateLimitBucket = 'default'): Promise<void> {
    const state = this.getState(platform, bucket);
    const now = new Date();

    if (state.reset_at && new Date(state.reset_at) <= now) {
      state.remaining = defaultRemaining(platform, bucket);
      state.reset_at = null;
      this.saveToDb(platform, bucket, state.remaining, null);
    }

    if (state.remaining < cost) {
      const baseWait = state.reset_at ? Math.max(0, new Date(state.reset_at).getTime() - now.getTime()) : 1000;
      const jitter = Math.floor(Math.random() * 1000);
      const delay = Math.min(baseWait + jitter, 60_000);
      logger.warn(
        `[RateLimiter] ${platform}:${bucket} sin slots (remaining=${state.remaining}, cost=${cost}). Esperando ${Math.round(delay)}ms`
      );
      await new Promise((r) => setTimeout(r, delay));
      state.remaining = defaultRemaining(platform, bucket);
      state.reset_at = null;
      this.saveToDb(platform, bucket, state.remaining, null);
    }

    state.remaining -= cost;
    this.saveToDb(platform, bucket, state.remaining, state.reset_at ? new Date(state.reset_at) : null);
  }

  /**
   * Ejecuta fn respetando el rate limit de la plataforma.
   * Si fn devuelve una Response, parsea los headers de rate limit.
   * Reintenta hasta maxRetries veces ante 429 Too Many Requests.
   */
  async executeWithRateLimit<T>(
    platform: AdsPlatform,
    cost: number,
    fn: () => Promise<T>,
    options?: { maxRetries?: number; bucket?: RateLimitBucket }
  ): Promise<T> {
    const maxRetries = options?.maxRetries ?? 3;
    const bucket = options?.bucket ?? 'default';
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        await this.waitForSlot(platform, cost, bucket);
        const result = await fn();
        if (result instanceof Response) {
          this.parseHeaders(platform, result);
          if (result.status === 429) {
            lastError = new Error(`429 Too Many Requests`);
            (lastError as any).status = 429;
            (lastError as any).response = result;
            const baseDelay = Math.min(1000 * Math.pow(2, attempt), 30_000);
            const jitter = Math.floor(Math.random() * 1000);
            const delay = baseDelay + jitter;
            const resetAt = new Date(Date.now() + delay);
            logger.warn(
              `[RateLimiter] 429 en ${platform}:${bucket}, intento ${attempt + 1}/${maxRetries}. Slots bloqueados hasta ${resetAt.toISOString()}`
            );
            this.updateState(platform, bucket, 0, resetAt);
            continue;
          }
        }
        return result;
      } catch (err: any) {
        lastError = err;
        const status = err?.status ?? err?.response?.status ?? err?.statusCode;
        if (status === 429) {
          const baseDelay = Math.min(1000 * Math.pow(2, attempt), 30_000);
          const jitter = Math.floor(Math.random() * 1000);
          const delay = baseDelay + jitter;
          const resetAt = new Date(Date.now() + delay);
          logger.warn(
            `[RateLimiter] 429 en ${platform}:${bucket}, intento ${attempt + 1}/${maxRetries}. Slots bloqueados hasta ${resetAt.toISOString()}`
          );
          this.updateState(platform, bucket, 0, resetAt);
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }
}

export const adsRateLimiter = new RateLimiter();

/**
 * Wrapper around fetch that waits for a rate-limit slot and records headers
 * from the response for the given platform.
 * @param platform - Ads platform identifier.
 * @param input - URL or Request to fetch.
 * @param init - Optional fetch init options.
 * @param cost - Number of rate-limit slots the request consumes (default 1).
 * @returns The HTTP Response object.
 */
export async function fetchWithAdsRateLimit(
  platform: AdsPlatform,
  input: string | URL | Request,
  init?: RequestInit,
  cost = 1,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  return adsRateLimiter.executeWithRateLimit(platform, cost, () => fetchImpl(input, init));
}
