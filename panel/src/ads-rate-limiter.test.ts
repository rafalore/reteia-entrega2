/**
 * ads-rate-limiter.test.ts - Unit tests for the ads platform rate limiter
 *
 * Covers the RateLimiter class and adsRateLimiter singleton, including state
 * persistence, per-platform bucket accounting, header parsing for Meta BUC and
 * standard LinkedIn/X/TikTok/Pinterest responses, and retry behavior on HTTP 429.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';

/**
 * Ensures required encryption/session secrets are present before importing modules
 * that depend on them.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from './db';
import { RateLimiter, adsRateLimiter, fetchWithAdsRateLimit, type AdsPlatform } from './ads-rate-limiter';

/**
 * Ads rate limiter - Tests for platform-aware rate limiting and retries.
 */
describe('Ads rate limiter', () => {
  /**
   * Resets the ad_rate_limit_state table and the in-memory cache before each test.
   */
  beforeEach(() => {
    db.prepare('DELETE FROM ad_rate_limit_state').run();
    adsRateLimiter['cache'].clear();
  });

  /**
   * Verifies that updateState/getState round-trip through SQLite.
   */
  it('crea y lee estado de rate limit', () => {
    adsRateLimiter.updateState('meta_ads', 'buc', 42, new Date(Date.now() + 60_000));
    const state = adsRateLimiter.getState('meta_ads', 'buc');
    expect(state.remaining).toBe(42);
    expect(state.reset_at).not.toBeNull();
    expect(state.platform).toBe('meta_ads');
    expect(state.bucket).toBe('buc');
  });

  /**
   * Verifies that waitForSlot decrements the remaining call count by one.
   */
  it('decrementa remaining al esperar slot', async () => {
    adsRateLimiter.updateState('linkedin_ads', 'default', 10, null);
    await adsRateLimiter.waitForSlot('linkedin_ads', 1, 'default');
    const state = adsRateLimiter.getState('linkedin_ads', 'default');
    expect(state.remaining).toBe(9);
  });

  /**
   * Verifies that waitForSlot blocks until the reset window refreshes the quota.
   */
  it('espera cuando no hay slots suficientes', async () => {
    adsRateLimiter.updateState('x_ads', 'default', 0, new Date(Date.now() + 50));
    const start = Date.now();
    await adsRateLimiter.waitForSlot('x_ads', 1, 'default');
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(30);
    const state = adsRateLimiter.getState('x_ads', 'default');
    expect(state.remaining).toBeLessThan(defaultRemainingFor('x_ads', 'default'));
  });

  /**
   * Verifies parsing of standard X-RateLimit-* headers used by several platforms.
   */
  it('parsea headers estandar de LinkedIn/X/TikTok/Pinterest', () => {
    const headers = new Headers({
      'X-RateLimit-Remaining': '23',
      'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 60),
    });
    const response = new Response('{}', { headers, status: 200 });
    adsRateLimiter.parseHeaders('linkedin_ads', response);
    const state = adsRateLimiter.getState('linkedin_ads', 'default');
    expect(state.remaining).toBe(23);
    expect(state.reset_at).not.toBeNull();
  });

  /**
   * Verifies parsing of Meta's x-business-use-case-usage BUC header.
   */
  it('parsea headers de Meta BUC', () => {
    const headers = new Headers({
      'x-business-use-case-usage': JSON.stringify({
        act_123: {
          type: 'ads_management',
          call_count: 5,
          total_cputime: 1,
          total_time: 2,
          estimated_time_to_regain_access: 2,
        },
      }),
    });
    const response = new Response('{}', { headers, status: 200 });
    adsRateLimiter.parseHeaders('meta_ads', response);
    const state = adsRateLimiter.getState('meta_ads', 'buc');
    expect(state.remaining).toBe(0);
    expect(state.reset_at).not.toBeNull();
  });

  /**
   * Verifies that executeWithRateLimit parses rate-limit headers from a Response.
   */
  it('executeWithRateLimit parsea headers de Response', async () => {
    const headers = new Headers({ 'X-RateLimit-Remaining': '15' });
    const result = await adsRateLimiter.executeWithRateLimit(
      'pinterest_ads',
      1,
      () => Promise.resolve(new Response('ok', { headers, status: 200 }))
    );
    expect(result).toBeInstanceOf(Response);
    const state = adsRateLimiter.getState('pinterest_ads', 'default');
    expect(state.remaining).toBe(15);
  });

  /**
   * Verifies that fetchWithAdsRateLimit retries once after receiving HTTP 429.
   */
  it('fetchWithAdsRateLimit reintenta ante 429', async () => {
    let calls = 0;
    const mockFetch = async () => {
      calls++;
      if (calls === 1) {
        return new Response('rate limited', { status: 429, headers: { 'Retry-After': '0' } });
      }
      return new Response('ok', { status: 200, headers: { 'X-RateLimit-Remaining': '10' } });
    };
    const res = await fetchWithAdsRateLimit('tiktok_ads', 'https://example.com/test', undefined, 1, mockFetch as any);
    expect(res.status).toBe(200);
    expect(calls).toBe(2);
    const state = adsRateLimiter.getState('tiktok_ads', 'default');
    expect(state.remaining).toBe(10);
  }, 6000);

  /**
   * Verifies that executeWithRateLimit rejects after exhausting max retries.
   */
  it('lanza error despues de max retries en 429', async () => {
    let calls = 0;
    await expect(
      adsRateLimiter.executeWithRateLimit(
        'meta_ads',
        1,
        () => {
          calls++;
          return Promise.resolve(new Response('rate limited', { status: 429 }));
        },
        { maxRetries: 1 }
      )
    ).rejects.toBeDefined();
    expect(calls).toBe(2);
  });
});

/**
 * Returns the default remaining-call limit for a platform/bucket pair.
 *
 * @param platform - The ads platform identifier.
 * @param bucket - The rate-limit bucket (default, buc, or insights).
 * @returns The configured default remaining count, falling back to 1000.
 */
function defaultRemainingFor(platform: AdsPlatform, bucket: 'default' | 'buc' | 'insights'): number {
  const limits: Record<AdsPlatform, Record<string, number>> = {
    meta_ads: { default: 1000, buc: 5000, insights: 5 },
    linkedin_ads: { default: 500, buc: 500, insights: 500 },
    x_ads: { default: 300, buc: 300, insights: 300 },
    tiktok_ads: { default: 1000, buc: 1000, insights: 1000 },
    pinterest_ads: { default: 400, buc: 400, insights: 400 },
  };
  return limits[platform]?.[bucket] ?? 1000;
}
