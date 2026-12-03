// Tests for the /admin/ai UI routes (auth gating, save endpoints, wizard).
// Runs against a Hono app built the same way as src/server.ts buildApp().
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { config, buildLlmChain } from './config';
import { closeDb } from './db';
import { setEnvAndPersist } from './envfile';
import { registerAdminAuthRoutes } from './admin-auth';
import { registerAdminUiRoutes, __setRestartForTest } from './admin-ui';
import { __setFetchForTest } from './provider-test';
import { __setEmbedFnForTest } from './embeddings';
import { __setFetchForTest as __setDocFetchForTest } from './documents';
import {
  QUICK_ANSWERS_FILE,
  __clearQuickAnswersCacheForTest,
  matchQuickAnswer,
  readQuickAnswersMd,
} from './quickanswers';

let tmpDir: string;
let envFile: string;
let oldEnvFile: string | undefined;
let oldToken: string | undefined;
let oldAdminUser: string | undefined;
let oldAdminPassword: string | undefined;
let oldDbPath: string | undefined;
let envSnapshot: Record<string, string | undefined>;
let app: Hono;
let restartCalls: string[];

const TOKEN = 'ui-test-token';
const ADMIN_USER = 'ui-admin@test.local';
const ADMIN_PASSWORD = 'ui-pass-123';

function extractCsrf(html: string): string {
  const m = html.match(/name="csrf" value="([^"]+)"/);
  if (!m) throw new Error('no csrf nonce in form');
  return m[1];
}

async function getPage(pathAndQuery: string, cookie: string): Promise<string> {
  const res = await app.request(pathAndQuery, { headers: { cookie } });
  expect(res.status).toBe(200);
  return res.text();
}

// POST a form and follow the redirect, returning the final page HTML.
async function postForm(url: string, cookie: string, fields: Record<string, string>): Promise<string> {
  const res = await app.request(url, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
  expect(res.status).toBe(302);
  const location = res.headers.get('location');
  if (!location) throw new Error('no redirect location');
  return getPage(location, cookie);
}

// Log in with the admin token and return the session cookie header value.
async function doLogin(): Promise<string> {
  const res = await app.request('/admin/login', { method: 'GET' });
  const html = await res.text();
  const res2 = await app.request('/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf: extractCsrf(html), user: ADMIN_USER, password: ADMIN_PASSWORD }).toString(),
  });
  expect(res2.status).toBe(302);
  const setCookie = res2.headers.get('set-cookie');
  if (!setCookie) throw new Error('no set-cookie');
  return setCookie.split(';')[0]; // cw_admin=<uuid>
}

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-admin-ui-'));
  envFile = path.join(tmpDir, '.env');
  oldEnvFile = process.env.ASSISTANT_ENV_FILE;
  oldToken = config.adminToken;
  oldAdminUser = config.adminUser;
  oldAdminPassword = config.adminPassword;
  oldDbPath = config.databasePath;
  process.env.ASSISTANT_ENV_FILE = envFile;
  // config fields are read at call time; point the DB at a fresh temp file
  // (bun test auto-loads the real .env, so the defaults are NOT isolated).
  (config as unknown as { databasePath: string }).databasePath = path.join(tmpDir, 'test.db');
  (config as unknown as { adminToken: string }).adminToken = TOKEN;
  (config as unknown as { adminUser: string }).adminUser = ADMIN_USER;
  (config as unknown as { adminPassword: string }).adminPassword = ADMIN_PASSWORD;
  app = new Hono();
  registerAdminAuthRoutes(app);
  registerAdminUiRoutes(app);
  // Snapshot every ASSISTANT_* var so afterAll can restore the environment
  // exactly (setEnvAndPersist mutates process.env in place).
  envSnapshot = {};
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('ASSISTANT_')) envSnapshot[key] = process.env[key];
  }
});

