/**
 * llm-carrusel.test.ts - Unit tests for the provider carousel with cooldowns
 * (CW-195, recovery pattern).
 *
 * These tests validate that providers in cooldown are skipped, that they
 * become available again after the cooldown expires (automatic recovery),
 * that an all-cooling cascade falls back to the provider with the least
 * remaining wait, that HTTP 429 / quota errors trigger the cooldown, and that
 * generic errors (HTTP 500) do NOT trigger it (normal retry only). The suite
 * injects a deterministic executor via __setProviderExecutorForTest() and
 * drives the cooldown store via the test-only hooks, so no network requests
 * are made and no real time needs to pass (except a tiny expiry sleep).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import type { LlmRouterRequest, LlmRouterConfig, LlmRouterProvider } from './llm';

/** Injected router function under test. */
let routeAndGenerate: typeof import('./llm').routeAndGenerate;
/** Test-only hook that replaces the real provider executor with a stub. */
let __setProviderExecutorForTest: typeof import('./llm').__setProviderExecutorForTest;
/** Test-only hook that sets a provider cooldown_until timestamp. */
let __setProviderCooldownForTest: typeof import('./llm').__setProviderCooldownForTest;
/** Test-only hook that clears the cooldown store. */
let __clearProviderCooldownsForTest: typeof import('./llm').__clearProviderCooldownsForTest;
/** Remaining cooldown ms for a provider (UI badge + assertions). */
let getProviderCooldownRemainingMs: typeof import('./llm').getProviderCooldownRemainingMs;
/** Rate-limit / quota error detector. */
let isRateLimitError: typeof import('./llm').isRateLimitError;
/** Default cooldown constant (5 min). */
let DEFAULT_PROVIDER_COOLDOWN_MS: number;

/**
 * makeProvider - Build a LlmRouterProvider with sensible test defaults.
 *
 * @param overrides - Properties to override; name is required.
 * @returns A fully populated provider object.
 */
function makeProvider(overrides: Partial<LlmRouterProvider> & { name: string }): LlmRouterProvider {
  const base: LlmRouterProvider = {
    name: overrides.name,
    endpoint: 'https://example.com/v1',
    api_key_ref: 'test-key',
    model: 'test-model',
    priority: 0,
    timeout_ms: 5000,
    retries: 1,
    is_local: false,
  };
  return { ...base, ...overrides };
}

/**
 * makeConfig - Build a LlmRouterConfig around a provider list.
 *
 * @param providers - Providers to include in the cascade.
 * @returns A router config with fast exponential retry and a 30s global timeout.
 */
function makeConfig(providers: LlmRouterProvider[]): LlmRouterConfig {
  return {
    providers,
    retry_policy: { strategy: 'exponential', base_ms: 50, max_ms: 300, max_attempts: 3 },
    global_timeout_ms: 30_000,
  };
}

/** Pause execution for `ms` milliseconds (real time, tiny values only). */
function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Provider carousel with cooldowns (CW-195)
 *
 * Verifies cooldown skipping, automatic expiry, least-wait fallback when all
 * providers are cooling, 429/quota cooldown triggering and 500 non-triggering.
 */
