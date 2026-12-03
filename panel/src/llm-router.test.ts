/**
 * llm-router.test.ts - Unit tests for the LLM routing and fallback engine.
 *
 * These tests validate provider selection, retry behavior, privacy-mode
 * filtering, preferred-provider reordering, cost-cap enforcement, and error
 * reporting. The suite injects a deterministic executor via the test-only
 * __setProviderExecutorForTest() hook so no real network requests are made.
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

/** Shape returned by the stub executor used in these tests. */
type ExecutorResult = { success: boolean; text: string; model: string; error?: string };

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

/**
 * LLM router
 *
 * Verifies provider cascade ordering, retry/backoff, privacy mode, preferred
 * provider hints, cost caps, and graceful handling of empty provider lists.
 */
describe('LLM router', () => {
  /**
   * beforeAll - Import the LLM module with a cache-busting query.
   *
   * Captures routeAndGenerate() and the test-only executor setter so the
   * suite can drive the router deterministically without network calls.
   */
  beforeAll(async () => {
    const mod = await import(`./llm?llm-router-test=${Date.now()}`);
    routeAndGenerate = mod.routeAndGenerate;
    __setProviderExecutorForTest = mod.__setProviderExecutorForTest;
  });

  /**
   * beforeEach - Reset the injected executor before every test.
   *
   * Guarantees that a failing executor from one test does not leak into the next.
   */
  beforeEach(() => {
    __setProviderExecutorForTest(undefined);
  });

  /**
   * afterEach - Clear the injected executor after every test.
   *
   * Mirrors beforeEach to ensure clean state even if a test throws.
   */
  afterEach(() => {
    __setProviderExecutorForTest(undefined);
  });

  /**
   * returns success on first provider with fallback_count 0.
   *
   * When the first provider succeeds, no fallback should occur and latency
   * must be reported as a non-negative value.
   */
  it('returns success on first provider with fallback_count 0', async () => {
    __setProviderExecutorForTest(async () => ({ success: true, text: 'ok', model: 'm1' }));
    const result = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([makeProvider({ name: 'p1' })])
    );
    expect(result.text).toBe('ok');
    expect(result.provider).toBe('p1');
    expect(result.fallback_count).toBe(0);
    expect(result.latency_ms).toBeGreaterThanOrEqual(0);
  });

  it('increments fallback_count when earlier providers fail', async () => {
    let calls = 0;
    __setProviderExecutorForTest(async (provider) => {
      calls++;
      if (provider.name === 'p1') return { success: false, text: '', model: provider.model, error: 'fail' };
      return { success: true, text: 'fallback-ok', model: 'm2' };
    });
    const result = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([makeProvider({ name: 'p1', priority: 1 }), makeProvider({ name: 'p2', priority: 2 })])
    );
    expect(calls).toBe(2);
    expect(result.text).toBe('fallback-ok');
    expect(result.provider).toBe('p2');
    expect(result.fallback_count).toBe(1);
  });

  /**
   * retries a provider with exponential backoff before falling back.
   *
   * The first provider is configured for up to 3 attempts. It fails twice with
   * a transient error, then succeeds on the third attempt, proving that the
   * router retries before advancing to the next provider.
   */
  it('retries a provider with exponential backoff before falling back', async () => {
    let attempts = 0;
    const start = Date.now();
    __setProviderExecutorForTest(async (provider) => {
      attempts++;
      if (provider.name === 'p1' && attempts < 3) {
        return { success: false, text: '', model: provider.model, error: 'transient' };
      }
      return { success: true, text: 'retry-ok', model: 'm1' };
    });
    const result = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([makeProvider({ name: 'p1', retries: 3 })])
    );
    const elapsed = Date.now() - start;
    expect(attempts).toBe(3);
    expect(result.text).toBe('retry-ok');
    expect(result.fallback_count).toBe(0);
    // base_ms=50 -> retry delays roughly 50ms and 100ms (plus jitter)
    expect(elapsed).toBeGreaterThanOrEqual(100);
  });

  /**
   * respects privacy_mode and only tries local providers.
   *
   * In privacy mode the router must skip cloud providers entirely. Here the
   * only local provider fails, so the result reports provider 'none' and a
   * privacy_mode-related error after a single attempt.
   */
  it('respects privacy_mode and only tries local providers', async () => {
    const tried: string[] = [];
    __setProviderExecutorForTest(async (provider) => {
      tried.push(provider.name);
      return { success: false, text: '', model: provider.model, error: 'fail' };
    });
    const result = await routeAndGenerate(
      { prompt: 'hello', privacy_mode: true },
      makeConfig([
        makeProvider({ name: 'cloud1', is_local: false }),
        makeProvider({ name: 'local1', is_local: true }),
        makeProvider({ name: 'cloud2', is_local: false }),
      ])
    );
    expect(tried).toEqual(['local1']);
    expect(result.provider).toBe('none');
    expect(result.fallback_count).toBe(1);
    expect(result.error).toContain('privacy_mode');
  });

  /**
   * privacy_mode succeeds with a local provider.
   *
   * Even when a cloud provider has higher priority, privacy mode causes the
   * router to select the local provider first and return its success response.
   */
  it('privacy_mode succeeds with a local provider', async () => {
    const tried: string[] = [];
    __setProviderExecutorForTest(async (provider) => {
      tried.push(provider.name);
      if (provider.is_local) return { success: true, text: 'local-ok', model: 'local-model' };
      return { success: false, text: '', model: provider.model, error: 'fail' };
    });
    const result = await routeAndGenerate(
      { prompt: 'hello', privacy_mode: true },
      makeConfig([
        makeProvider({ name: 'cloud1', is_local: false, priority: 1 }),
        makeProvider({ name: 'local1', is_local: true, priority: 2 }),
      ])
    );
    expect(tried).toEqual(['local1']);
    expect(result.text).toBe('local-ok');
    expect(result.provider).toBe('local1');
    expect(result.fallback_count).toBe(0);
  });

  /**
   * uses preferred_providers to reorder the cascade.
   *
   * A request-level preferred_providers hint must move the named provider to
   * the front of the cascade while still respecting priority order for the rest.
   */
  it('uses preferred_providers to reorder the cascade', async () => {
    const tried: string[] = [];
    __setProviderExecutorForTest(async (provider) => {
      tried.push(provider.name);
      return { success: true, text: `${provider.name}-ok`, model: provider.model };
    });
    const result = await routeAndGenerate(
      { prompt: 'hello', preferred_providers: ['p2'] },
      makeConfig([
        makeProvider({ name: 'p1', priority: 1 }),
        makeProvider({ name: 'p2', priority: 2 }),
        makeProvider({ name: 'p3', priority: 3 }),
      ])
    );
    expect(tried[0]).toBe('p2');
    expect(result.text).toBe('p2-ok');
    expect(result.provider).toBe('p2');
    expect(result.fallback_count).toBe(0);
  });

  /**
   * honors cost_cap_usd by skipping providers once the cap is exceeded.
   *
   * The cheap provider succeeds first. Because its estimated cost already
   * exceeds its own cost_cap_usd, the expensive provider is skipped entirely
   * even though it appears later in the cascade.
   */
  it('honors cost_cap_usd by skipping providers once the cap is exceeded', async () => {
    let calls = 0;
    __setProviderExecutorForTest(async (provider) => {
      calls++;
      if (provider.name === 'cheap') {
        return { success: true, text: 'cheap-ok', model: 'cheap-model' };
      }
      return { success: false, text: '', model: provider.model, error: 'fail' };
    });
    // cheap succeeds and has a very low cap, so expensive should be skipped entirely.
    const result = await routeAndGenerate(
      { prompt: 'hello', max_tokens: 1000 },
      makeConfig([
        makeProvider({ name: 'cheap', priority: 1, cost_cap_usd: 0.0001, retries: 1 }),
        makeProvider({ name: 'expensive', priority: 2, retries: 1 }),
      ])
    );
    expect(calls).toBe(1);
    expect(result.text).toBe('cheap-ok');
    expect(result.provider).toBe('cheap');
  });

  /**
   * stops trying further providers after a successful call would exceed their cap.
   *
   * The first provider succeeds and accumulates an estimated cost. The second
   * provider's cost_cap_usd is below that cost, so the router does not call it.
   */
  it('stops trying further providers after a successful call would exceed their cap', async () => {
    let calls = 0;
    __setProviderExecutorForTest(async (provider) => {
      calls++;
      if (provider.name === 'first') {
        return { success: true, text: 'first-ok', model: 'first-model' };
      }
      return { success: true, text: `${provider.name}-ok`, model: provider.model };
    });
    // first succeeds and accumulates cost; second has cap below that cost.
    const result = await routeAndGenerate(
      { prompt: 'hello', max_tokens: 1000 },
      makeConfig([
        makeProvider({ name: 'first', priority: 1, retries: 1 }),
        makeProvider({ name: 'second', priority: 2, cost_cap_usd: 0.0001, retries: 1 }),
      ])
    );
    expect(calls).toBe(1);
    expect(result.provider).toBe('first');
  });

  /**
   * reports an error when no providers are configured.
   *
   * An empty provider list must result in a clear Spanish error message and a
   * provider value of 'none'.
   */
  it('reports an error when no providers are configured', async () => {
    const result = await routeAndGenerate({ prompt: 'hello' }, makeConfig([]));
    expect(result.text).toBe('');
    expect(result.provider).toBe('none');
    expect(result.error).toContain('No hay configuraciones LLM activas');
  });

  it('sorts by priority when no preferred_providers are given', async () => {
    const tried: string[] = [];
    __setProviderExecutorForTest(async (provider) => {
      tried.push(provider.name);
      if (provider.name === 'high') {
        return { success: false, text: '', model: provider.model, error: 'fail' };
      }
      return { success: true, text: `${provider.name}-ok`, model: provider.model };
    });
    const result = await routeAndGenerate(
      { prompt: 'hello' },
      makeConfig([
        makeProvider({ name: 'low', priority: 10 }),
        makeProvider({ name: 'high', priority: 1 }),
      ])
    );
    expect(tried).toEqual(['high', 'low']);
    expect(result.provider).toBe('low');
    expect(result.fallback_count).toBe(1);
  });
});

