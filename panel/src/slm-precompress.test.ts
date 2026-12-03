/**
 * slm-precompress.test.ts - Pre-compresión de contexto con SLM local
 * (feature flag `slm_precompress`, módulo default-OFF del grupo IA).
 *
 * Cubre:
 *   - flag OFF → comportamiento idéntico al actual (golden): la función
 *     devuelve el contexto original sin llamar a nadie;
 *   - flag ON → el contexto se comprime con Ollama (instrucción determinista:
 *     temperatura 0, max_tokens 250) y se devuelve la síntesis;
 *   - Ollama caído (fetch rechaza) → fallback silencioso al contexto original,
 *     sin error visible;
 *   - contexto vacío o chico (< 600 chars) → no se llama a Ollama;
 *   - resolución del proveedor local: config activa de Ollama primero,
 *     defaults de config.ollama si no hay;
 *   - aislamiento por tenant: override global ON + override de tenant OFF →
 *     ese tenant no comprime; otro tenant hereda el global ON;
 *   - E2E del composer: POST /admin/generate con el flag ON → el body que
 *     recibe el proveedor principal (groq, fetch mockeado) contiene la
 *     síntesis y NO el contexto crudo; con el flag OFF (golden) contiene el
 *     contexto crudo y Ollama no recibe llamadas.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, mock } from 'bun:test';

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const OWNER = `slmpc-owner-${RUN}`;
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1';
const GROQ_MODEL = 'openai/gpt-oss-120b';
const RAW_MARKER = `MARCADOR-CRUDO-${RUN}`;
const SYNTHESIS_MARKER = `SINTESIS-MARCADOR-${RUN}`;
const TENANT_OFF = `slmpc-t-off-${RUN}`;
const TENANT_ON = `slmpc-t-on-${RUN}`;

let app: any;
let db: any;
let ownerSession = '', ownerCsrf = '';
let groqConfigId = 0;
let createLlmConfig: any, deleteLlmConfig: any, updateLlmConfig: any, getActiveLlmConfigs: any;
let setFeatureOverride: any, deleteFeatureOverride: any;
let precompressContextWithSlm: any, SLM_PRECOMPRESS_FEATURE: string;
let runWithTenantScope: any;
let config: any;
let saveSiteContext: any;

/** Contexto crudo de prueba: supera el mínimo de 600 chars para comprimir. */
const BIG_CONTEXT = `${RAW_MARKER} Servicios de conectividad, soporte técnico y soluciones de red para empresas. `.repeat(12);

/** Calls captured by the mocked fetch: {url, body}. */
let fetchCalls: Array<{ url: string; body: any }> = [];
let ollamaDown = false;
const originalFetch = global.fetch;

function chatResponse(text: string, model?: string) {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: text } }], ...(model ? { model } : {}) }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function mockFetch() {
  global.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    fetchCalls.push({ url: u, body: init?.body ? JSON.parse(init.body) : undefined });
    if (u.includes('api.groq.com')) return chatResponse('Post generado de prueba', GROQ_MODEL);
    if (u.includes('/v1/chat/completions')) {
      if (ollamaDown) throw new Error('connect ECONNREFUSED (ollama apagado)');
      return chatResponse(`${SYNTHESIS_MARKER} empresa de conectividad con planes para empresas.`);
    }
    throw new Error(`fetch inesperado en test: ${u}`);
  }) as any;
}

function restoreFetch() {
  global.fetch = originalFetch;
}

