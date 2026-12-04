/**
 * llm-groq.test.ts - Groq Cloud como proveedor LLM del catálogo.
 *
 * Cubre:
 *   - render del proveedor en GET /admin/settings/llm (option "Groq (gratis,
 *     ultrarrápido)", docUrl oficial, modelos verificados en el payload
 *     data-providers, sin onclick inline);
 *   - guardado de una config groq vía POST /admin/settings/save (el enum de
 *     llmConfigSchema acepta 'groq') y test de conexión de la config guardada
 *     con endpoint vacío (usa el default del catálogo https://api.groq.com/openai/v1);
 *   - probe del wizard LLM (POST /admin/settings/test-llm) con provider groq y
 *     fetch mockeado (assert del body capturado);
 *   - env var GROQ_API_KEY como fallback de API key (patrón OPENROUTER_API_KEY);
 *   - Groq NO tiene embeddings: generateEmbedding con una config groq activa no
 *     llama a ningún fetch y cae al keyword fallback local.
 *
 * Los modelos del catálogo se verificaron el 2026-11-12 contra
 * https://console.groq.com/docs/models (los IDs llama-3.3-70b-versatile y
 * llama-3.1-8b-instant pasaron a Enterprise-only el 2026-08-16).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, mock } from 'bun:test';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const OWNER = `llmgroq-owner-${RUN}`;
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1';
const GROQ_MODEL = 'openai/gpt-oss-120b';

let app: any;
let db: any;
let ownerSession = '', ownerCsrf = '';
let savedConfigId = 0;
let createLlmConfig: any, deleteLlmConfig: any, updateLlmConfig: any, getActiveLlmConfigs: any;
let testLlmConfig: any, generateEmbedding: any;
let config: any;

/** Calls captured by the mocked fetch: {url, authorization, body}. */
let fetchCalls: Array<{ url: string; authorization: string | null; body: any }> = [];
const originalFetch = global.fetch;

function mockFetch() {
  global.fetch = (async (url: any, init?: any) => {
    const headers = new Headers(init?.headers);
    fetchCalls.push({
      url: String(url),
      authorization: headers.get('authorization'),
      body: init?.body ? JSON.parse(init.body) : undefined,
    });
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'OK' } }], model: GROQ_MODEL }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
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

beforeAll(async () => {
  process.env.PORT = '0';
  const { resetRateLimits } = await import('./security');
  resetRateLimits();
  // Robustez cross-file: varios archivos registran mock.module('./llm') y
  // mock.module('./embeddings') globales en el worker que su afterAll no
  // revierte del todo, y el './index' cacheado hereda esos bindings. Este
  // test necesita las funciones REALES de llm/embeddings (las rutas
  // test-llm/test de la app llaman a testLlmConfig), así que repuntamos
  // './llm' al módulo real (query para esquivar el mock; la factory debe
  // devolver un objeto plano) y montamos una app fresca que lo importe.
  const llmReal = await import(`./llm?llm-groq=${Date.now()}`);
  mock.module('./llm', () => ({ ...llmReal }));
  app = (await import(`./index?llm-groq=${Date.now()}`)).app;
  const dbMod = await import('./db');
  db = dbMod.db;
  createLlmConfig = dbMod.createLlmConfig;
  deleteLlmConfig = dbMod.deleteLlmConfig;
  updateLlmConfig = dbMod.updateLlmConfig;
  getActiveLlmConfigs = dbMod.getActiveLlmConfigs;
  testLlmConfig = llmReal.testLlmConfig;
  generateEmbedding = (await import(`./embeddings?llm-groq=${Date.now()}`)).generateEmbedding;
  config = (await import('./config')).config;

  const { createUser, createSession } = await import('./auth');
  const { getRoleByName, getPermissionByName } = await import('./rbac');

  // Owner de la instalación (tenant NULL), mismo criterio que llm-owner-gating.
  db.prepare("INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES (?, 'hash', ?, 'admin', NULL) ON CONFLICT(username) DO NOTHING").run(OWNER, TOTP);
  const owner = db.prepare('SELECT * FROM users WHERE username = ?').get(OWNER) as any;
  const adminRole = getRoleByName('admin');
  if (adminRole) {
    db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)').run(owner.id, adminRole.id);
  }
  db.prepare("INSERT INTO permissions (name, description, resource, action) VALUES ('llm.edit', 'Gestionar configuraciones LLM', 'llm', 'edit') ON CONFLICT(name) DO NOTHING").run();
  const perm = getPermissionByName('llm.edit');
  if (adminRole && perm) {
    db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(adminRole.id, perm.id);
  }
  const session = await createSession(owner);
  ownerSession = session.session; ownerCsrf = session.csrf;

  // Aislar el cascade: desactivar configs sembradas y dejar solo la groq del test.
  for (const cfg of getActiveLlmConfigs()) {
    updateLlmConfig(cfg.id, { isActive: false });
  }
  const cfg = createLlmConfig('groq', `Groq test ${RUN}`, GROQ_MODEL, GROQ_ENDPOINT, 'gsk_test_key');
  savedConfigId = cfg.id;
});

