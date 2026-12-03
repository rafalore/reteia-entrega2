/**
 * ai-writers.test.ts - Unit tests for the AI writer connectors (CW-22)
 *
 * Covers:
 *   - Settings roundtrip through app_settings with the API key encrypted at
 *     rest (and the mask placeholder never overwriting the stored key).
 *   - Feature flags OFF by default.
 *   - Spanish error mapping for 401/403/404/429/5xx and network timeouts.
 *   - Tolerant text extraction (firstText) across provider payload shapes.
 *   - API-mode generation for Writesonic, Copy.ai, Rytr and Simplified with
 *     fetch mocked (no real network calls ever happen here).
 *   - Manual mode for GrowthBar / ParagraphAI / Anyword (prompt package).
 *   - Pending-draft creation (HITL) from generated or pasted text.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

import { db, getAppSetting, createManualDraft } from './db';
import {
  AI_WRITERS,
  AI_WRITER_IDS,
  getAiWriterSettings,
  setAiWriterSettings,
  isAiWriterEnabled,
  generateWithAiWriter,
  testAiWriterConnection,
  createDraftFromAiWriter,
  buildManualPromptPackage,
  firstText,
  spanishHttpError,
  type AiWriterInput,
} from './ai-writers';

/**
 * Ensures the encryption key used by settings storage is set before any tests run.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
});

const BRIEF: AiWriterInput = {
  topic: 'Fibra óptica para empresas',
  description: 'Beneficios de la fibra dedicada para pymes',
  tone: 'profesional',
  keywords: 'fibra óptica, empresas',
};

/** Minimal JSON response helper. */
function jsonResponse(body: any, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** Replace globalThis.fetch with a URL-routed mock. Returns the captured calls. */
function mockFetch(routes: Array<{ match: string | RegExp; respond: (url: string, init?: any) => Response | Promise<Response> }>) {
  const calls: Array<{ url: string; init?: any }> = [];
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    calls.push({ url: u, init });
    for (const r of routes) {
      const hit = typeof r.match === 'string' ? u.includes(r.match) : r.match.test(u);
      if (hit) return r.respond(u, init);
    }
    throw new Error(`Unexpected fetch in test: ${u}`);
  }) as any;
  return calls;
}