afterAll(() => {
  __setRestartForTest(undefined);
  __setFetchForTest(undefined);
  if (oldEnvFile === undefined) delete process.env.ASSISTANT_ENV_FILE;
  else process.env.ASSISTANT_ENV_FILE = oldEnvFile;
  (config as unknown as { adminToken: string }).adminToken = oldToken ?? '';
  (config as unknown as { adminUser: string }).adminUser = oldAdminUser ?? 'info@comway.com.ar';
  (config as unknown as { adminPassword: string }).adminPassword = oldAdminPassword ?? '';
  (config as unknown as { databasePath: string }).databasePath = oldDbPath as string;
  for (const key of Object.keys(process.env)) {
    if (!key.startsWith('ASSISTANT_')) continue;
    if (key in envSnapshot) process.env[key] = envSnapshot[key] as string;
    else delete process.env[key];
  }
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(() => {
  restartCalls = [];
  __setRestartForTest(() => {
    restartCalls.push('restart');
  });
});

describe('admin UI auth gating', () => {
  it('redirects /admin/ai to login without a session', async () => {
    const res = await app.request('/admin/ai');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/login');
  });

  it('redirects /admin/wizard to login without a session', async () => {
    const res = await app.request('/admin/wizard');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/login');
  });
});

describe('admin UI tabs', () => {
  let cookie = '';

  beforeAll(async () => {
    cookie = await doLogin();
  });

  it('serves the providers tab with all provider names', async () => {
    const html = await getPage('/admin/ai?tab=providers', cookie);
    for (const name of ['groq', 'siliconflow', 'cerebras', 'gemini', 'openrouter', 'deepseek', 'huggingface', 'ollama']) {
      expect(html).toContain(name);
    }
    expect(html).toContain('Cadena actual');
    expect(html).toContain('Test full chain');
  });

  it('shows nav links for all six tabs and the wizard', async () => {
    const html = await getPage('/admin/ai', cookie);
    expect(html).toContain('tab=providers');
    expect(html).toContain('tab=rag');
    expect(html).toContain('tab=guardrails');
    expect(html).toContain('tab=leads');
    expect(html).toContain('tab=quickanswers');
    expect(html).toContain('tab=landing');
    expect(html).toContain('/admin/wizard');
  });

  it('serves the RAG tab with the empty-index state', async () => {
    const html = await getPage('/admin/ai?tab=rag', cookie);
    expect(html).toContain('Todavía no hay páginas indexadas');
    expect(html).toContain('Re-indexar');
    expect(html).toContain('Umbral anti-alucinación');
  });

  it('serves the RAG tab with the admin-fed sources card', async () => {
    const html = await getPage('/admin/ai?tab=rag', cookie);
    expect(html).toContain('Fuentes adicionales del RAG');
    expect(html).toContain('/admin/api/documents/upload');
    expect(html).toContain('enctype="multipart/form-data"');
    expect(html).toContain('/admin/api/documents/add-url');
    expect(html).toContain('Indexar página web');
    expect(html).toContain('name="file"');
  });

  it('serves the guardrails tab with the master prompt prefilled', async () => {
    const html = await getPage('/admin/ai?tab=guardrails', cookie);
    expect(html).toContain('Master prompt');
    expect(html).toContain('CONTEXTO DEL SITIO');
    expect(html).toContain('Límites por sesión e IP');
  });

  it('serves the leads tab and the landing tab', async () => {
    const leads = await getPage('/admin/ai?tab=leads', cookie);
    expect(leads).toContain('Enviar email de prueba');
    expect(leads).toContain('Destinatarios');
    const landing = await getPage('/admin/ai?tab=landing', cookie);
    expect(landing).toContain('PUBLIC_ASSISTANT_ENABLED');
    expect(landing).toContain('deploy.sh');
  });

  it('serves the quickanswers tab with the markdown prefilled and detected triggers', async () => {
    const html = await getPage('/admin/ai?tab=quickanswers', cookie);
    expect(html).toContain('name="quick_md"');
    expect(html).toContain('Preguntas detectadas');
    expect(html).toContain('¿Qué servicios ofrecen?');
  });
});

describe('admin UI save endpoints', () => {
  let cookie = '';

  beforeAll(async () => {
    cookie = await doLogin();
  });

  it('saves guardrail values to the env file and flashes "Guardado"', async () => {
    const page = await getPage('/admin/ai?tab=guardrails', cookie);
    const html = await postForm('/admin/ai/save', cookie, {
      csrf: extractCsrf(page),
      tab: 'guardrails',
      master_prompt: '',
      session_max_messages: '6',
      ip_rate_count: '20',
    });
    expect(html).toContain('Guardado');
    const text = fs.readFileSync(envFile, 'utf8');
    expect(text).toContain('ASSISTANT_SESSION_MAX_MESSAGES=6');
    expect(text).toContain('ASSISTANT_IP_RATE_LIMIT_COUNT=20');
  });

  it('rejects save without a valid CSRF nonce (403)', async () => {
    const res = await app.request('/admin/ai/save', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: 'bogus', tab: 'guardrails' }).toString(),
    });
    expect(res.status).toBe(403);
  });

  it('ignores unknown fields like admin_token (token never round-trips)', async () => {
    const page = await getPage('/admin/ai?tab=guardrails', cookie);
    await postForm('/admin/ai/save', cookie, {
      csrf: extractCsrf(page),
      tab: 'guardrails',
      admin_token: 'hacker',
      session_max_messages: '8',
    });
    const text = fs.readFileSync(envFile, 'utf8');
    expect(text).not.toContain('hacker');
    expect(text).not.toContain('ASSISTANT_ADMIN_TOKEN');
  });

  it('provider toggle writes the _DISABLED flag and drops the provider from the chain', async () => {
    const page = await getPage('/admin/ai?tab=providers', cookie);
    const html = await postForm('/admin/api/toggle-provider', cookie, {
      csrf: extractCsrf(page),
      provider: 'groq',
      disabled: '1',
    });
    expect(html).toContain('deshabilitado');
    const text = fs.readFileSync(envFile, 'utf8');
    expect(text).toContain('ASSISTANT_LLM_GROQ_DISABLED=true');
    expect(buildLlmChain().some((p) => p.name === 'groq')).toBe(false);
  });

  it('provider test flashes an error on failure instead of crashing', async () => {
    // Force the ping to fail deterministically. Other test files clear the
    // chain env before this one runs, so set a fake key to guarantee
    // resolveProvider() finds a candidate, and stub fetch to reject.
    const oldKey = process.env.ASSISTANT_LLM_GROQ_API_KEY;
    process.env.ASSISTANT_LLM_GROQ_API_KEY = 'sk-fake-test-key';
    __setFetchForTest((async () => {
      throw new Error('network unreachable');
    }) as unknown as typeof fetch);
    try {
      const page = await getPage('/admin/ai?tab=providers', cookie);
      const html = await postForm('/admin/api/test-provider', cookie, {
        csrf: extractCsrf(page),
        provider: 'groq',
      });
      expect(html).toContain('groq: ERROR');
      expect(html).toContain('network unreachable');
      expect(html).not.toContain(TOKEN);
      expect(html).not.toContain('sk-fake-test-key');
    } finally {
      if (oldKey === undefined) delete process.env.ASSISTANT_LLM_GROQ_API_KEY;
      else process.env.ASSISTANT_LLM_GROQ_API_KEY = oldKey;
    }
  });

  it('provider test with an external next falls back to an internal redirect', async () => {
    const page = await getPage('/admin/ai?tab=providers', cookie);
    const res = await app.request('/admin/api/test-provider', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        csrf: extractCsrf(page),
        provider: 'groq',
        next: 'https://evil.example/',
      }).toString(),
    });
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location.startsWith('/admin/')).toBe(true);
    expect(location).not.toContain('evil.example');
  });

  it('save with restart=1 triggers the restart seam before redirecting', async () => {
    const page = await getPage('/admin/ai?tab=guardrails', cookie);
    const html = await postForm('/admin/ai/save', cookie, {
      csrf: extractCsrf(page),
      tab: 'guardrails',
      restart: '1',
    });
    expect(html).toContain('Reiniciando');
    expect(restartCalls).toEqual(['restart']);
  });

  it('leads save maps the SMTP fields to env names', async () => {
    const page = await getPage('/admin/ai?tab=leads', cookie);
    await postForm('/admin/ai/save', cookie, {
      csrf: extractCsrf(page),
      tab: 'leads',
      smtp_host: 'smtp.example.com',
      smtp_port: '465',
      lead_recipients: 'ops@comway.com.ar, ventas@comway.com.ar',
    });
    const text = fs.readFileSync(envFile, 'utf8');
    expect(text).toContain('ASSISTANT_SMTP_HOST=smtp.example.com');
    expect(text).toContain('ASSISTANT_SMTP_PORT=465');
    expect(text).toContain('ASSISTANT_LEAD_RECIPIENTS="ops@comway.com.ar, ventas@comway.com.ar"');
  });

  it('quickanswers save writes data/quick-answers.md and applies instantly (no restart, no env)', async () => {
    const original = readQuickAnswersMd();
    try {
      const page = await getPage('/admin/ai?tab=quickanswers', cookie);
      const md =
        '# test\n\n## ¿Hay soporte técnico?\ntexto: Sí, soporte 24/7.\ncomponent_key: card\ncta_href: /contacto\ncta_label: Contactar\nFuentes: /contacto\n';
      const html = await postForm('/admin/ai/save', cookie, {
        csrf: extractCsrf(page),
        tab: 'quickanswers',
        quick_md: md,
      });
      expect(html).toContain('Respuestas rápidas guardadas');
      expect(restartCalls).toEqual([]); // no restart needed
      expect(fs.readFileSync(QUICK_ANSWERS_FILE, 'utf8')).toBe(md);
      const answer = matchQuickAnswer('hay soporte tecnico?');
      expect(answer?.texto).toBe('Sí, soporte 24/7.');
      expect(answer?.component_key).toBe('card');
      const envText = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
      expect(envText).not.toContain('QUICK');
    } finally {
      fs.writeFileSync(QUICK_ANSWERS_FILE, original, 'utf8');
      __clearQuickAnswersCacheForTest();
    }
  });
});

