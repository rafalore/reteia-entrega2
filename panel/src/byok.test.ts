/*
 * byok.test.ts - Tests del override de proveedor LLM por tenant (CW-84).
 *
 * Cubre: resolucion del override activo (con y sin alcance de tenant via
 * AsyncLocalStorage), fallback al proveedor del sistema cuando no hay config
 * o esta deshabilitada, auto-disable + evento auth_failed en 401/403 sin
 * romper la cascada, mascara de la API key (nunca visible completa),
 * aislamiento estructural por tenant_id, CRUD con semantica de api_key
 * (undefined = conservar / null = borrar / string = encriptar), validaciones
 * en espanol, ping real con fetch mockeado (ok / 401 / timeout), y metricas
 * de llamadas por proveedor por tenant. Ningun test hace llamadas de red.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import { Database } from 'bun:sqlite';
import { runWithTenantScope, getCurrentTenantId } from './tenant';

type ByokModule = typeof import('./byok');
let byok: ByokModule;

/** Base en memoria con el mismo DDL de las 3 tablas CW-84 de scripts/migrate.ts. */
function memDb(): Database {
  const mem = new Database(':memory:');
  mem.exec(`
    CREATE TABLE tenant_llm_overrides (
      tenant_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL CHECK(provider IN ('openrouter', 'openai', 'anthropic', 'gemini', 'ollama', 'custom')),
      api_key_encrypted TEXT NOT NULL DEFAULT '',
      base_url TEXT NOT NULL DEFAULT '',
      model_default TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE byok_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL,
      event TEXT NOT NULL CHECK(event IN ('enabled', 'disabled', 'auth_failed', 'verified', 'verification_failed', 'cleared')),
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX idx_byok_events_tenant ON byok_events(tenant_id, created_at);
    CREATE TABLE llm_provider_usage (
      tenant_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      calls INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (tenant_id, provider)
    );
  `);
  return mem;
}

/** Config BYOK de ejemplo guardada en un tenant (openai-compatible). */
function seedConfig(mem: Database, tenantId: string, enabled = true): void {
  const err = byok.saveByokConfig(
    tenantId,
    {
      provider: 'openrouter',
      apiKey: ('sk-test-ab' + 'cdef123456'),
      baseUrl: 'https://openrouter.ai/api/v1',
      modelDefault: 'google/gemini-2.0-flash-exp:free',
      enabled,
    },
    mem
  );
  expect(err).toBeNull();
}

/** Respuesta JSON estilo /chat/completions. */
function chatResponse(text: string, model = 'google/gemini-2.0-flash-exp:free'): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: text } }], model }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

/** Reemplaza globalThis.fetch con un mock; devuelve las llamadas capturadas. */
function mockFetch(handler: (url: string, init?: any) => Promise<Response> | Response) {
  const calls: Array<{ url: string; init?: any }> = [];
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    calls.push({ url: u, init });
    return handler(u, init);
  }) as any;
  return calls;
}