function req(method: string, path: string, body?: BodyInit, contentType?: string) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${ownerSession}; csrf_token=${ownerCsrf}`,
      'x-csrf-token': ownerCsrf,
      ...(contentType ? { 'Content-Type': contentType } : {}),
    },
    body,
  }));
}

function composerBody(): string {
  const params = new URLSearchParams();
  params.set('topic', 'Nuevo servicio de conectividad empresarial');
  params.set('format', 'post');
  params.set('tone', 'profesional');
  params.set('keywords', 'conectividad, redes');
  params.set('target', 'empresas');
  params.set('networks', 'twitter');
  return params.toString();
}

beforeAll(async () => {
  process.env.PORT = '0';
  // Hermetic: guard config pinned off (a fresh test DB has the guard ON and no Ollama reachable).
  { const g = await import('./guardrails'); __guardPrev = g.getGuardrailConfig(); g.saveGuardrailConfig({ ...__guardPrev, enabled: false }); }
  const { resetRateLimits } = await import('./security');
  resetRateLimits();
  // Robustez cross-file: admin-generate-prompt.test.ts y content-studio.test.ts
  // registran un mock.module('./llm') global en el worker que su afterAll no
  // revierte del todo, y el './index' cacheado hereda ese generateContent
  // stubbeado. Este archivo necesita el generateContent REAL (con fetch
  // mockeado a nivel global), así que repuntamos './llm' al módulo real (con
  // query para esquivar el mock; la factory debe devolver un objeto plano, un
  // namespace no pisa el mock anterior) y montamos una app fresca que lo importe.
  const llmReal = await import(`./llm?slm-real=${Date.now()}`);
  mock.module('./llm', () => ({ ...llmReal }));
  app = (await import(`./index?slm=${Date.now()}`)).app;
  const dbMod = await import('./db');
  db = dbMod.db;
  createLlmConfig = dbMod.createLlmConfig;
  deleteLlmConfig = dbMod.deleteLlmConfig;
  updateLlmConfig = dbMod.updateLlmConfig;
  getActiveLlmConfigs = dbMod.getActiveLlmConfigs;
  setFeatureOverride = dbMod.setFeatureOverride;
  deleteFeatureOverride = dbMod.deleteFeatureOverride;
  precompressContextWithSlm = llmReal.precompressContextWithSlm;
  SLM_PRECOMPRESS_FEATURE = llmReal.SLM_PRECOMPRESS_FEATURE;
  runWithTenantScope = (await import('./tenant')).runWithTenantScope;
  config = (await import('./config')).config;
  saveSiteContext = (await import('./rag')).saveSiteContext;

  const { createSession } = await import('./auth');
  const { getRoleByName } = await import('./rbac');

  // Owner de la instalación (tenant NULL), mismo criterio que llm-owner-gating.
  db.prepare("INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES (?, 'hash', ?, 'admin', NULL) ON CONFLICT(username) DO NOTHING").run(OWNER, TOTP);
  const owner = db.prepare('SELECT * FROM users WHERE username = ?').get(OWNER) as any;
  const adminRole = getRoleByName('admin');
  if (adminRole) {
    db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)').run(owner.id, adminRole.id);
  }
  const session = await createSession(owner);
  ownerSession = session.session; ownerCsrf = session.csrf;

  // Aislar el cascade: desactivar configs sembradas y dejar solo la groq del test.
  for (const cfg of getActiveLlmConfigs()) {
    updateLlmConfig(cfg.id, { isActive: false });
  }
  const cfg = createLlmConfig('groq', `Groq slmpc ${RUN}`, GROQ_MODEL, GROQ_ENDPOINT, 'gsk_test_key');
  groqConfigId = cfg.id;

  // Contexto RAG crudo sembrado (la búsqueda semántica queda vacía y cae al
  // fallback de texto completo, sin llamadas de embeddings).
  saveSiteContext(`https://ejemplo.test/servicios-${RUN}`, 'Servicios', BIG_CONTEXT);
});

afterAll(() => {
  restoreFetch();
  deleteFeatureOverride(SLM_PRECOMPRESS_FEATURE);
  deleteFeatureOverride(SLM_PRECOMPRESS_FEATURE, TENANT_OFF);
  if (groqConfigId) deleteLlmConfig(groqConfigId);
  db.prepare('DELETE FROM site_context WHERE source = ?').run(`https://ejemplo.test/servicios-${RUN}`);
  db.prepare('DELETE FROM drafts WHERE title LIKE ?').run('%Post generado de prueba%');
  db.prepare('DELETE FROM user_roles WHERE user_id = (SELECT id FROM users WHERE username = ?)').run(OWNER);
  db.prepare('DELETE FROM users WHERE username = ?').run(OWNER);
});

beforeEach(() => {
  fetchCalls = [];
  ollamaDown = false;
  mockFetch();
});

afterEach(() => {
  restoreFetch();
  deleteFeatureOverride(SLM_PRECOMPRESS_FEATURE);
  deleteFeatureOverride(SLM_PRECOMPRESS_FEATURE, TENANT_OFF);
  deleteFeatureOverride(SLM_PRECOMPRESS_FEATURE, TENANT_ON);
});