describe('admin-fed RAG sources endpoints', () => {
  let cookie = '';

  beforeAll(async () => {
    cookie = await doLogin();
    // Documents index through the same embed pipeline; keep tests offline.
    __setEmbedFnForTest((text: string) =>
      Promise.resolve({ success: true, embedding: [1, 0, 0, 0, 0, 0, 0, 0], provider: 'fake' }),
    );
  });

  afterAll(() => {
    __setEmbedFnForTest(undefined);
    __setDocFetchForTest(undefined);
  });

  it('upload indexes a file (multipart) and the RAG tab lists it', async () => {
    const page = await getPage('/admin/ai?tab=rag', cookie);
    const form = new FormData();
    form.set('csrf', extractCsrf(page));
    form.set(
      'file',
      new File([new TextEncoder().encode('Manual de fibra óptica empresarial para toda Argentina.')], 'manual-fibra.txt', {
        type: 'text/plain',
      }),
    );
    const res = await app.request('/admin/api/documents/upload', { method: 'POST', headers: { cookie }, body: form });
    expect(res.status).toBe(302);
    const html = await getPage(res.headers.get('location') || '/admin/ai?tab=rag', cookie);
    expect(html).toContain('Indexado');
    expect(html).toContain('manual-fibra.txt');
    expect(html).toContain('doc:file:manual-fibra.txt');
  });

  it('upload without a file flashes an error instead of crashing', async () => {
    const page = await getPage('/admin/ai?tab=rag', cookie);
    const form = new FormData();
    form.set('csrf', extractCsrf(page));
    const res = await app.request('/admin/api/documents/upload', { method: 'POST', headers: { cookie }, body: form });
    expect(res.status).toBe(302);
    const html = await getPage(res.headers.get('location') || '/admin/ai?tab=rag', cookie);
    expect(html).toContain('Falta el archivo');
  });

  it('add-url indexes a web page via the fetch seam', async () => {
    __setDocFetchForTest((async () =>
      new Response(
        '<html><head><title>FAQ Fibra</title></head><body><p>Preguntas frecuentes sobre fibra empresarial.</p></body></html>',
        { headers: { 'content-type': 'text/html' } },
      )) as unknown as typeof fetch);
    const page = await getPage('/admin/ai?tab=rag', cookie);
    const html = await postForm('/admin/api/documents/add-url', cookie, {
      csrf: extractCsrf(page),
      url: 'https://faq.comway.com.ar/fibra',
    });
    expect(html).toContain('Indexada');
    expect(html).toContain('doc:url:faq.comway.com.ar/fibra');
  });

  it('add-url surfaces fetch errors as a flash', async () => {
    __setDocFetchForTest((async () => {
      throw new Error('dns fail');
    }) as unknown as typeof fetch);
    const page = await getPage('/admin/ai?tab=rag', cookie);
    const html = await postForm('/admin/api/documents/add-url', cookie, {
      csrf: extractCsrf(page),
      url: 'https://faq.comway.com.ar/fibra',
    });
    expect(html).toContain('No se pudo indexar la URL');
  });

  it('delete removes a doc source and flashes ok', async () => {
    const page = await getPage('/admin/ai?tab=rag', cookie);
    const html = await postForm('/admin/api/documents/delete', cookie, {
      csrf: extractCsrf(page),
      source: 'doc:file:manual-fibra.txt',
    });
    expect(html).toContain('Fuente eliminada');
  });

  it('rejects delete of non-doc sources (site pages cannot be removed here)', async () => {
    const page = await getPage('/admin/ai?tab=rag', cookie);
    const html = await postForm('/admin/api/documents/delete', cookie, {
      csrf: extractCsrf(page),
      source: 'https://www.comway.com.ar/',
    });
    expect(html).toContain('no encontrada');
  });
});

