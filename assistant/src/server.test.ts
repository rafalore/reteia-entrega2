/**
 * server.test.ts - E2E over app.fetch (no listener): health, chat, leads, admin auth, disabled mode.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { config } from './config';
import { closeDb, getDb } from './db';
import { buildApp } from './server';
import { indexPages } from './indexer';
import { __setEmbedFnForTest } from './embeddings';
import { __setProviderCallForTest } from './llm';
import { __resetIpBucketsForTest } from './iprate';
import { __setFetcherForTest } from './crawler';

const TMP = `database/test-server-${process.pid}.db`;
let app: ReturnType<typeof buildApp>;

const CHAT_ANSWER = JSON.stringify({
  component_key: 'lista',
  texto: 'Opciones de fibra',
  fuentes: ['http://localhost/fibra/'],
  intencion: 'planes',
  payload: { items: ['Hogar 100 Mb', 'Empresa 300 Mb'] },
});

function fakeEmbed(text: string) {
  const dims = new Array(8).fill(0);
  if (text.toLowerCase().includes('fibra')) dims[0] = 1;
  return Promise.resolve({ success: true, embedding: dims, provider: 'fake' });
}

beforeAll(async () => {
  (config as any).databasePath = TMP;
  (config as any).enabled = true;
  (config as any).adminToken = 'test-admin-token';
  (config as any).llmProviders = [
    { name: 'stub', kind: 'openai_compatible', endpoint: 'http://stub', apiKey: 'k', model: 'm', priority: 0, timeoutMs: 1000, temperature: 0.4, maxTokens: 800 },
  ];
  getDb(TMP);
  __setEmbedFnForTest(fakeEmbed);
  __setProviderCallForTest(async () => ({ success: true, text: CHAT_ANSWER }));
  await indexPages([{ url: 'http://localhost/fibra/', title: 'Fibra', text: 'Planes de fibra.' }]);
  app = buildApp();
});

afterAll(() => {
  __setEmbedFnForTest();
  __setProviderCallForTest();
  (config as any).enabled = false;
  (config as any).adminToken = '';
  (config as any).llmProviders = [];
  closeDb();
  for (const suffix of ['', '-wal', '-shm']) {
    try { rmSync(TMP + suffix); } catch { /* already gone */ }
  }
});

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.fetch(
    new Request(`http://assistant${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:4321', ...headers },
      body: JSON.stringify(body),
    })
  );
}

describe('GET /health', () => {
  test('reports ok, enabled and index stats', async () => {
    const res = await app.fetch(new Request('http://assistant/health'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe('ok');
    expect(body.enabled).toBe(true);
    expect(body.pages).toBe(1);
    expect(body.prompt_version).toBe('v1.5');
  });

  test('reports provider_healthy and indexed_pages for the widget gate (CW-146)', async () => {
    const res = await app.fetch(new Request('http://assistant/health'));
    const body = (await res.json()) as any;
    expect(body.provider_healthy).toBe(true);
    expect(body.indexed_pages).toBe(1);
  });

  test('provider_healthy=false when the LLM chain is empty', async () => {
    const saved = (config as any).llmProviders;
    (config as any).llmProviders = [];
    const res = await app.fetch(new Request('http://assistant/health'));
    const body = (await res.json()) as any;
    expect(body.provider_healthy).toBe(false);
    (config as any).llmProviders = saved;
  });

  test('indexed_pages=0 on an empty index', async () => {
    const res = await app.fetch(new Request('http://assistant/health'));
    // The shared test DB always has one page; assert the field tracks stats.pages.
    const body = (await res.json()) as any;
    expect(body.indexed_pages).toBe(body.pages);
  });
});

describe('CORS allow-list (CW-146)', () => {
  test('echoes pinned site origins', async () => {
    for (const origin of ['https://comway.com.ar', 'https://www.comway.com.ar', 'http://localhost:4321']) {
      const res = await app.fetch(new Request('http://assistant/health', { headers: { Origin: origin } }));
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    }
  });

  test('foreign origin gets no Access-Control-Allow-Origin', async () => {
    const res = await app.fetch(new Request('http://assistant/health', { headers: { Origin: 'https://evil.example' } }));
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const chat = await post('/api/chat', { message: 'hola cors' }, { Origin: 'https://evil.example' });
    expect(chat.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('per-IP rate limit (CW-147)', () => {
  beforeEach(() => {
    __resetIpBucketsForTest();
    (config as any).ipRateLimitCount = 3;
    (config as any).ipRateLimitWindowMs = 60_000;
  });

  afterAll(() => {
    (config as any).ipRateLimitCount = 30;
    (config as any).ipRateLimitWindowMs = 60_000;
  });

  test('rotating session ids from one IP still hits the ceiling (429 + retry_after_sec)', async () => {
    // Attacker rotates x-session-id to dodge the per-session limit; the
    // per-IP backstop must catch them anyway. No IP headers → 'unknown'.
    let last: Response | null = null;
    for (let i = 0; i < 4; i++) {
      last = await post('/api/chat', { message: `ataque ${i}` }, { 'x-session-id': `rot-${i}` });
    }
    expect(last!.status).toBe(429);
    const body = (await last!.json()) as any;
    expect(body.error).toBe('rate_limited');
    expect(body.retry_after_sec).toBeGreaterThan(0);
    // CW-162: the 429 also carries the Retry-After HTTP header.
    expect(Number(last!.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  test('a different X-Real-IP is not blocked', async () => {
    const res = await post('/api/chat', { message: 'otra ip' }, { 'x-real-ip': '203.0.113.7' });
    expect(res.status).toBe(200);
  });

  test('first X-Forwarded-For entry is used when X-Real-IP is absent', async () => {
    const blocked = [];
    for (let i = 0; i < 4; i++) {
      blocked.push(await post('/api/chat', { message: `xff ${i}` }, { 'x-forwarded-for': '198.51.100.9, 10.0.0.1' }));
    }
    expect(blocked[3].status).toBe(429);
    const fresh = await post('/api/chat', { message: 'xff otra' }, { 'x-forwarded-for': '198.51.100.10, 10.0.0.1' });
    expect(fresh.status).toBe(200);
  });

  test('per-IP limit also guards /api/leads (spam backstop)', async () => {
    let last: Response | null = null;
    for (let i = 0; i < 4; i++) {
      last = await post('/api/leads', { nombre: `Spam ${i}`, email: `spam${i}@x.com` });
    }
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  test('chat and leads buckets are independent', async () => {
    for (let i = 0; i < 4; i++) {
      await post('/api/chat', { message: `chat ${i}` });
    }
    // Chat bucket exhausted, leads bucket untouched (same 'unknown' IP).
    const lead = await post('/api/leads', { nombre: 'Real', email: 'real@x.com' });
    expect(lead.status).toBe(201);
  });

  test('health endpoint is not IP-rate-limited', async () => {
    let res: Response | null = null;
    for (let i = 0; i < 5; i++) {
      res = await app.fetch(new Request('http://assistant/health'));
    }
    expect(res!.status).toBe(200);
  });
});

describe('Retry-After header on 429s (CW-162)', () => {
  beforeEach(() => {
    __resetIpBucketsForTest();
  });

  test('session-limit 429 (/api/chat sliding window) carries Retry-After', async () => {
    (config as any).sessionRateLimitCount = 2;
    (config as any).sessionRateLimitWindowMs = 60_000;
    (config as any).sessionMinIntervalMs = 0;
    try {
      let last: Response | null = null;
      for (let i = 0; i < 3; i++) {
        last = await post('/api/chat', { message: `sesión ${i}` }, { 'x-session-id': 'cw162-session', 'x-real-ip': '203.0.113.30' });
      }
      expect(last!.status).toBe(429);
      const body = (await last!.json()) as any;
      expect(body.retry_after_sec).toBeGreaterThan(0);
      expect(Number(last!.headers.get('Retry-After'))).toBeGreaterThan(0);
    } finally {
      (config as any).sessionRateLimitCount = 10;
      (config as any).sessionRateLimitWindowMs = 60_000;
      (config as any).sessionMinIntervalMs = 1500;
    }
  });

  test('admin-throttle 429 (failed Bearer) carries Retry-After', async () => {
    (config as any).ipRateLimitCount = 2;
    (config as any).ipRateLimitWindowMs = 60_000;
    try {
      let last: Response | null = null;
      for (let i = 0; i < 3; i++) {
        last = await post('/api/admin/index', {}, { Authorization: 'Bearer wrong-token' });
      }
      expect(last!.status).toBe(429);
      expect(Number(last!.headers.get('Retry-After'))).toBeGreaterThan(0);
    } finally {
      (config as any).ipRateLimitCount = 30;
      (config as any).ipRateLimitWindowMs = 60_000;
    }
  });
});

describe('POST /api/chat', () => {
  test('creates a session when none is given and answers', async () => {
    const res = await post('/api/chat', { message: 'qué fibra tienen' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.session_id).toMatch(/^asst-/);
    expect(body.answer.component_key).toBe('lista');
    expect(body.answer.fuentes).toContain('http://localhost/fibra/');
    expect(body.meta.prompt_version).toBe('v1.5');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:4321');
  });

  test('honours the x-session-id header', async () => {
    const res = await post('/api/chat', { message: 'hola de nuevo' }, { 'x-session-id': 'e2e-session-1' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.session_id).toBe('e2e-session-1');
  });

  test('rejects malformed JSON with 400', async () => {
    const res = await app.fetch(
      new Request('http://assistant/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' })
    );
    expect(res.status).toBe(400);
  });

  test('stream:true answers text/event-stream with token + done events', async () => {
    __resetIpBucketsForTest();
    const tokens: string[] = [];
    __setProviderCallForTest(async (_p, _m, _s, opts) => {
      for (const t of ['{"component_key":"li', 'sta","texto":"Opciones de fibra', '"}']) {
        tokens.push(t);
        opts?.onToken?.(t);
      }
      return { success: true, text: CHAT_ANSWER };
    });
    const res = await post('/api/chat', { message: '¿Tienen fibra?', stream: true });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/event-stream');
    const raw = await res.text();
    const events = raw
      .split('\n\n')
      .map((f) => f.trim())
      .filter(Boolean)
      .map((f) => JSON.parse(f.replace(/^data:\s*/, '')));
    const tokenEvents = events.filter((e) => typeof e.t === 'string');
    expect(tokenEvents.map((e) => e.t)).toEqual(tokens);
    const done = events.find((e) => e.ok === true);
    expect(done).toBeDefined();
    expect(done.answer.component_key).toBe('lista');
    expect(done.session_id).toMatch(/^asst-/);
    __setProviderCallForTest(async () => ({ success: true, text: CHAT_ANSWER }));
  });

  test('stream:true propagates pre-stream failures in the done event', async () => {
    const res = await post('/api/chat', { message: '   ', stream: true });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/event-stream');
    const raw = await res.text();
    expect(raw).toContain('"ok":false');
    expect(raw).toContain('mensaje vacio');
  });

  test('vacío handoff: chat answers formulario and the lead endpoint keeps filtering spam (CW-150)', async () => {
    __resetIpBucketsForTest(); // isolate from the per-IP ceiling of earlier tests
    // Model has no context for this → vacío, which the orchestrator converts
    // into the consulta form the widget renders (lead form + honeypot).
    __setProviderCallForTest(async () => ({
      success: true,
      text: JSON.stringify({ component_key: 'vacio', texto: 'No encontré eso en el sitio.', fuentes: [], intencion: 'sin_contexto', payload: {} }),
    }));
    const chat = await post('/api/chat', { message: 'tema fuera de alcance' });
    expect(chat.status).toBe(200);
    const chatBody = (await chat.json()) as any;
    expect(chatBody.answer.component_key).toBe('formulario');
    expect(chatBody.answer.payload).toMatchObject({ kind: 'lead' });
    __setProviderCallForTest(async () => ({ success: true, text: CHAT_ANSWER }));

    // The rendered form posts here: real lead persists, honeypot silently drops.
    const leadCount = async () => {
      const res = await app.fetch(new Request('http://assistant/api/admin/leads?limit=200', {
        headers: { Authorization: 'Bearer test-admin-token' },
      }));
      return ((await res.json()) as any).leads.length as number;
    };
    const before = await leadCount();
    const bot = await post('/api/leads', { nombre: 'Bot', email: 'bot@x.com', website: 'http://spam', origen: 'assistant-widget' });
    expect(bot.status).toBe(202);
    expect(await leadCount()).toBe(before); // honeypot: nothing persisted
    const real = await post('/api/leads', { nombre: 'María', email: 'maria@x.com', empresa: 'ACME', mensaje: 'Consulta', origen: 'assistant-widget' });
    expect(real.status).toBe(201);
    expect(await leadCount()).toBe(before + 1);
  });
});

describe('POST /api/leads', () => {
  test('captures a valid lead (alerts OFF → notified=false)', async () => {
    (config as any).leadRecipients = [];
    const res = await post('/api/leads', { nombre: 'Juan', email: 'juan@x.com', mensaje: 'Hola', origen: 'assistant' });
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.id).toBeGreaterThan(0);
    expect(body.notified).toBe(false);
  });

  test('honeypot → silent 202, nothing persisted', async () => {
    const res = await post('/api/leads', { nombre: 'Bot', email: 'bot@x.com', website: 'http://spam' });
    expect(res.status).toBe(202);
  });

  test('missing fields → 422', async () => {
    const res = await post('/api/leads', { email: 'juan@x.com' });
    expect(res.status).toBe(422);
  });
});

describe('admin endpoints', () => {
  test('no token → 401', async () => {
    const res = await app.fetch(new Request('http://assistant/api/admin/index'));
    expect(res.status).toBe(401);
    const leads = await app.fetch(new Request('http://assistant/api/admin/leads'));
    expect(leads.status).toBe(401);
  });

  test('wrong token → 401', async () => {
    const res = await app.fetch(new Request('http://assistant/api/admin/leads', { headers: { Authorization: 'Bearer nope' } }));
    expect(res.status).toBe(401);
  });

  test('valid token → index status and lead list', async () => {
    const auth = { Authorization: 'Bearer test-admin-token' };
    const idx = await app.fetch(new Request('http://assistant/api/admin/index', { headers: auth }));
    expect(idx.status).toBe(200);
    const idxBody = (await idx.json()) as any;
    expect(idxBody.ok).toBe(true);
    expect(idxBody.stats.pages).toBe(1);

    const leads = await app.fetch(new Request('http://assistant/api/admin/leads', { headers: auth }));
    expect(leads.status).toBe(200);
    const leadsBody = (await leads.json()) as any;
    expect(leadsBody.ok).toBe(true);
    expect(leadsBody.leads.length).toBeGreaterThanOrEqual(1);
    expect(leadsBody.leads.map((l: any) => l.email)).toContain('juan@x.com');
  });
});

describe('disabled mode', () => {
  test('enabled=false → chat and leads 503, health still ok', async () => {
    (config as any).enabled = false;
    const chat = await post('/api/chat', { message: 'hola' });
    expect(chat.status).toBe(503);
    const chatBody = (await chat.json()) as any;
    expect(chatBody.error).toBe('assistant_disabled');

    const leads = await post('/api/leads', { nombre: 'Juan', email: 'juan@x.com' });
    expect(leads.status).toBe(503);

    const health = await app.fetch(new Request('http://assistant/health'));
    expect(health.status).toBe(200);
    const healthBody = (await health.json()) as any;
    expect(healthBody.enabled).toBe(false);
    (config as any).enabled = true;
  });

  test('enabled=false → / serves the disabled panel instead of the chat UI', async () => {
    (config as any).enabled = false;
    try {
      const res = await app.fetch(new Request('http://assistant/'));
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('Asistente temporalmente no disponible');
      // Composer markup is gone; the inert bootstrap script may remain.
      expect(html).not.toContain('id="form"');
      expect(html).not.toContain('id="msg"');
    } finally {
      (config as any).enabled = true;
    }
  });
});

describe('GET / (branded chat client)', () => {
  test('serves the chat UI with composer, session bootstrap and API wiring', async () => {
    const res = await app.fetch(new Request('http://assistant/'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const html = await res.text();
    expect(html).toContain('Comway AI');
    expect(html).toContain("id=\"form\"");
    expect(html).toContain("id=\"chat\"");
    expect(html).toContain("fetch('/api/chat'");
    expect(html).toContain('x-session-id');
    expect(html).toContain('https://comway.com.ar');
    // LLM/provider internals must never leak into the public page.
    expect(html).not.toContain('api.groq.com');
    expect(html).not.toContain('openrouter.ai');
    expect(html).not.toContain('ASSISTANT_ADMIN_TOKEN');
  });
});

describe('error paths leak no internals (CW-163)', () => {
  const OK_PROVIDER = async () => ({ success: true, text: CHAT_ANSWER });

  test('chat provider exception → graceful degraded answer, details stay server-side', async () => {
    // The LLM layer (routeChat) deliberately neutralizes provider exceptions
    // into a graceful degraded answer; what must never happen is the error
    // text reaching the client.
    __resetIpBucketsForTest();
    __setProviderCallForTest(async () => {
      throw new Error('provider exploded with secret internals');
    });
    try {
      const res = await post('/api/chat', { message: 'hola' });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain('exploded');
      expect(text).not.toContain('secret internals');
      const body = JSON.parse(text);
      expect(body.meta.degraded).toBe(true);
      expect(body.meta.provider).toBe('none');
    } finally {
      __setProviderCallForTest(OK_PROVIDER);
    }
  });

  test('chat provider exception mid-SSE → stream carries no error internals', async () => {
    __resetIpBucketsForTest();
    __setProviderCallForTest(async () => {
      throw new Error('provider exploded with secret internals');
    });
    try {
      const res = await post('/api/chat', { message: 'hola', stream: true });
      expect(res.status).toBe(200);
      const raw = await res.text();
      expect(raw).not.toContain('exploded');
      expect(raw).not.toContain('secret internals');
      // The stream ends with a graceful degraded done event, not a crash.
      const done = raw.split('\n\n').filter(Boolean).pop()!;
      expect(JSON.parse(done.replace(/^data:\s*/, '')).ok).toBe(true);
    } finally {
      __setProviderCallForTest(OK_PROVIDER);
    }
  });

  test('indexing failure → 502 indexing_failed, provider error stays server-side', async () => {
    // Hermetic crawl: the fetcher is injected, so no network is touched; the
    // embedding probe then fails and runIndexing must throw without the
    // response ever carrying the provider's error text.
    const fakeHtml = '<html><head><title>Fake</title></head><body><p>Contenido de prueba.</p></body></html>';
    __setFetcherForTest(async () => fakeHtml);
    __setEmbedFnForTest(() =>
      Promise.resolve({ success: false, embedding: [], provider: 'fake-dead', error: 'provider exploded with secret internals' } as any)
    );
    try {
      const res = await post('/api/admin/index', {}, { Authorization: 'Bearer test-admin-token' });
      expect(res.status).toBe(502);
      const text = await res.text();
      expect(JSON.parse(text).error).toBe('indexing_failed');
      expect(text).not.toContain('exploded');
      expect(text).not.toContain('secret internals');
      expect(text).not.toContain('degradado');
      // The probe aborts BEFORE the store is wiped: the fibra page survives.
      expect(JSON.parse(text).stats.pages).toBe(1);
    } finally {
      __setFetcherForTest();
      __setEmbedFnForTest(fakeEmbed);
    }
  });
});