describe('precompressContextWithSlm (unit)', () => {
  it('flag OFF (sin override): golden — devuelve el contexto original sin llamar a nadie', async () => {
    deleteFeatureOverride(SLM_PRECOMPRESS_FEATURE);
    const result = await precompressContextWithSlm(BIG_CONTEXT);
    expect(result).toBe(BIG_CONTEXT);
    expect(fetchCalls.length).toBe(0);
  });

  it('flag ON: comprime con Ollama (temp 0, max_tokens 250) y devuelve la síntesis', async () => {
    setFeatureOverride(SLM_PRECOMPRESS_FEATURE, true);
    const result = await precompressContextWithSlm(BIG_CONTEXT);
    expect(result).toContain(SYNTHESIS_MARKER);
    expect(result).not.toContain(RAW_MARKER);
    expect(fetchCalls.length).toBe(1);
    const call = fetchCalls[0];
    // Resolución por defecto: config.ollama (no hay config ollama activa acá).
    expect(call.url.startsWith(config.ollama.url)).toBe(true);
    expect(call.body.model).toBe(config.ollama.model);
    expect(call.body.temperature).toBe(0);
    expect(call.body.max_tokens).toBe(250);
    expect(call.body.messages[1].content).toContain(RAW_MARKER);
  });

  it('flag ON con config activa de Ollama: usa su endpoint y modelo', async () => {
    const ollamaCfg = createLlmConfig('ollama', `Ollama slmpc ${RUN}`, 'comway-fast', 'http://127.0.0.1:11435');
    setFeatureOverride(SLM_PRECOMPRESS_FEATURE, true);
    try {
      const result = await precompressContextWithSlm(BIG_CONTEXT);
      expect(result).toContain(SYNTHESIS_MARKER);
      expect(fetchCalls[0].url).toBe('http://127.0.0.1:11435/v1/chat/completions');
      expect(fetchCalls[0].body.model).toBe('comway-fast');
    } finally {
      deleteLlmConfig(ollamaCfg.id);
    }
  });

  it('Ollama caído: fallback silencioso al contexto original, sin error visible', async () => {
    setFeatureOverride(SLM_PRECOMPRESS_FEATURE, true);
    ollamaDown = true;
    const result = await precompressContextWithSlm(BIG_CONTEXT);
    expect(result).toBe(BIG_CONTEXT);
    expect(fetchCalls.length).toBe(1); // se intentó una vez, falló y siguió
  });

  it('respuesta vacía de Ollama: fallback al contexto original', async () => {
    setFeatureOverride(SLM_PRECOMPRESS_FEATURE, true);
    global.fetch = (async () => chatResponse('   ')) as any;
    const result = await precompressContextWithSlm(BIG_CONTEXT);
    expect(result).toBe(BIG_CONTEXT);
  });

  it('contexto vacío o chico (< 600 chars): no se llama a Ollama ni con el flag ON', async () => {
    setFeatureOverride(SLM_PRECOMPRESS_FEATURE, true);
    expect(await precompressContextWithSlm('')).toBe('');
    expect(await precompressContextWithSlm('contexto corto')).toBe('contexto corto');
    expect(fetchCalls.length).toBe(0);
  });

  it('aislamiento por tenant: override de tenant OFF pisa al global ON; otro tenant hereda el ON', async () => {
    setFeatureOverride(SLM_PRECOMPRESS_FEATURE, true); // global ON
    setFeatureOverride(SLM_PRECOMPRESS_FEATURE, false, TENANT_OFF); // este tenant apagado

    const offResult = await runWithTenantScope(TENANT_OFF, () => precompressContextWithSlm(BIG_CONTEXT));
    expect(offResult).toBe(BIG_CONTEXT);
    const callsAfterOff = fetchCalls.length;

    const onResult = await runWithTenantScope(TENANT_ON, () => precompressContextWithSlm(BIG_CONTEXT));
    expect(onResult).toContain(SYNTHESIS_MARKER);
    expect(fetchCalls.length).toBe(callsAfterOff + 1);
  });
});

describe('composer E2E: el prompt del proveedor principal recibe la síntesis', () => {
  it('flag ON → el body de Groq contiene la síntesis y no el contexto crudo', async () => {
    setFeatureOverride(SLM_PRECOMPRESS_FEATURE, true);
    const res = await req('POST', '/admin/generate', composerBody(), 'application/x-www-form-urlencoded');
    expect(res.status).toBe(302);
    expect(res.headers.get('location') || '').toContain('/admin/review');

    const ollamaCalls = fetchCalls.filter((c) => !c.url.includes('api.groq.com'));
    const groqCalls = fetchCalls.filter((c) => c.url.includes('api.groq.com'));
    expect(ollamaCalls.length).toBe(1);
    expect(groqCalls.length).toBeGreaterThanOrEqual(1);

    // El SLM local recibió el contexto crudo con la instrucción determinista.
    expect(ollamaCalls[0].body.temperature).toBe(0);
    expect(ollamaCalls[0].body.max_tokens).toBe(250);
    expect(ollamaCalls[0].body.messages[1].content).toContain(RAW_MARKER);

    // El proveedor principal recibió solo la síntesis.
    const firstGroqPrompt = groqCalls[0].body.messages[1].content as string;
    expect(firstGroqPrompt).toContain(SYNTHESIS_MARKER);
    expect(firstGroqPrompt).not.toContain(RAW_MARKER);
  });

  it('flag OFF → golden: el body de Groq contiene el contexto crudo y Ollama no recibe llamadas', async () => {
    deleteFeatureOverride(SLM_PRECOMPRESS_FEATURE);
    const res = await req('POST', '/admin/generate', composerBody(), 'application/x-www-form-urlencoded');
    expect(res.status).toBe(302);

    const ollamaCalls = fetchCalls.filter((c) => !c.url.includes('api.groq.com'));
    const groqCalls = fetchCalls.filter((c) => c.url.includes('api.groq.com'));
    expect(ollamaCalls.length).toBe(0);
    expect(groqCalls.length).toBeGreaterThanOrEqual(1);
    const firstGroqPrompt = groqCalls[0].body.messages[1].content as string;
    expect(firstGroqPrompt).toContain(RAW_MARKER);
    expect(firstGroqPrompt).not.toContain(SYNTHESIS_MARKER);
  });
});

// Restore the guard config pinned off above.
let __guardPrev: any = null;
afterAll(async () => { if (__guardPrev) { const g = await import('./guardrails'); g.saveGuardrailConfig(__guardPrev); } });