describe('wizard', () => {
  let cookie = '';

  beforeAll(async () => {
    cookie = await doLogin();
  });

  it('serves all five steps', async () => {
    for (const [step, marker] of [
      [1, 'Interruptor maestro'],
      [2, 'Claves de providers'],
      [3, 'RAG (contexto del sitio)'],
      [4, 'Alertas de leads'],
      [5, 'Resumen'],
    ] as const) {
      const html = await getPage(`/admin/wizard?step=${step}`, cookie);
      expect(html).toContain(marker);
    }
  });

  it('clamps out-of-range steps instead of erroring', async () => {
    const html = await getPage('/admin/wizard?step=99', cookie);
    expect(html).toContain('Paso 5');
  });

  it('step 1 saves the master switch and site URL, then advances to step 2', async () => {
    const page = await getPage('/admin/wizard?step=1', cookie);
    const res = await app.request('/admin/wizard', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        csrf: extractCsrf(page),
        step: '1',
        action: 'next',
        enabled: 'true',
        site_base: 'https://example.com',
      }).toString(),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/wizard?step=2');
    const text = fs.readFileSync(envFile, 'utf8');
    expect(text).toContain('ASSISTANT_ENABLED=true');
    expect(text).toContain('ASSISTANT_SITE_BASE=https://example.com');
  });

  it('step 2 saves a provider key into the env file', async () => {
    const page = await getPage('/admin/wizard?step=2', cookie);
    await postForm('/admin/wizard', cookie, {
      csrf: extractCsrf(page),
      step: '2',
      action: 'next',
      provider: 'cerebras',
      api_key: 'sk-test-wizard',
      model: '',
    });
    const text = fs.readFileSync(envFile, 'utf8');
    expect(text).toContain('ASSISTANT_LLM_CEREBRAS_API_KEY=sk-test-wizard');
  });

  it('wizard rejects bad CSRF', async () => {
    const res = await app.request('/admin/wizard', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: 'bogus', step: '1' }).toString(),
    });
    expect(res.status).toBe(403);
  });

  it('step 5 finishes with a saved-config flash', async () => {
    // Step 5 is a summary page with no form — take the nonce from step 4.
    const page = await getPage('/admin/wizard?step=4', cookie);
    const html = await postForm('/admin/wizard', cookie, {
      csrf: extractCsrf(page),
      step: '5',
      action: 'next',
    });
    expect(html).toContain('Configuración guardada');
  });
});

describe('setEnvAndPersist helper', () => {
  it('round-trips values through the env file', () => {
    setEnvAndPersist({ ASSISTANT_WIZARD_TEST: 'hello world' }, envFile);
    expect(process.env.ASSISTANT_WIZARD_TEST).toBe('hello world');
    expect(fs.readFileSync(envFile, 'utf8')).toContain('ASSISTANT_WIZARD_TEST="hello world"');
    setEnvAndPersist({ ASSISTANT_WIZARD_TEST: '' }, envFile);
    expect(process.env.ASSISTANT_WIZARD_TEST).toBeUndefined();
  });
});