afterAll(() => {
  restoreFetch();
  if (savedConfigId) deleteLlmConfig(savedConfigId);
  db.prepare('DELETE FROM user_roles WHERE user_id = (SELECT id FROM users WHERE username = ?)').run(OWNER);
  db.prepare('DELETE FROM users WHERE username = ?').run(OWNER);
});

beforeEach(() => {
  fetchCalls = [];
  mockFetch();
});

afterEach(() => {
  restoreFetch();
});

describe('Groq en el catálogo de proveedores LLM', () => {
  it('GET /admin/settings/llm renderiza el proveedor con su docUrl y modelos, sin onclick inline', async () => {
    const res = await req('GET', '/admin/settings/llm');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Groq (gratis, ultrarrápido)');
    expect(html).toContain('https://console.groq.com/keys');
    // data-providers lleva los modelos verificados al navegador.
    expect(html).toContain('openai/gpt-oss-120b');
    expect(html).toContain('openai/gpt-oss-20b');
    // Ley de la casa: cero handlers inline.
    expect(html).not.toContain('onclick=');
    expect(html).not.toContain('onchange=');
  });

  it('POST /admin/settings/save persiste una config groq (el enum acepta el provider)', async () => {
    const params = new URLSearchParams();
    params.set('provider', 'groq');
    params.set('name', `Groq save ${RUN}`);
    params.set('model', GROQ_MODEL);
    params.set('api_key', 'gsk_save_test');
    params.set('temperature', '0.7');
    params.set('max_tokens', '2000');
    params.set('is_active', 'on');
    const res = await req('POST', '/admin/settings/save', params.toString(), 'application/x-www-form-urlencoded');
    expect(res.status).toBe(302);
    const row = db.prepare("SELECT * FROM llm_configs WHERE name = ? AND provider = 'groq'").get(`Groq save ${RUN}`) as any;
    expect(row).toBeTruthy();
    expect(row.model).toBe(GROQ_MODEL);
    db.prepare('DELETE FROM llm_configs WHERE id = ?').run(row.id);
  });

  it('POST /admin/settings/test-llm (probe del wizard) funciona con Groq y manda el body OpenAI-compatible', async () => {
    const res = await req('POST', '/admin/settings/test-llm', JSON.stringify({
      provider: 'groq', endpoint: GROQ_ENDPOINT, api_key: 'gsk_probe', model: GROQ_MODEL,
    }), 'application/json');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(fetchCalls.length).toBe(1);
    const call = fetchCalls[0];
    expect(call.url).toBe(`${GROQ_ENDPOINT}/chat/completions`);
    expect(call.authorization).toBe('Bearer gsk_probe');
    expect(call.body.model).toBe(GROQ_MODEL);
    expect(call.body.max_tokens).toBe(10);
    // Sin response_format cuando no hay schema (Groq es estricto con campos desconocidos).
    expect(call.body.response_format).toBeUndefined();
  });

  it('testLlmConfig con endpoint vacío usa el default del catálogo (https://api.groq.com/openai/v1)', async () => {
    const result = await testLlmConfig({ provider: 'groq', endpoint: '', api_key: 'gsk_x', model: GROQ_MODEL });
    expect(result.success).toBe(true);
    expect(fetchCalls[0].url).toBe(`${GROQ_ENDPOINT}/chat/completions`);
  });

  it('GROQ_API_KEY (config.groq.apiKey) es el fallback de API key para configs groq sin clave', async () => {
    const previous = config.groq.apiKey;
    config.groq.apiKey = 'gsk_desde_env';
    try {
      const result = await testLlmConfig({ provider: 'groq', endpoint: GROQ_ENDPOINT, api_key: null, model: GROQ_MODEL });
      expect(result.success).toBe(true);
      expect(fetchCalls[0].authorization).toBe('Bearer gsk_desde_env');
    } finally {
      config.groq.apiKey = previous;
    }
  });

  it('test de conexión de la config guardada (POST /admin/settings/test/:id) pasa por el default de Groq', async () => {
    // Endpoint vacío en la DB: el test debe resolver el default del catálogo.
    db.prepare('UPDATE llm_configs SET endpoint = NULL WHERE id = ?').run(savedConfigId);
    const res = await req('POST', `/admin/settings/test/${savedConfigId}`, new FormData());
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Conexión OK');
    expect(fetchCalls[0].url).toBe(`${GROQ_ENDPOINT}/chat/completions`);
  });

  it('Groq no tiene embeddings: generateEmbedding con solo config groq no hace fetch y cae al keyword fallback', async () => {
    const result = await generateEmbedding('servicios de conectividad para empresas');
    expect(fetchCalls.length).toBe(0);
    expect(result.success).toBe(true);
    expect(result.provider).toBe('keyword-fallback');
  });
});