describe('AI writer connectors (CW-22)', () => {
  let originalFetch: typeof fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    db.prepare("DELETE FROM app_settings WHERE key LIKE 'aiwriter_%'").run();
    db.prepare('DELETE FROM drafts WHERE title LIKE \'%AI writer test%\'').run();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe('settings', () => {
    it('todos los conectores están desactivados por defecto', () => {
      for (const id of AI_WRITER_IDS) {
        expect(isAiWriterEnabled(id)).toBe(false);
      }
    });

    it('guarda y lee settings con la API key cifrada en app_settings', () => {
      setAiWriterSettings('writesonic', { enabled: true, apiKey: 'ws-secret-key', contentType: 'article-writer' });
      const s = getAiWriterSettings('writesonic');
      expect(s.enabled).toBe(true);
      expect(s.apiKey).toBe('ws-secret-key');
      expect(s.contentType).toBe('article-writer');
      // The stored value must be encrypted, never the raw key.
      const stored = getAppSetting('aiwriter_writesonic_api_key');
      expect(stored).toBeDefined();
      expect(stored).not.toBe('ws-secret-key');
      expect(stored).not.toContain('ws-secret');
    });

    it('la máscara y el vacío no pisan la key guardada', () => {
      setAiWriterSettings('rytr', { enabled: true, apiKey: 'rytr-real-key' });
      setAiWriterSettings('rytr', { apiKey: '••••••••' });
      expect(getAiWriterSettings('rytr').apiKey).toBe('rytr-real-key');
      setAiWriterSettings('rytr', { apiKey: '' });
      expect(getAiWriterSettings('rytr').apiKey).toBe('rytr-real-key');
    });

    it('usa defaults por conector (contentType/template)', () => {
      expect(getAiWriterSettings('writesonic').contentType).toBe('paragraph-writer');
      expect(getAiWriterSettings('simplified').template).toBe('article-writer');
      expect(getAiWriterSettings('copyai').workflowId).toBe('');
    });
  });

  describe('errores en español y extracción de texto', () => {
    it('spanishHttpError cubre 401/403/429/5xx con instrucciones', () => {
      expect(spanishHttpError('Writesonic', 401)).toContain('401');
      expect(spanishHttpError('Writesonic', 401)).toContain('API key');
      expect(spanishHttpError('Copy.ai', 403)).toContain('403');
      const tooMany = spanishHttpError('Rytr', 429, 30);
      expect(tooMany).toContain('429');
      expect(tooMany).toContain('30');
      expect(spanishHttpError('Simplified', 500)).toContain('500');
      expect(spanishHttpError('X', 418)).toContain('418');
    });

    it('firstText extrae texto de distintas formas de payload', () => {
      expect(firstText([{ text: 'hola' }])).toBe('hola');
      expect(firstText({ data: [{ generated_text: 'mundo' }] })).toBe('mundo');
      expect(firstText({ data: { outputs: { text: 'salida' } } })).toBe('salida');
      expect(firstText({ results: ['directo'] })).toBe('directo');
      expect(firstText({})).toBe('');
      expect(firstText(null)).toBe('');
    });

    it('buildManualPromptPackage incluye tema, tono y keywords', () => {
      const pkg = buildManualPromptPackage(AI_WRITERS.growthbar, BRIEF);
      expect(pkg.title).toBe(BRIEF.topic);
      expect(pkg.prompt).toContain(BRIEF.topic);
      expect(pkg.prompt).toContain(BRIEF.description);
      expect(pkg.prompt).toContain('profesional');
      expect(pkg.prompt).toContain('fibra óptica, empresas');
      expect(pkg.instructions.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('generación (fetch mockeado)', () => {
    it('conector desactivado → error que dice cómo activarlo', async () => {
      const result = await generateWithAiWriter('writesonic', BRIEF);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('desactivado');
    });

    it('conector API sin API key → pide la key', async () => {
      setAiWriterSettings('writesonic', { enabled: true });
      const result = await generateWithAiWriter('writesonic', BRIEF);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('API key');
    });

    it('Writesonic exitoso devuelve el texto generado', async () => {
      setAiWriterSettings('writesonic', { enabled: true, apiKey: 'k' });
      const calls = mockFetch([
        { match: 'api.writesonic.com', respond: () => jsonResponse([{ text: 'Texto de prueba WS' }]) },
      ]);
      const result = await generateWithAiWriter('writesonic', BRIEF);
      expect(result.ok).toBe(true);
      expect(result.content).toBe('Texto de prueba WS');
      expect(calls[0].init.headers['X-API-KEY']).toBe('k');
      expect(String(calls[0].url)).toContain('/v2/business/content/paragraph-writer');
    });

    it('Writesonic 401 → mensaje en español sobre la API key', async () => {
      setAiWriterSettings('writesonic', { enabled: true, apiKey: 'k' });
      mockFetch([{ match: 'api.writesonic.com', respond: () => jsonResponse({ error: 'unauthorized' }, 401) }]);
      const result = await generateWithAiWriter('writesonic', BRIEF);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('401');
      expect(result.error).toContain('API key');
    });

    it('Writesonic 429 respeta retry-after', async () => {
      setAiWriterSettings('writesonic', { enabled: true, apiKey: 'k' });
      mockFetch([{ match: 'api.writesonic.com', respond: () => jsonResponse({}, 429, { 'retry-after': '45' }) }]);
      const result = await generateWithAiWriter('writesonic', BRIEF);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('429');
      expect(result.error).toContain('45');
    });

    it('Copy.ai ejecuta el workflow y hace polling hasta completar', async () => {
      setAiWriterSettings('copyai', { enabled: true, apiKey: 'k', workflowId: 'WFCG-123' });
      const calls = mockFetch([
        { match: /workflow\/WFCG-123\/run$/, respond: () => jsonResponse({ id: 'run-1' }) },
        { match: /run\/run-1$/, respond: () => jsonResponse({ status: 'completed', data: { outputs: { text: 'Texto copy.ai' } } }) },
      ]);
      const result = await generateWithAiWriter('copyai', BRIEF);
      expect(result.ok).toBe(true);
      expect(result.content).toBe('Texto copy.ai');
      expect(calls[0].init.method).toBe('POST');
      expect(calls[0].init.headers['x-copy-ai-api-key']).toBe('k');
    }, 15000);

    it('Copy.ai sin Workflow ID → error que explica dónde conseguirlo', async () => {
      setAiWriterSettings('copyai', { enabled: true, apiKey: 'k' });
      const result = await generateWithAiWriter('copyai', BRIEF);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('Workflow ID');
    });

    it('Copy.ai 403 en el POST → mensaje de plan/créditos', async () => {
      setAiWriterSettings('copyai', { enabled: true, apiKey: 'k', workflowId: 'WFCG-123' });
      mockFetch([{ match: /workflow\/WFCG-123\/run$/, respond: () => jsonResponse({}, 403) }]);
      const result = await generateWithAiWriter('copyai', BRIEF);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('403');
    });

    it('Rytr resuelve idioma/tono/caso de uso y genera (header Authentication)', async () => {
      setAiWriterSettings('rytr', { enabled: true, apiKey: 'rk' });
      const calls = mockFetch([
        { match: '/v1/languages', respond: () => jsonResponse([{ id: '607997f4ace436000c8a05c9', name: 'Español' }]) },
        { match: '/v1/tones', respond: () => jsonResponse([{ id: 't1', name: 'Convincing' }]) },
        { match: '/v1/use-cases', respond: () => jsonResponse([{ id: 'uc1', name: 'Blog', contextInputs: [{ keyLabel: 'TEXT' }] }]) },
        { match: '/v1/ryte', respond: () => jsonResponse({ data: [{ text: 'Texto rytr' }] }) },
      ]);
      const result = await generateWithAiWriter('rytr', BRIEF);
      expect(result.ok).toBe(true);
      expect(result.content).toBe('Texto rytr');
      const ryteCall = calls.find(c => c.url.includes('/v1/ryte'))!;
      expect(ryteCall.init.headers.Authentication).toBe('Bearer rk');
      const body = JSON.parse(ryteCall.init.body);
      expect(body.languageId).toBe('607997f4ace436000c8a05c9');
      expect(body.variations).toBe(1);
    });

    it('Rytr 401 al listar idiomas → error mapeado', async () => {
      setAiWriterSettings('rytr', { enabled: true, apiKey: 'bad' });
      mockFetch([{ match: 'app.rytr.me', respond: () => jsonResponse({}, 401) }]);
      const result = await generateWithAiWriter('rytr', BRIEF);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('401');
    });

    it('Simplified exitoso con plantilla article-writer', async () => {
      setAiWriterSettings('simplified', { enabled: true, apiKey: 'sk', template: 'article-writer' });
      const calls = mockFetch([
        { match: 'api.simplified.com', respond: () => jsonResponse({ results: [{ content: 'Texto simplified' }] }) },
      ]);
      const result = await generateWithAiWriter('simplified', BRIEF);
      expect(result.ok).toBe(true);
      expect(result.content).toBe('Texto simplified');
      expect(calls[0].init.headers.Authorization).toBe('Api-Key sk');
      const body = JSON.parse(calls[0].init.body);
      expect(body.payload.topic_of_the_article).toBe(BRIEF.topic);
      expect(body.output_language).toBe('es');
    });

    it('Simplified 403 → mensaje de plan/créditos', async () => {
      setAiWriterSettings('simplified', { enabled: true, apiKey: 'sk' });
      mockFetch([{ match: 'api.simplified.com', respond: () => jsonResponse({}, 403) }]);
      const result = await generateWithAiWriter('simplified', BRIEF);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('403');
    });

    it('timeout de red → mensaje que menciona timeout', async () => {
      setAiWriterSettings('writesonic', { enabled: true, apiKey: 'k' });
      globalThis.fetch = (async () => {
        throw Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' });
      }) as any;
      const result = await generateWithAiWriter('writesonic', BRIEF);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('timeout');
    });

    it('modo manual devuelve el prompt empaquetado (GrowthBar/ParagraphAI/Anyword)', async () => {
      for (const id of ['growthbar', 'paragraphai', 'anyword'] as const) {
        setAiWriterSettings(id, { enabled: true });
        const result = await generateWithAiWriter(id, BRIEF);
        expect(result.ok).toBe(true);
        expect(result.manual).toBeDefined();
        expect(result.manual!.prompt).toContain(BRIEF.topic);
      }
    });

    it('modo manual con conector desactivado → error', async () => {
      const result = await generateWithAiWriter('growthbar', BRIEF);
      expect(result.ok).toBe(false);
    });
  });

  describe('borradores pendientes (HITL)', () => {
    it('createDraftFromAiWriter crea un borrador status pending', () => {
      const draft = createDraftFromAiWriter('AI writer test título', 'Contenido generado');
      expect(draft.id).toBeGreaterThan(0);
      expect(draft.status).toBe('pending');
      expect(draft.title).toBe('AI writer test título');
    });

    it('createDraftFromAiWriter rechaza contenido vacío', () => {
      expect(() => createDraftFromAiWriter('t', '   ')).toThrow();
    });

    it('los borradores manuales del composer también quedan pending', () => {
      const draft = createManualDraft({ title: 'AI writer test manual', content: 'x', content_type: 'post', status: 'pending' });
      expect(draft.status).toBe('pending');
    });
  });

  describe('prueba de conexión', () => {
    it('manual siempre OK sin llamadas de red', async () => {
      const result = await testAiWriterConnection('growthbar');
      expect(result.success).toBe(true);
      expect(result.detail).toContain('Modo manual');
    });

    it('API desactivado → pide activar primero', async () => {
      const result = await testAiWriterConnection('writesonic');
      expect(result.success).toBe(false);
      expect(result.error).toContain('desactivado');
    });

    it('Rytr prueba /usage con la key', async () => {
      setAiWriterSettings('rytr', { enabled: true, apiKey: 'rk' });
      const calls = mockFetch([
        { match: '/v1/usage', respond: () => jsonResponse({ used: 100, limit: 10000 }) },
      ]);
      const result = await testAiWriterConnection('rytr');
      expect(result.success).toBe(true);
      expect(calls[0].init.headers.Authentication).toBe('Bearer rk');
    });

    it('Copy.ai valida workflow + key contra la API', async () => {
      setAiWriterSettings('copyai', { enabled: true, apiKey: 'k', workflowId: 'WFCG-9' });
      mockFetch([{ match: /workflow\/WFCG-9\/run$/, respond: () => jsonResponse({ runs: [] }) }]);
      const result = await testAiWriterConnection('copyai');
      expect(result.success).toBe(true);
    });

    it('Writesonic/Simplified sin endpoint de consulta: validación local', async () => {
      setAiWriterSettings('writesonic', { enabled: true, apiKey: 'k' });
      const result = await testAiWriterConnection('writesonic');
      expect(result.success).toBe(true);
      expect(result.detail).toContain('verifica al generar');
    });
  });
});