/**
 * Semáforo de concurrencia para proveedores locales (Ollama)
 *
 * El LXC de Ollama tiene CPU limitada: sin tope, varias generaciones
 * simultáneas lo saturan. Estos tests ejercitan el límite global de
 * generaciones locales en vuelo usando límites chicos vía el hook de test.
 */
describe('LLM router: semáforo de concurrencia local (Ollama)', () => {
  let __resetLocalConcurrencyForTest: typeof import('./llm').__resetLocalConcurrencyForTest;
  let __configureLocalConcurrencyForTest: typeof import('./llm').__configureLocalConcurrencyForTest;

  beforeAll(async () => {
    const mod = await import(`./llm?llm-local-semaphore-test=${Date.now()}`);
    routeAndGenerate = mod.routeAndGenerate;
    __setProviderExecutorForTest = mod.__setProviderExecutorForTest;
    __resetLocalConcurrencyForTest = mod.__resetLocalConcurrencyForTest;
    __configureLocalConcurrencyForTest = mod.__configureLocalConcurrencyForTest;
  });

  beforeEach(() => {
    __resetLocalConcurrencyForTest();
    __setProviderExecutorForTest(undefined);
  });

  afterEach(() => {
    __resetLocalConcurrencyForTest();
    __setProviderExecutorForTest(undefined);
  });

  it('limita la concurrencia de proveedores locales al máximo configurado', async () => {
    __configureLocalConcurrencyForTest(2, 10_000);
    let inFlight = 0;
    let peak = 0;
    __setProviderExecutorForTest(async (provider) => {
      if (provider.is_local) {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 40));
        inFlight--;
      }
      return { success: true, text: 'ok', model: provider.model };
    });

    const config = makeConfig([makeProvider({ name: 'ollama-local', is_local: true })]);
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        routeAndGenerate({ prompt: `p${i}` }, config),
      ),
    );
    expect(results.every((r) => r.text === 'ok')).toBe(true);
    expect(peak).toBe(2);
  });

  it('salta el proveedor local cuando la cola no consigue slot a tiempo', async () => {
    __configureLocalConcurrencyForTest(1, 80);
    let localCalls = 0;
    __setProviderExecutorForTest(async (provider) => {
      if (provider.is_local) {
        localCalls++;
        // Mantiene el único slot ocupado más que el timeout de la cola.
        await new Promise((r) => setTimeout(r, 250));
      }
      return { success: true, text: 'ok', model: provider.model };
    });

    const config = makeConfig([makeProvider({ name: 'ollama-local', is_local: true })]);
    const [first, second] = await Promise.all([
      routeAndGenerate({ prompt: 'primera' }, config),
      routeAndGenerate({ prompt: 'segunda' }, config),
    ]);
    expect(first.text).toBe('ok');
    expect(second.text).toBe('');
    expect(second.error).toContain('saturado');
    expect(localCalls).toBe(1);
  });
});