describe('Provider carousel with cooldowns', () => {
  /**
   * beforeAll - Import the LLM module with a cache-busting query.
   *
   * Captures routeAndGenerate(), the executor setter and the cooldown
   * test hooks so the suite can drive the carousel deterministically.
   */
  beforeAll(async () => {
    const mod = await import(`./llm?llm-carrusel-test=${Date.now()}`);
    routeAndGenerate = mod.routeAndGenerate;
    __setProviderExecutorForTest = mod.__setProviderExecutorForTest;
    __setProviderCooldownForTest = mod.__setProviderCooldownForTest;
    __clearProviderCooldownsForTest = mod.__clearProviderCooldownsForTest;
    getProviderCooldownRemainingMs = mod.getProviderCooldownRemainingMs;
    isRateLimitError = mod.isRateLimitError;
    DEFAULT_PROVIDER_COOLDOWN_MS = mod.DEFAULT_PROVIDER_COOLDOWN_MS;
  });

  /**
   * beforeEach - Reset the injected executor and cooldown store before every test.
   */
  beforeEach(() => {
    __setProviderExecutorForTest(undefined);
    __clearProviderCooldownsForTest();
  });

  /**
   * afterEach - Clear executor and cooldowns even if a test throws.
   */
  afterEach(() => {
    __setProviderExecutorForTest(undefined);
    __clearProviderCooldownsForTest();
  });

  it('skips a provider that is in cooldown and uses the next one', async () => {
    const seen: string[] = [];
    __setProviderCooldownForTest('p1', Date.now() + 60_000);
    __setProviderExecutorForTest(async (provider) => {
      seen.push(provider.name);
      return { success: true, text: 'ok', model: 'm' };
    });

    const result = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([
        makeProvider({ name: 'p1', priority: 0 }),
        makeProvider({ name: 'p2', priority: 1 }),
      ])
    );

    expect(result.text).toBe('ok');
    expect(result.provider).toBe('p2');
    // p1 fue saltado por cooldown: cuenta como fallback, nunca se intento.
    expect(result.fallback_count).toBe(1);
    expect(seen).toEqual(['p2']);
  });

  it('provider becomes available again after the cooldown expires', async () => {
    const seen: string[] = [];
    __setProviderExecutorForTest(async (provider) => {
      seen.push(provider.name);
      return { success: true, text: 'ok', model: 'm' };
    });

    // Cooldown casi expirado: 30ms de espera real y vuelve solo (auto-recuperacion).
    __setProviderCooldownForTest('p1', Date.now() + 30);
    await sleep(60);

    const result = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([
        makeProvider({ name: 'p1', priority: 0 }),
        makeProvider({ name: 'p2', priority: 1 }),
      ])
    );

    expect(result.provider).toBe('p1');
    expect(result.fallback_count).toBe(0);
    expect(seen).toEqual(['p1']);
  });

  it('when ALL providers are cooling, falls back to the one with the least remaining wait', async () => {
    const now = Date.now();
    __setProviderCooldownForTest('p1', now + 60_000);
    __setProviderCooldownForTest('p2', now + 2_000);
    __setProviderCooldownForTest('p3', now + 30_000);
    const seen: string[] = [];
    __setProviderExecutorForTest(async (provider) => {
      seen.push(provider.name);
      return { success: true, text: 'ok', model: 'm' };
    });

    const result = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([
        makeProvider({ name: 'p1', priority: 0 }),
        makeProvider({ name: 'p2', priority: 1 }),
        makeProvider({ name: 'p3', priority: 2 }),
      ])
    );

    // p2 tiene la menor espera restante (2s) pese a no ser el de mayor prioridad.
    expect(result.provider).toBe('p2');
    expect(seen).toEqual(['p2']);
  });

  it('HTTP 429 rate-limit error triggers the cooldown for that provider', async () => {
    const seen: string[] = [];
    __setProviderExecutorForTest(async (provider) => {
      seen.push(provider.name);
      if (provider.name === 'p1') {
        return { success: false, text: '', model: provider.model, error: 'HTTP 429: {"error":"rate limit exceeded"}' };
      }
      return { success: true, text: 'fallback-ok', model: 'm' };
    });

    const first = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([
        makeProvider({ name: 'p1', priority: 0 }),
        makeProvider({ name: 'p2', priority: 1 }),
      ])
    );
    expect(first.provider).toBe('p2');

    // El 429 dejo a p1 "en recuperacion" (default 5 min)...
    const remaining = getProviderCooldownRemainingMs('p1');
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(DEFAULT_PROVIDER_COOLDOWN_MS);

    // ...y la proxima request lo salta sin volver a llamarlo.
    const second = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([
        makeProvider({ name: 'p1', priority: 0 }),
        makeProvider({ name: 'p2', priority: 1 }),
      ])
    );
    expect(second.provider).toBe('p2');
    expect(second.fallback_count).toBe(1);
    expect(seen.filter(n => n === 'p1')).toHaveLength(1);
  });

  it('known provider quota errors also trigger the cooldown (OpenRouter/Groq wording)', async () => {
    __setProviderExecutorForTest(async (provider) => {
      if (provider.name === 'p1') {
        return { success: false, text: '', model: provider.model, error: 'HTTP 429: you have exceeded your current quota' };
      }
      return { success: true, text: 'ok', model: 'm' };
    });

    await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([
        makeProvider({ name: 'p1', priority: 0 }),
        makeProvider({ name: 'p2', priority: 1 }),
      ])
    );

    expect(getProviderCooldownRemainingMs('p1')).toBeGreaterThan(0);
  });

  it('generic HTTP 500 error does NOT trigger cooldown (normal retry only)', async () => {
    const calls: Record<string, number> = { p1: 0, p2: 0 };
    __setProviderExecutorForTest(async (provider) => {
      calls[provider.name] = (calls[provider.name] ?? 0) + 1;
      if (provider.name === 'p1') {
        return { success: false, text: '', model: provider.model, error: 'HTTP 500: Internal Server Error' };
      }
      return { success: true, text: 'fallback-ok', model: 'm' };
    });

    const result = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([
        makeProvider({ name: 'p1', priority: 0, retries: 2 }),
        makeProvider({ name: 'p2', priority: 1 }),
      ])
    );

    expect(result.provider).toBe('p2');
    // Reintento normal: p1 se intento 2 veces (retries=2) y NO entro en cooldown.
    expect(calls.p1).toBe(2);
    expect(getProviderCooldownRemainingMs('p1')).toBe(0);
  });

  it('isRateLimitError recognizes 429/quota and rejects generic errors', () => {
    expect(isRateLimitError('HTTP 429: too many requests')).toBe(true);
    expect(isRateLimitError('HTTP 429: rate_limit_exceeded')).toBe(true);
    expect(isRateLimitError('OpenRouter error: rate limit reached')).toBe(true);
    expect(isRateLimitError('cuota excedida, probá más tarde')).toBe(true);
    expect(isRateLimitError('you have exceeded your current quota')).toBe(true);
    expect(isRateLimitError('HTTP 500: Internal Server Error')).toBe(false);
    expect(isRateLimitError('HTTP 503: Service Unavailable')).toBe(false);
    expect(isRateLimitError('fetch failed: ETIMEDOUT')).toBe(false);
    expect(isRateLimitError(undefined)).toBe(false);
  });
});
