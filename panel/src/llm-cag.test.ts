/**
 * llm-cag.test.ts - Unit tests for stable brand context (CAG pattern, phase 3).
 *
 * These tests validate that a provider's `stable_prefix` is prepended to the
 * system prompt exactly once (idempotency via startsWith, even when the
 * prompt already starts with the prefix), that `keep_alive` reaches the
 * request body only for Ollama providers (never for OpenAI-compatible ones,
 * verified with a mocked fetch), that both columns persist through
 * createLlmConfig/updateLlmConfig, and that the zod form schema
 * (llmConfigSchema) rejects keep_alive < -1 and stable_prefix longer than
 * 8000 characters.
 *
 * The suite injects a deterministic executor via __setProviderExecutorForTest()
 * for router-level assertions (same technique as llm-carrusel.test.ts) and
 * replaces globalThis.fetch for body-level assertions (same technique as
 * llm-schema.test.ts), so no network requests are made.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'bun:test';
import type { LlmRouterRequest, LlmRouterConfig, LlmRouterProvider } from './llm';
import { createLlmConfig, updateLlmConfig, getLlmConfigById, deleteLlmConfig } from './db';
import { llmConfigSchema } from './security';

/** Router function under test. */
let routeAndGenerate: typeof import('./llm').routeAndGenerate;
/** CAG helper under test (idempotent prefix prepend). */
let prependStablePrefix: typeof import('./llm').prependStablePrefix;
/** Dispatcher under test (translates keep_alive into the Ollama body). */
let generateWithConfig: typeof import('./llm').generateWithConfig;
/** Test-only hook that replaces the real provider executor with a stub. */
let __setProviderExecutorForTest: typeof import('./llm').__setProviderExecutorForTest;
/** Test-only hook that clears the cooldown store. */
let __clearProviderCooldownsForTest: typeof import('./llm').__clearProviderCooldownsForTest;

/** Prefijo estable de ejemplo (contexto de marca). */
const PREFIX = 'MARCA ESTABLE: sos la voz de Reteia. Rubro: conectividad (fibra, internet, telefonía) para pymes.';
/** System base de ejemplo. */
const BASE_SYSTEM = 'Sos el motor de inteligencia artificial del Panel IA.';
/** Sufijo único por corrida para no chocar con configs de otros tests. */
const RUN = Date.now();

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
 * mockFetch - Replace globalThis.fetch with a stub that records request
 * bodies and returns a canned OpenAI-shaped chat completion.
 *
 * @param captured - Array that receives `{url, body}` per request.
 * @returns Restore function to put the original fetch back.
 */