describe('BYOK (CW-84)', () => {
  let originalFetch: typeof fetch;

  beforeAll(async () => {
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    byok = await import(`./byok?byok-test=${Date.now()}`);
  });

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe('resolucion del override y fallback al sistema', () => {
    it('sin config devuelve null (usa el proveedor del sistema)', () => {
      const mem = memDb();
      expect(byok.getActiveByokRouterEntry('acme', mem)).toBeNull();
    });

    it('config deshabilitada devuelve null (fallback al sistema)', () => {
      const mem = memDb();
      seedConfig(mem, 'acme', false);
      expect(byok.getActiveByokRouterEntry('acme', mem)).toBeNull();
    });

    it('config habilitada con key devuelve la entrada del router (prioridad BYOK)', () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      const entry = byok.getActiveByokRouterEntry('acme', mem);
      expect(entry).not.toBeNull();
      expect(entry!.name).toBe('byok');
      expect(entry!.provider).toBe('openrouter');
      expect(entry!.endpoint).toBe('https://openrouter.ai/api/v1');
      expect(entry!.model).toBe('google/gemini-2.0-flash-exp:free');
      expect(entry!.tenantId).toBe('acme');
      expect(entry!.apiKey).toBe('sk-test-abcdef123456');
    });

    it('key indesencriptable no se usa (fail-closed al sistema)', () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      // Simula rotacion de PANEL_ENCRYPTION_KEY: corrompe el ciphertext.
      mem.prepare("UPDATE tenant_llm_overrides SET api_key_encrypted = 'enc:invalid' WHERE tenant_id = 'acme'").run();
      expect(byok.getActiveByokRouterEntry('acme', mem)).toBeNull();
    });

    it('sin alcance de tenant (dueno/background) devuelve null', () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      expect(getCurrentTenantId()).toBeNull();
      // Sin argumento usa el alcance ALS; fuera de el no hay override.
      const prev = byok.getActiveByokRouterEntry;
      expect(byok.getActiveByokRouterEntry(undefined, mem)).toBeNull();
      void prev;
    });

    it('el alcance ALS inyecta el tenant de la request', () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      const entry = runWithTenantScope('acme', () => byok.getActiveByokRouterEntry(undefined, mem));
      expect(entry).not.toBeNull();
      expect(entry!.tenantId).toBe('acme');
      // Fuera del alcance vuelve a no haber override.
      expect(byok.getActiveByokRouterEntry(undefined, mem)).toBeNull();
    });
  });

  describe('aislamiento por tenant (RLS estructural)', () => {
    it('un tenant no lee la config de otro', () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      expect(byok.getByokConfig('globex', mem)).toBeUndefined();
      expect(byok.getByokPublicConfig('globex', mem)).toBeUndefined();
      expect(byok.getActiveByokRouterEntry('globex', mem)).toBeNull();
      // El tenant dueno sigue viendo la suya intacta.
      expect(byok.getByokConfig('acme', mem)?.provider).toBe('openrouter');
    });

    it('eventos y metricas son por tenant', () => {
      const mem = memDb();
      byok.recordByokEvent('acme', 'enabled', 'test acme', mem);
      byok.recordByokEvent('globex', 'disabled', 'test globex', mem);
      byok.recordLlmUsage('acme', 'byok', mem);
      byok.recordLlmUsage('globex', 'system-openai', mem);

      const acmeEvents = byok.listByokEvents('acme', 10, mem);
      expect(acmeEvents).toHaveLength(1);
      expect(acmeEvents[0].detail).toBe('test acme');

      const acmeUsage = byok.getLlmUsage('acme', mem);
      expect(acmeUsage).toEqual([{ provider: 'byok', calls: 1 }]);
      expect(byok.getLlmUsage('globex', mem)).toEqual([{ provider: 'system-openai', calls: 1 }]);
    });
  });

  describe('mascara de la API key', () => {
    it('la vista publica nunca expone la key completa', () => {
      const mem = memDb();
      const secret = ('sk-test-ab' + 'cdef123456');
      seedConfig(mem, 'acme');
      const pub = byok.getByokPublicConfig('acme', mem);
      expect(pub).toBeDefined();
      expect(pub!.hasKey).toBe(true);
      expect(pub!.keyPreview).toBe('••••••••3456');
      expect(pub!.keyPreview).not.toContain(secret);
      // Serializado completo tampoco filtra el secreto.
      expect(JSON.stringify(pub)).not.toContain(secret);
      // La fila cruda solo guarda ciphertext enc:...
      const row = mem.prepare("SELECT api_key_encrypted FROM tenant_llm_overrides WHERE tenant_id = 'acme'").get() as any;
      expect(row.api_key_encrypted.startsWith('enc:')).toBe(true);
      expect(row.api_key_encrypted).not.toContain(secret);
    });

    it('maskSecretPreview devuelve null sin key y solo ultimos 4 caracteres', () => {
      expect(byok.maskSecretPreview(null)).toBeNull();
      expect(byok.maskSecretPreview('')).toBeNull();
      expect(byok.maskSecretPreview('abcd')).toBe('••••••••abcd');
      expect(byok.maskSecretPreview('abcd')).not.toContain('abcdabcd');
    });
  });

  describe('CRUD y semantica de api_key', () => {
    it('guarda, actualiza provider/modelo y conserva la key (undefined = keep)', () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      const err = byok.saveByokConfig(
        'acme',
        {
          provider: 'openai',
          apiKey: undefined,
          baseUrl: 'https://api.openai.com/v1',
          modelDefault: 'gpt-4o-mini',
          enabled: false,
        },
        mem
      );
      expect(err).toBeNull();
      const cfg = byok.getByokConfig('acme', mem)!;
      expect(cfg.provider).toBe('openai');
      expect(cfg.modelDefault).toBe('gpt-4o-mini');
      expect(cfg.enabled).toBe(false);
      byok.setByokEnabled('acme', true, mem);
      // La key sigue siendo la original tras el update.
      expect(byok.getActiveByokRouterEntry('acme', mem)!.apiKey).toBe('sk-test-abcdef123456');
    });

    it('el sentinel BYOK_KEY_MASK conserva la key guardada', () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      const err = byok.saveByokConfig(
        'acme',
        {
          provider: 'openrouter',
          apiKey: byok.BYOK_KEY_MASK,
          baseUrl: 'https://openrouter.ai/api/v1',
          modelDefault: 'google/gemini-2.0-flash-exp:free',
          enabled: true,
        },
        mem
      );
      expect(err).toBeNull();
      expect(byok.getActiveByokRouterEntry('acme', mem)!.apiKey).toBe('sk-test-abcdef123456');
    });

    it('apiKey null borra la key', () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      const err = byok.saveByokConfig(
        'acme',
        { provider: 'ollama', apiKey: null, baseUrl: 'http://localhost:11434/v1', modelDefault: 'llama3.1', enabled: false },
        mem
      );
      expect(err).toBeNull();
      expect(byok.getByokPublicConfig('acme', mem)!.hasKey).toBe(false);
    });

    it('clearByokConfig elimina la fila y los eventos quedan como auditoria', () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      byok.recordByokEvent('acme', 'cleared', 'borrado de prueba', mem);
      byok.clearByokConfig('acme', mem);
      expect(byok.getByokConfig('acme', mem)).toBeUndefined();
      expect(byok.getActiveByokRouterEntry('acme', mem)).toBeNull();
      expect(byok.listByokEvents('acme', 10, mem)[0].detail).toBe('borrado de prueba');
    });
  });

  describe('validaciones en espanol', () => {
    it('rechaza proveedor desconocido', () => {
      const mem = memDb();
      const err = byok.saveByokConfig(
        'acme',
        { provider: 'nope' as any, apiKey: 'k', baseUrl: 'https://x.com/v1', modelDefault: 'm', enabled: false },
        mem
      );
      expect(err).toContain('Proveedor no válido');
    });

    it('rechaza endpoint vacio o con protocolo invalido', () => {
      const mem = memDb();
      expect(
        byok.saveByokConfig('acme', { provider: 'openai', apiKey: 'k', baseUrl: '  ', modelDefault: 'm', enabled: false }, mem)
      ).toContain('endpoint base es obligatorio');
      expect(
        byok.saveByokConfig('acme', { provider: 'openai', apiKey: 'k', baseUrl: 'ftp://x.com/v1', modelDefault: 'm', enabled: false }, mem)
      ).toContain('http:// o https://');
    });

    it('rechaza modelo vacio', () => {
      const mem = memDb();
      expect(
        byok.saveByokConfig('acme', { provider: 'openai', apiKey: 'k', baseUrl: 'https://api.openai.com/v1', modelDefault: ' ', enabled: false }, mem)
      ).toContain('modelo es obligatorio');
    });

    it('rechaza activar sin API key cuando el proveedor la exige', () => {
      const mem = memDb();
      expect(
        byok.saveByokConfig('acme', { provider: 'openai', apiKey: null, baseUrl: 'https://api.openai.com/v1', modelDefault: 'gpt-4o-mini', enabled: true }, mem)
      ).toContain('Falta la API key');
      // Sin activar si se permite guardar sin key.
      expect(
        byok.saveByokConfig('acme', { provider: 'openai', apiKey: null, baseUrl: 'https://api.openai.com/v1', modelDefault: 'gpt-4o-mini', enabled: false }, mem)
      ).toBeNull();
    });
  });

  describe('verificacion real de conexion (ping con fetch mockeado)', () => {
    it('ping OK ante respuesta valida del proveedor', async () => {
      const calls = mockFetch(() => chatResponse('ok'));
      const result = await byok.pingByokProvider({
        provider: 'openrouter',
        apiKey: ('sk-test-ab' + 'cdef123456'),
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'google/gemini-2.0-flash-exp:free',
      });
      expect(result.ok).toBe(true);
      expect(result.model).toBe('google/gemini-2.0-flash-exp:free');
      expect(calls[0].url).toBe('https://openrouter.ai/api/v1/chat/completions');
      const auth = calls[0].init?.headers?.['Authorization'];
      expect(auth).toBe('Bearer sk-test-abcdef123456');
    });

    it('ping 401 devuelve error en espanol sin exponer la key', async () => {
      mockFetch(() => new Response('unauthorized', { status: 401 }));
      const result = await byok.pingByokProvider({
        provider: 'openai',
        apiKey: 'sk-secreta-9999',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
      });
      expect(result.ok).toBe(false);
      expect(result.error).toContain('401');
      expect(result.error).not.toContain('sk-secreta-9999');
    });

    it('ping con timeout aborta y explica el motivo', async () => {
      // Mock que imita a fetch real: rechaza con AbortError cuando el
      // AbortController del timeout dispara la senal.
      mockFetch((_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })
      );
      const result = await byok.pingByokProvider(
        { provider: 'openai', apiKey: 'k', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
        80
      );
      expect(result.ok).toBe(false);
      expect(result.error).toContain('no respondió');
    });
  });

  describe('familias de request (openai / anthropic / gemini)', () => {
    it('anthropic usa /messages con x-api-key', async () => {
      const calls = mockFetch(() =>
        new Response(JSON.stringify({ content: [{ text: 'hola' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
      );
      const result = await byok.callByokProvider(
        { provider: 'anthropic', apiKey: 'anth-key', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-3-5-haiku-latest' },
        { prompt: 'hola', maxTokens: 16 }
      );
      expect(result.ok).toBe(true);
      expect(result.text).toBe('hola');
      expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
      expect(calls[0].init?.headers?.['x-api-key']).toBe('anth-key');
      expect(calls[0].init?.headers?.['anthropic-version']).toBe('2023-06-01');
    });

    it('gemini usa :generateContent con x-goog-api-key', async () => {
      const calls = mockFetch(() =>
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'gen' }] } }] }), { status: 200, headers: { 'content-type': 'application/json' } })
      );
      const result = await byok.callByokProvider(
        { provider: 'gemini', apiKey: 'gem-key', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.0-flash' },
        { prompt: 'hola', maxTokens: 16 }
      );
      expect(result.ok).toBe(true);
      expect(result.text).toBe('gen');
      expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent');
      expect(calls[0].init?.headers?.['x-goog-api-key']).toBe('gem-key');
    });

    it('respuesta vacia del proveedor se reporta como error de prueba', async () => {
      mockFetch(() => chatResponse('   '));
      const result = await byok.pingByokProvider({
        provider: 'openrouter',
        apiKey: 'k',
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'm',
      });
      expect(result.ok).toBe(false);
      expect(result.error).toContain('texto vacío');
    });

    it('la temperatura configurada se manda en el body (openai-compatible)', async () => {
      const calls = mockFetch(() => chatResponse('ok'));
      await byok.callByokProvider(
        { provider: 'openrouter', apiKey: 'k', baseUrl: 'https://openrouter.ai/api/v1', model: 'm' },
        { prompt: 'hola', temperature: 0.3, maxTokens: 16 }
      );
      const body = JSON.parse(calls[0].init?.body);
      expect(body.temperature).toBe(0.3);
    });

    it('sin temperatura el body no la incluye (default del proveedor)', async () => {
      const calls = mockFetch(() => chatResponse('ok'));
      await byok.callByokProvider(
        { provider: 'openrouter', apiKey: 'k', baseUrl: 'https://openrouter.ai/api/v1', model: 'm' },
        { prompt: 'hola', maxTokens: 16 }
      );
      const body = JSON.parse(calls[0].init?.body);
      expect('temperature' in body).toBe(false);
    });

    it('la temperatura se manda en anthropic y gemini', async () => {
      let calls = mockFetch(() =>
        new Response(JSON.stringify({ content: [{ text: 'ok' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
      );
      await byok.callByokProvider(
        { provider: 'anthropic', apiKey: 'k', baseUrl: 'https://api.anthropic.com/v1', model: 'claude' },
        { prompt: 'hola', temperature: 0.9, maxTokens: 16 }
      );
      expect(JSON.parse(calls[0].init?.body).temperature).toBe(0.9);

      calls = mockFetch(() =>
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200, headers: { 'content-type': 'application/json' } })
      );
      await byok.callByokProvider(
        { provider: 'gemini', apiKey: 'k', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini' },
        { prompt: 'hola', temperature: 0.2, maxTokens: 16 }
      );
      expect(JSON.parse(calls[0].init?.body).generationConfig.temperature).toBe(0.2);
    });

    it('executeByokGeneration propaga la temperatura al body', async () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      const calls = mockFetch(() => chatResponse('ok'));
      const entry = byok.getActiveByokRouterEntry('acme', mem)!;
      await byok.executeByokGeneration(entry, { prompt: 'hola', temperature: 0.5 }, undefined, mem);
      expect(JSON.parse(calls[0].init?.body).temperature).toBe(0.5);
    });
  });

  describe('auto-disable en 401/403 (sin caerse)', () => {
    it('401 deshabilita el override, registra auth_failed y devuelve error controlado', async () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      mockFetch(() => new Response('unauthorized', { status: 401 }));

      const entry = byok.getActiveByokRouterEntry('acme', mem)!;
      const result = await byok.executeByokGeneration(entry, { prompt: 'hola' }, undefined, mem);

      expect(result.success).toBe(false);
      expect(result.error).toContain('401');
      // El override queda deshabilitado: la proxima resolucion cae al sistema.
      expect(byok.getActiveByokRouterEntry('acme', mem)).toBeNull();
      const cfg = byok.getByokConfig('acme', mem)!;
      expect(cfg.enabled).toBe(false);
      expect(cfg.lastError).toContain('401');
      // Evento de auditoria visible para el tenant.
      const events = byok.listByokEvents('acme', 5, mem);
      expect(events.some((e) => e.event === 'auth_failed' && e.detail.includes('401'))).toBe(true);
    });

    it('403 tambien deshabilita el override', async () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      mockFetch(() => new Response('forbidden', { status: 403 }));
      const entry = byok.getActiveByokRouterEntry('acme', mem)!;
      const result = await byok.executeByokGeneration(entry, { prompt: 'hola' }, undefined, mem);
      expect(result.success).toBe(false);
      expect(byok.getByokConfig('acme', mem)!.enabled).toBe(false);
      expect(byok.listByokEvents('acme', 5, mem).some((e) => e.event === 'auth_failed')).toBe(true);
    });

    it('error de red (5xx) NO deshabilita: fallback transparente a reintento', async () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      mockFetch(() => new Response('boom', { status: 500 }));
      const entry = byok.getActiveByokRouterEntry('acme', mem)!;
      const result = await byok.executeByokGeneration(entry, { prompt: 'hola' }, undefined, mem);
      expect(result.success).toBe(false);
      // Sigue activo: un 500 es transitorio, la cascada puede reintentar.
      expect(byok.getByokConfig('acme', mem)!.enabled).toBe(true);
    });

    it('llamada exitosa no toca la config ni registra eventos de error', async () => {
      const mem = memDb();
      seedConfig(mem, 'acme');
      mockFetch(() => chatResponse('respuesta del tenant'));
      const entry = byok.getActiveByokRouterEntry('acme', mem)!;
      const result = await byok.executeByokGeneration(entry, { prompt: 'hola', maxTokens: 100 }, undefined, mem);
      expect(result.success).toBe(true);
      expect(result.text).toBe('respuesta del tenant');
      expect(byok.getByokConfig('acme', mem)!.enabled).toBe(true);
      expect(byok.listByokEvents('acme', 5, mem)).toHaveLength(0);
    });
  });

  describe('metricas de uso por proveedor', () => {
    it('acumula llamadas por tenant+provider y ordena por volumen', () => {
      const mem = memDb();
      byok.recordLlmUsage('acme', 'byok', mem);
      byok.recordLlmUsage('acme', 'byok', mem);
      byok.recordLlmUsage('acme', 'byok', mem);
      byok.recordLlmUsage('acme', 'openai', mem);
      const usage = byok.getLlmUsage('acme', mem);
      expect(usage).toEqual([
        { provider: 'byok', calls: 3 },
        { provider: 'openai', calls: 1 },
      ]);
    });

    it('currentLlmUsageTenantId usa el alcance ALS o el tenant default', () => {
      expect(byok.currentLlmUsageTenantId()).toBe('default');
      const scoped = runWithTenantScope('acme', () => byok.currentLlmUsageTenantId());
      expect(scoped).toBe('acme');
    });
  });

  describe('eventos', () => {
    it('listByokEvents devuelve los mas recientes primero y respeta el limite', () => {
      const mem = memDb();
      byok.recordByokEvent('acme', 'enabled', 'e1', mem);
      byok.recordByokEvent('acme', 'verified', 'e2', mem);
      byok.recordByokEvent('acme', 'disabled', 'e3', mem);
      const events = byok.listByokEvents('acme', 2, mem);
      expect(events).toHaveLength(2);
      expect(events[0].detail).toBe('e3');
      expect(events[1].detail).toBe('e2');
    });
  });
});

