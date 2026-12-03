/*
 * llm-cache.test.ts - Tests del slice S8c (cache semantica de respuestas LLM).
 *
 * Cubre:
 *   - cosineSimilarity: identico = 1, ortogonal = 0.
 *   - lookupSemanticCache: hit/miss por umbral (default 0.95), threshold=1.0
 *     exige prompt identico, aislamiento estricto por tenant (NUNCA cross-tenant),
 *     actualizacion de hits/last_hit_at, kill switch SEMANTIC_CACHE=off y
 *     umbral configurable por env SEMANTIC_CACHE_THRESHOLD.
 *   - storeSemanticCache: persiste prompt/embedding/respuesta/modelo.
 *   - getEmbedding: vector normalizado con fetcher inyectado, header Bearer con
 *     apiKey y fail-open a null en cualquier fallo.
 *   - e2e POST /admin/generate (embedder + LLM con inyeccion): MISS consume
 *     cuota 'llm_calls' y guarda en cache; HIT no consume cuota y marca el
 *     header X-Semantic-Cache: hit; el 429 de cuota en MISS queda intacto.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from 'bun:test';
import { Database } from 'bun:sqlite';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import * as actualCache from './llm-cache';
const __realCache = { ...actualCache };
import { config } from './config';
import { resetEntitlementsCache, type TenantEntitlements } from './entitlements';

/**
 * beforeAll - Ensures required environment secrets are present for tests.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

// Controles de los dobles inyectados (embedder y LLM).
let llmCalls = 0;
let llmCallsAfterMiss = 0;
let llmText = 'Contenido generado de prueba.';
let embedFn: (text: string) => Promise<number[] | null> = async () => [1, 0, 0];

// Referencia al getEmbedding REAL antes de registrar el mock (el namespace
// `actualCache` queda ligado al mock una vez registrado; las pruebas unitarias
// de getEmbedding necesitan la funcion original).
const realGetEmbedding = actualCache.getEmbedding;

// Mocks registrados ANTES de importar el app para que index.ts los use.
mock.module('./llm', () => ({
  ...actualLlm,
  generateContent: async () => {
    llmCalls++;
    return { success: true, text: llmText, provider: 'ollama', model: 'test-model' };
  },
}));
mock.module('./llm-cache', () => ({
  ...actualCache,
  getEmbedding: (text: string) => embedFn(text),
}));

const { app } = await import('./index');
const { db } = await import('./db');
const { createUser, createSession } = await import('./auth');

const {
  cosineSimilarity,
  lookupSemanticCache,
  storeSemanticCache,
  serializeCachedGeneration,
  parseCachedGeneration,
} = actualCache;

// ---------------------------------------------------------------------------
// Helpers de DB en memoria (unitarios, independientes de la app).
// ---------------------------------------------------------------------------

function memCacheDb(withTable = true): Database {
  const mem = new Database(':memory:');
  if (withTable) {
    mem.exec(`
      CREATE TABLE semantic_cache (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        prompt_text TEXT NOT NULL,
        embedding TEXT NOT NULL,
        response_text TEXT NOT NULL,
        model TEXT,
        created_at INTEGER,
        last_hit_at INTEGER,
        hits INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_semantic_cache_tenant_created ON semantic_cache(tenant_id, created_at);
    `);
  }
  return mem;
}

const TENANT_A = 'cache-a';
const TENANT_B = 'cache-b';
const T0 = 1_700_000_000_000;

function seedEntry(database: Database, tenantId: string, embedding: number[], now = T0, responseText = serializeCachedGeneration('post de prueba', '')) {
  storeSemanticCache(
    database,
    tenantId,
    { promptText: `prompt de ${tenantId}`, embedding, responseText, model: 'bge-m3-test' },
    now
  );
}

// ---------------------------------------------------------------------------
// Unitarios: cosine + lookup + store + getEmbedding.
// ---------------------------------------------------------------------------

describe('llm-cache.ts: cosineSimilarity', () => {
  it('vector identico = 1', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 10);
  });

  it('vectores ortogonales = 0', () => {
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBe(0);
    expect(cosineSimilarity([1, 0], [0, 0, 1])).toBe(0);
  });
});

describe('llm-cache.ts: lookupSemanticCache', () => {
  beforeEach(() => {
    delete process.env.SEMANTIC_CACHE;
    delete process.env.SEMANTIC_CACHE_THRESHOLD;
  });

  it('hit cuando la similitud supera el umbral default (0.95)', () => {
    const mem = memCacheDb();
    seedEntry(mem, TENANT_A, [1, 0, 0]);
    // Coseno 0.97 >= 0.95: "muy parecido" sin ser identico.
    const hit = lookupSemanticCache(mem, TENANT_A, [0.97, 0.2426, 0]);
    expect(hit).not.toBeNull();
    expect(hit!.promptText).toBe(`prompt de ${TENANT_A}`);
  });

  it('miss cuando la similitud queda bajo el umbral', () => {
    const mem = memCacheDb();
    seedEntry(mem, TENANT_A, [1, 0, 0]);
    // Coseno 0.6 < 0.95.
    expect(lookupSemanticCache(mem, TENANT_A, [0.6, 0.8, 0])).toBeNull();
  });

  it('threshold=1.0 exige prompt identico', () => {
    const mem = memCacheDb();
    seedEntry(mem, TENANT_A, [1, 0, 0]);
    // Casi identico (0.9999) pero no exacto: miss con threshold 1.0.
    expect(lookupSemanticCache(mem, TENANT_A, [0.9999, 0.01, 0], { threshold: 1.0 })).toBeNull();
    // Exacto: hit.
    expect(lookupSemanticCache(mem, TENANT_A, [1, 0, 0], { threshold: 1.0 })).not.toBeNull();
  });

  it('aislamiento por tenant: un tenant NUNCA ve la cache de otro', () => {
    const mem = memCacheDb();
    seedEntry(mem, TENANT_A, [1, 0, 0]);
    // Embedding identico pero tenant distinto: miss (fail-closed de datos).
    expect(lookupSemanticCache(mem, TENANT_B, [1, 0, 0])).toBeNull();
    // El tenant propietario si la ve.
    expect(lookupSemanticCache(mem, TENANT_A, [1, 0, 0])).not.toBeNull();
  });

  it('el hit actualiza hits y last_hit_at', () => {
    const mem = memCacheDb();
    seedEntry(mem, TENANT_A, [1, 0, 0], T0);
    const first = lookupSemanticCache(mem, TENANT_A, [1, 0, 0], { now: T0 + 1000 });
    expect(first!.hits).toBe(1);
    expect(first!.lastHitAt).toBe(T0 + 1000);
    const second = lookupSemanticCache(mem, TENANT_A, [1, 0, 0], { now: T0 + 2000 });
    expect(second!.hits).toBe(2);
    expect(second!.lastHitAt).toBe(T0 + 2000);
  });

  it('SEMANTIC_CACHE=off deshabilita el lookup (kill switch)', () => {
    process.env.SEMANTIC_CACHE = 'off';
    const mem = memCacheDb();
    seedEntry(mem, TENANT_A, [1, 0, 0]);
    expect(lookupSemanticCache(mem, TENANT_A, [1, 0, 0])).toBeNull();
  });

  it('SEMANTIC_CACHE_THRESHOLD mueve el umbral de hit', () => {
    process.env.SEMANTIC_CACHE_THRESHOLD = '0.5';
    const mem = memCacheDb();
    seedEntry(mem, TENANT_A, [1, 0, 0]);
    // Coseno 0.6 < 0.95 (default) pero >= 0.5 (env).
    expect(lookupSemanticCache(mem, TENANT_A, [0.6, 0.8, 0])).not.toBeNull();
  });

  it('fail-open: sin tabla semantic_cache el lookup devuelve null', () => {
    const mem = memCacheDb(false);
    expect(lookupSemanticCache(mem, TENANT_A, [1, 0, 0])).toBeNull();
  });
});

describe('llm-cache.ts: storeSemanticCache', () => {
  it('persiste prompt, embedding, respuesta, modelo y created_at', () => {
    const mem = memCacheDb();
    seedEntry(mem, TENANT_A, [3, 4, 0], T0, serializeCachedGeneration('mi post', 'mi articulo'));
    const row = mem.prepare('SELECT * FROM semantic_cache WHERE tenant_id = ?').get(TENANT_A) as any;
    expect(row).toBeDefined();
    expect(row.prompt_text).toBe(`prompt de ${TENANT_A}`);
    expect(JSON.parse(row.embedding)).toEqual([0.6, 0.8, 0]); // normalizado.
    expect(row.model).toBe('bge-m3-test');
    expect(row.created_at).toBe(T0);
    expect(row.hits).toBe(0);
    expect(row.last_hit_at).toBeNull();
    // El payload round-trippa por parseCachedGeneration.
    const payload = parseCachedGeneration(row.response_text);
    expect(payload).toEqual({ v: 1, post: 'mi post', article: 'mi articulo' });
  });

  it('fail-open: sin tabla el store se traga el error', () => {
    const mem = memCacheDb(false);
    expect(() => seedEntry(mem, TENANT_A, [1, 0, 0])).not.toThrow();
  });
});

describe('llm-cache.ts: getEmbedding', () => {
  it('devuelve el vector normalizado con un fetcher inyectado', async () => {
    const embedding = await realGetEmbedding('texto de prueba', {
      fetcher: (async () => ({
        ok: true,
        json: async () => ({ embeddings: [[3, 4]] }),
      })) as any,
    });
    expect(embedding).toEqual([0.6, 0.8]);
  });

  it('acepta la forma `embedding` (singular) de la respuesta', async () => {
    const embedding = await realGetEmbedding('texto', {
      fetcher: (async () => ({
        ok: true,
        json: async () => ({ embedding: [0, 5, 0] }),
      })) as any,
    });
    expect(embedding).toEqual([0, 1, 0]);
  });

  it('envia Authorization Bearer y el modelo de config cuando hay apiKey', async () => {
    const originalKey = config.ollama.apiKey;
    config.ollama.apiKey = 'test-api-key';
    let seenAuth = '';
    let seenBody = '';
    await realGetEmbedding('texto', {
      fetcher: (async (_url: string, init: any) => {
        seenAuth = init.headers['Authorization'] || '';
        seenBody = init.body;
        return { ok: true, json: async () => ({ embeddings: [[1]] }) };
      }) as any,
    });
    config.ollama.apiKey = originalKey;
    expect(seenAuth).toBe('Bearer test-api-key');
    expect(JSON.parse(seenBody).model).toBe(config.ollama.embedModel);
  });

  it('fail-open: HTTP no-2xx devuelve null', async () => {
    const embedding = await realGetEmbedding('texto', {
      fetcher: (async () => ({ ok: false, status: 500 })) as any,
    });
    expect(embedding).toBeNull();
  });

  it('fail-open: red caida (fetch que lanza) devuelve null', async () => {
    const embedding = await realGetEmbedding('texto', {
      fetcher: (async () => {
        throw new Error('connection refused');
      }) as any,
    });
    expect(embedding).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// e2e: POST /admin/generate con embedder + LLM inyectados.
// ---------------------------------------------------------------------------

describe('e2e: POST /admin/generate con cache semantica (S8c)', () => {
  const TENANT_E2E = 'cache-e2e';
  const TOPIC_A = 'Fibra óptica para pymes';
  const TOPIC_B = 'WiFi 7 en industria';
  const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

  let session = '';
  let csrf = '';
  let userId = 0;

  function authedPost(path: string, body: string) {
    return app.fetch(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    }));
  }

  function generateBody(topic: string) {
    return new URLSearchParams({
      topic,
      format: 'post',
      tone: 'profesional',
      keywords: 'conectividad',
      target: 'empresas',
      linkedin_length: 'standard',
      blog_length: 'standard',
      country: 'ar',
      category: 'ia',
      confirm_repetition: 'on',
    }).toString();
  }

  function seedSnapshot(tenantId: string, flags: Record<string, number | boolean>) {
    const ent: TenantEntitlements = {
      tenantId,
      status: 'active',
      plan: 'growth',
      flags,
      partnerId: null,
      fetchedAt: Date.now(),
    };
    db.prepare(
      `INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at)
       VALUES (?, ?, ?)
       ON CONFLICT(tenant_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`
    ).run(tenantId, JSON.stringify(ent), new Date(ent.fetchedAt).toISOString());
  }

  function quotaCount(): number {
    const row = db
      .prepare("SELECT COALESCE(SUM(count), 0) AS total FROM quota_usage WHERE tenant_id = ? AND metric = 'llm_calls'")
      .get(TENANT_E2E) as { total: number };
    return row.total;
  }

  async function waitForLatestJob(): Promise<any> {
    const deadline = Date.now() + 5000;
    for (;;) {
      const job = db
        .prepare('SELECT * FROM generation_jobs WHERE user_id = ? ORDER BY id DESC LIMIT 1')
        .get(userId) as any;
      if (job && job.status !== 'running') return job;
      if (Date.now() > deadline) throw new Error('Timeout esperando el generation job');
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('cache-e2e', 'Cache E2E', 'cache-e2e') ON CONFLICT(slug) DO NOTHING").run();
    seedSnapshot(TENANT_E2E, { llm_calls_month: 1, posts_month: 20 });

    const user = await createUser('cache-e2e-user', 'TestPass1234!!!', 'admin', undefined, true, TENANT_E2E);
    userId = user.id;
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const created = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = created.session;
    csrf = created.csrf;

    // Embedder determinista: mismo topic => mismo vector; distinto topic =>
    // vector ortogonal (fuerza MISS en el tercer request).
    embedFn = async (text: string) => (text.includes(TOPIC_A) ? [1, 0, 0] : [0, 1, 0]);
    llmCalls = 0;
  });

  beforeEach(() => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    resetEntitlementsCache();
  });

  afterAll(() => {
    mock.module('./llm', () => __realLlm);
    mock.module('./llm-cache', () => __realCache);
    delete process.env.ENTITLEMENTS_BACKEND;
    resetEntitlementsCache();
    db.prepare('DELETE FROM semantic_cache WHERE tenant_id = ?').run(TENANT_E2E);
    db.prepare("DELETE FROM quota_usage WHERE tenant_id = ? AND metric = 'llm_calls'").run(TENANT_E2E);
    db.prepare('DELETE FROM entitlement_snapshots WHERE tenant_id = ?').run(TENANT_E2E);
    db.prepare('DELETE FROM generation_jobs WHERE user_id = ?').run(userId);
  });

  it('MISS: consume cuota llm_calls y guarda la respuesta en la cache', async () => {
    const res = await authedPost('/admin/generate', generateBody(TOPIC_A));
    expect(res.status).toBe(302);
    expect(res.headers.get('X-Semantic-Cache')).toBe('miss');

    const job = await waitForLatestJob();
    expect(job.status).toBe('completed');
    expect(job.post_result).toBe(llmText);
    // El LLM genero el contenido (tambien puede usarse para hashtags).
    expect(llmCalls).toBeGreaterThan(0);
    llmCallsAfterMiss = llmCalls;
    expect(quotaCount()).toBe(1);

    const row = db.prepare('SELECT * FROM semantic_cache WHERE tenant_id = ?').get(TENANT_E2E) as any;
    expect(row).toBeDefined();
    expect(row.model).toBe('test-model');
    const payload = parseCachedGeneration(row.response_text);
    expect(payload?.post).toBe(llmText);
  });

  it('HIT: segundo request identico NO consume cuota y marca X-Semantic-Cache: hit', async () => {
    const res = await authedPost('/admin/generate', generateBody(TOPIC_A));
    expect(res.status).toBe(302);
    expect(res.headers.get('X-Semantic-Cache')).toBe('hit');

    const job = await waitForLatestJob();
    expect(job.status).toBe('completed');
    expect(job.post_result).toBe(llmText);
    // Ni el LLM ni la cuota se tocaron en el hit.
    expect(llmCalls).toBe(llmCallsAfterMiss);
    expect(quotaCount()).toBe(1);
    // El hit si actualiza el contador de la entrada cacheada.
    const row = db.prepare('SELECT hits FROM semantic_cache WHERE tenant_id = ?').get(TENANT_E2E) as any;
    expect(row.hits).toBe(1);
  });

  it('el 429 de cuota queda intacto en MISS con el tope agotado', async () => {
    // Tope llm_calls_month=1 ya consumido por el primer MISS: un topic nuevo
    // (MISS de cache) debe chocar con el 429 de S8a.
    const res = await authedPost('/admin/generate', generateBody(TOPIC_B));
    expect(res.status).toBe(429);
    const text = await res.text();
    expect(text).toContain('Llegaste al límite de generaciones de tu plan este mes');
    expect(quotaCount()).toBe(1);
  });
});