function mockFetch(captured: Array<{ url: string; body: any }>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    captured.push({ url: String(input), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as any;
  return () => {
    globalThis.fetch = original;
  };
}

/**
 * CAG / contexto estable (fase 3)
 *
 * Verifica el prefijo estable (prepend idempotente al system prompt, a nivel
 * helper y dentro del carrusel) y keep_alive (solo llega al body de Ollama).
 */
describe('CAG / contexto estable (prefijo + keep_alive)', () => {
  /**
   * beforeAll - Import the LLM module with a cache-busting query.
   */
  beforeAll(async () => {
    const mod = await import(`./llm?llm-cag-test=${Date.now()}`);
    routeAndGenerate = mod.routeAndGenerate;
    prependStablePrefix = mod.prependStablePrefix;
    generateWithConfig = mod.generateWithConfig;
    __setProviderExecutorForTest = mod.__setProviderExecutorForTest;
    __clearProviderCooldownsForTest = mod.__clearProviderCooldownsForTest;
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

  describe('prependStablePrefix (helper)', () => {
    it('antepone el prefijo al system cuando todavía no está', () => {
      const result = prependStablePrefix(BASE_SYSTEM, PREFIX);
      expect(result.startsWith(PREFIX)).toBe(true);
      expect(result).toBe(`${PREFIX}\n${BASE_SYSTEM}`);
    });

    it('es idempotente: no duplica el prefijo si ya es prefijo del system', () => {
      const once = prependStablePrefix(BASE_SYSTEM, PREFIX);
      const twice = prependStablePrefix(once, PREFIX);
      expect(twice).toBe(once);
      // El prefijo aparece exactamente una vez.
      expect(twice.slice(PREFIX.length)).toBe(`\n${BASE_SYSTEM}`);
    });

    it('no duplica cuando el system ya arranca con el prefijo (parcial)', () => {
      const prePrefixed = `${PREFIX}\n${BASE_SYSTEM}`;
      expect(prependStablePrefix(prePrefixed, PREFIX)).toBe(prePrefixed);
    });

    it('devuelve el system sin tocar cuando el prefijo es vacío o nulo', () => {
      expect(prependStablePrefix(BASE_SYSTEM, '')).toBe(BASE_SYSTEM);
      expect(prependStablePrefix(BASE_SYSTEM, '   ')).toBe(BASE_SYSTEM);
      expect(prependStablePrefix(BASE_SYSTEM, undefined)).toBe(BASE_SYSTEM);
      expect(prependStablePrefix(BASE_SYSTEM, null)).toBe(BASE_SYSTEM);
    });
  });

  describe('stable_prefix en el carrusel (executor inyectado)', () => {
    it('antepone el prefijo estable del proveedor al system de la request', async () => {
      const seen: string[] = [];
      __setProviderExecutorForTest(async (_provider, _request, system) => {
        seen.push(system);
        return { success: true, text: 'ok', model: 'm' };
      });

      const result = await routeAndGenerate(
        { prompt: 'hola', system: BASE_SYSTEM },
        makeConfig([makeProvider({ name: 'p1', stable_prefix: PREFIX })])
      );

      expect(result.provider).toBe('p1');
      expect(seen).toEqual([`${PREFIX}\n${BASE_SYSTEM}`]);
    });

    it('deja el system intacto cuando el proveedor no tiene prefijo estable', async () => {
      const seen: string[] = [];
      __setProviderExecutorForTest(async (_provider, _request, system) => {
        seen.push(system);
        return { success: true, text: 'ok', model: 'm' };
      });

      await routeAndGenerate(
        { prompt: 'hola', system: BASE_SYSTEM },
        makeConfig([makeProvider({ name: 'p1' })])
      );

      expect(seen).toEqual([BASE_SYSTEM]);
    });

    it('resuelve el prefijo por proveedor: el fallback sin prefijo no lo recibe', async () => {
      const seen: string[] = [];
      __setProviderExecutorForTest(async (provider, _request, system) => {
        seen.push(`${provider.name}:${system}`);
        if (provider.name === 'p1') {
          return { success: false, text: '', model: provider.model, error: 'HTTP 500: boom' };
        }
        return { success: true, text: 'ok', model: 'm' };
      });

      const result = await routeAndGenerate(
        { prompt: 'hola', system: BASE_SYSTEM },
        makeConfig([
          makeProvider({ name: 'p1', priority: 0 }),
          makeProvider({ name: 'p2', priority: 1, stable_prefix: PREFIX }),
        ])
      );

      expect(result.provider).toBe('p2');
      expect(seen).toEqual([`p1:${BASE_SYSTEM}`, `p2:${PREFIX}\n${BASE_SYSTEM}`]);
    });
  });

  describe('keep_alive en el body (fetch mockeado)', () => {
    it('Ollama recibe keep_alive en el body cuando la config lo define', async () => {
      const captured: Array<{ url: string; body: any }> = [];
      const restore = mockFetch(captured);
      try {
        const result = await generateWithConfig(
          { prompt: 'x' },
          { provider: 'ollama', endpoint: 'http://127.0.0.1:11434', api_key: '', model: 'm', keep_alive: -1 },
          'sys',
          0.7,
          100
        );
        expect(result.success).toBe(true);
        expect(captured).toHaveLength(1);
        expect(captured[0].url).toContain('/v1/chat/completions');
        expect(captured[0].body.keep_alive).toBe(-1);
      } finally {
        restore();
      }
    });

    it('Ollama sin keep_alive no envía la clave en el body', async () => {
      const captured: Array<{ url: string; body: any }> = [];
      const restore = mockFetch(captured);
      try {
        await generateWithConfig(
          { prompt: 'x' },
          { provider: 'ollama', endpoint: 'http://127.0.0.1:11434', api_key: '', model: 'm' },
          'sys',
          0.7,
          100
        );
        expect('keep_alive' in captured[0].body).toBe(false);
      } finally {
        restore();
      }
    });

    it('OpenAI-compatible (OpenRouter) NUNCA recibe keep_alive, aunque la config lo defina', async () => {
      const captured: Array<{ url: string; body: any }> = [];
      const restore = mockFetch(captured);
      try {
        await generateWithConfig(
          { prompt: 'x' },
          { provider: 'openrouter', endpoint: 'https://openrouter.ai/api/v1', api_key: 'sk-or-test', model: 'gpt-4o-mini', keep_alive: 300 },
          'sys',
          0.7,
          100
        );
        expect(captured).toHaveLength(1);
        expect(captured[0].url).toContain('/chat/completions');
        expect('keep_alive' in captured[0].body).toBe(false);
      } finally {
        restore();
      }
    });

    it('el keep_alive del provider llega al body de Ollama vía el executor real del router', async () => {
      const captured: Array<{ url: string; body: any }> = [];
      const restore = mockFetch(captured);
      try {
        const result = await routeAndGenerate(
          { prompt: 'hola', system: 'sys' },
          makeConfig([
            makeProvider({
              name: 'p1',
              provider_key: 'ollama',
              endpoint: 'http://127.0.0.1:11434',
              api_key_ref: '',
              keep_alive: 600,
            }),
          ])
        );
        expect(result.provider).toBe('p1');
        expect(captured).toHaveLength(1);
        expect(captured[0].body.keep_alive).toBe(600);
      } finally {
        restore();
      }
    });
  });
});

/**
 * Persistencia de las columnas CAG en llm_configs.
 */
describe('Persistencia de columnas CAG (llm_configs)', () => {
  let configId = 0;

  afterAll(() => {
    if (configId) deleteLlmConfig(configId);
  });

  it('createLlmConfig persiste stable_prefix y keep_alive', () => {
    const cfg = createLlmConfig(
      'ollama',
      `cag-create-${RUN}`,
      'llama3',
      undefined,
      undefined,
      undefined,
      undefined,
      false,
      true,
      true,
      null,
      undefined,
      undefined,
      undefined,
      PREFIX,
      -1
    );
    configId = cfg.id;
    expect(cfg.stable_prefix).toBe(PREFIX);
    expect(cfg.keep_alive).toBe(-1);

    const fromDb = getLlmConfigById(cfg.id)!;
    expect(fromDb.stable_prefix).toBe(PREFIX);
    expect(fromDb.keep_alive).toBe(-1);
  });

  it('updateLlmConfig actualiza las columnas CAG', () => {
    updateLlmConfig(configId, { stablePrefix: 'Nuevo prefijo estable.', keepAlive: 600 });
    const fromDb = getLlmConfigById(configId)!;
    expect(fromDb.stable_prefix).toBe('Nuevo prefijo estable.');
    expect(fromDb.keep_alive).toBe(600);
  });

  it('updateLlmConfig sin los campos CAG conserva los valores previos', () => {
    updateLlmConfig(configId, { name: `cag-renamed-${RUN}` });
    const fromDb = getLlmConfigById(configId)!;
    expect(fromDb.name).toBe(`cag-renamed-${RUN}`);
    expect(fromDb.stable_prefix).toBe('Nuevo prefijo estable.');
    expect(fromDb.keep_alive).toBe(600);
  });
});

/**
 * Contrato del body de la ruta save (llmConfigSchema en security.ts).
 */
describe('llmConfigSchema (contrato CAG del form de proveedor)', () => {
  // El form de providers siempre envía temperature/max_tokens (campos
  // requeridos del schema, con default en el HTML).
  const base = { provider: 'ollama', name: 'cfg', model: 'llama3', temperature: 0.7, max_tokens: 2000 };

  it('acepta stable_prefix y keep_alive válidos (-1 incluido)', () => {
    const parsed = llmConfigSchema.parse({ ...base, stable_prefix: PREFIX, keep_alive: -1 });
    expect(parsed.stable_prefix).toBe(PREFIX);
    expect(parsed.keep_alive).toBe(-1);

    const asString = llmConfigSchema.parse({ ...base, keep_alive: '300' });
    expect(asString.keep_alive).toBe(300);
  });

  it('rechaza keep_alive < -1', () => {
    expect(() => llmConfigSchema.parse({ ...base, keep_alive: -5 })).toThrow();
    expect(() => llmConfigSchema.parse({ ...base, keep_alive: '-2' })).toThrow();
  });

  it('rechaza keep_alive no entero', () => {
    expect(() => llmConfigSchema.parse({ ...base, keep_alive: 1.5 })).toThrow();
  });

  it('rechaza stable_prefix de más de 8000 caracteres', () => {
    expect(() => llmConfigSchema.parse({ ...base, stable_prefix: 'x'.repeat(8001) })).toThrow();
    expect(llmConfigSchema.parse({ ...base, stable_prefix: 'x'.repeat(8000) }).stable_prefix).toHaveLength(8000);
  });

  it('normaliza vacíos a undefined (sin prefijo / sin keep_alive)', () => {
    const parsed = llmConfigSchema.parse({ ...base, stable_prefix: '   ', keep_alive: '' });
    expect(parsed.stable_prefix).toBeUndefined();
    expect(parsed.keep_alive).toBeUndefined();
  });
});