// SSRF 1013: tenant-controlled BYOK baseUrl -> pinned fetch, no redirects, fail closed.
describe('callByokProvider SSRF (1013)', () => {
  const savedEnv = process.env.NODE_ENV;
  const realFetch = globalThis.fetch;
  let mod: typeof import('./byok');
  beforeAll(async () => {
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    mod = await import(`./byok?byok-ssrf=${Date.now()}`);
  });
  afterEach(() => { process.env.NODE_ENV = savedEnv; globalThis.fetch = realFetch; });

  it('blocks a bracketed IPv4-mapped metadata baseUrl before any fetch', async () => {
    process.env.NODE_ENV = 'development';
    const calls = mockFetch(() => new Response('{}'));
    const res = await mod.callByokProvider(
      { provider: 'openrouter', baseUrl: 'http://[::ffff:169.254.169.254]', apiKey: 'sk-test', model: 'm' } as any,
      { prompt: 'hi', maxTokens: 5 },
    );
    expect(res.ok).toBe(false);
    expect(res.error).toContain('URL no permitida');
    expect(calls).toHaveLength(0);
  });

  it('does not follow a 302 from a public endpoint', async () => {
    process.env.NODE_ENV = 'development';
    const calls = mockFetch(() => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }));
    const res = await mod.callByokProvider(
      { provider: 'openrouter', baseUrl: 'https://8.8.8.8/api/v1', apiKey: 'sk-test', model: 'm' } as any,
      { prompt: 'hi', maxTokens: 5 },
    );
    expect(res.ok).toBe(false);
    expect(res.status).toBe(302);
    expect(calls).toHaveLength(1);
    expect(calls[0].init.redirect).toBe('manual');
  });
});
