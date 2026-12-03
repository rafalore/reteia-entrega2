/*
 * quotas.test.ts - Tests del slice S8a (cuotas por tenant: medicion + enforcement).
 *
 * Cubre:
 *   - Conteo mensual por (tenant, periodo YYYY-MM, metrica) con upsert.
 *   - Bloqueo solo cuando el contador alcanza el tope numerico conocido
 *     (flags llm_calls_month / posts_month del resolver de entitlements).
 *   - Fail-open deliberado: limite ilimitado, flag booleano true, tier gratis
 *     sin snapshot y errores de conteo (tabla ausente) NUNCA bloquean.
 *   - Defaults del tier gratis (100 llamadas LLM / 20 posts por mes).
 *   - e2e: POST /admin/publish/:id con la cuota de posts agotada = 429.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, mock } from 'bun:test';
import { Database } from 'bun:sqlite';
import { checkAndConsumeQuota, checkAndConsumeQuotaStrict, getQuotaUsage, QUOTA_METRICS } from './quotas';
import {
  getEntitlements,
  resetEntitlementsCache,
  FREE_TIER_FLAGS,
  BUNDLE_FLAGS,
  type TenantEntitlements,
} from './entitlements';
import { db } from './db';
import { app } from './index';
import { createUser, createSession } from './auth';
import type { TenantContext } from './tenant';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });


const TENANT_Q = 'quota-x';
const TENANT_FREE = 'quota-free';
const TENANT_E2E = 'quota-e2e';

const ctxQ: TenantContext = { tenantId: TENANT_Q, partnerId: null, isOwner: false };
const ctxOwner: TenantContext = { tenantId: null, partnerId: null, isOwner: true };

const NO_LIMIT = Number.MAX_SAFE_INTEGER;
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

/** Epoch ms de un dia de mediodia del mes pedido (evita bordes de mes por TZ). */
function noonOf(year: number, monthIndex: number): number {
  return new Date(year, monthIndex, 15, 12, 0, 0).getTime();
}

function memQuotaDb(withTable = true): Database {
  const mem = new Database(':memory:');
  if (withTable) {
    mem.exec(`
      CREATE TABLE quota_usage (
        tenant_id TEXT NOT NULL,
        period TEXT NOT NULL,
        metric TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (tenant_id, period, metric)
      );
    `);
  }
  return mem;
}

function countOf(database: Database, tenantId: string, metric: string): number {
  const row = database
    .prepare('SELECT COALESCE(SUM(count), 0) as total FROM quota_usage WHERE tenant_id = ? AND metric = ?')
    .get(tenantId, metric) as { total: number };
  return row.total;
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

function clearSnapshots(...tenantIds: string[]) {
  for (const tenantId of tenantIds) {
    db.prepare('DELETE FROM entitlement_snapshots WHERE tenant_id = ?').run(tenantId);
  }
}

describe('quotas.ts: conteo, periodo y limite', () => {
  beforeEach(() => {
    resetEntitlementsCache();
    clearSnapshots(TENANT_Q, TENANT_FREE);
    delete process.env.ENTITLEMENTS_BACKEND;
    delete process.env.ENTITLEMENTS_PLATFORM_URL;
    delete process.env.ENTITLEMENTS_PLATFORM_API_KEY;
    delete process.env.RETEIA_LICENSE_TOKEN;
    delete process.env.RETEIA_LICENSE_PUBLIC_KEY;
  });
  afterEach(() => {
    delete process.env.ENTITLEMENTS_BACKEND;
    delete process.env.ENTITLEMENTS_PLATFORM_URL;
    delete process.env.ENTITLEMENTS_PLATFORM_API_KEY;
  });

  it('self-hosted (standalone): sin tope, permite sin contar', async () => {
    // Sin ENTITLEMENTS_BACKEND: licencia local -> cuotas ilimitadas (NO_LIMIT).
    const mem = memQuotaDb();
    const res = await checkAndConsumeQuota(mem, TENANT_Q, 'llm_calls');
    expect(res.allowed).toBe(true);
    expect(res.limit).toBe(NO_LIMIT);
    expect(countOf(mem, TENANT_Q, 'llm_calls')).toBe(0);
  });

  it('platform: consume una unidad por llamada y permite bajo el tope', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    seedSnapshot(TENANT_Q, { posts_month: 2 });
    const mem = memQuotaDb();
    const now = noonOf(2026, 0);

    const first = await checkAndConsumeQuota(mem, TENANT_Q, 'posts', now);
    expect(first).toEqual({ allowed: true, used: 1, limit: 2 });
    const second = await checkAndConsumeQuota(mem, TENANT_Q, 'posts', now);
    expect(second).toEqual({ allowed: true, used: 2, limit: 2 });
    expect(countOf(mem, TENANT_Q, 'posts')).toBe(2);
  });

  it('platform: bloquea al alcanzar el tope SIN incrementar el contador', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    seedSnapshot(TENANT_Q, { posts_month: 2 });
    const mem = memQuotaDb();
    const now = noonOf(2026, 0);

    await checkAndConsumeQuota(mem, TENANT_Q, 'posts', now);
    await checkAndConsumeQuota(mem, TENANT_Q, 'posts', now);
    const third = await checkAndConsumeQuota(mem, TENANT_Q, 'posts', now);
    expect(third.allowed).toBe(false);
    expect(third.used).toBe(2);
    expect(third.limit).toBe(2);
    // El contador no se paso del tope.
    expect(countOf(mem, TENANT_Q, 'posts')).toBe(2);
  });

  it('los contadores son independientes por periodo (YYYY-MM)', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    seedSnapshot(TENANT_Q, { posts_month: 1 });
    const mem = memQuotaDb();

    const jan = await checkAndConsumeQuota(mem, TENANT_Q, 'posts', noonOf(2026, 0));
    expect(jan.allowed).toBe(true);
    // Mismo tenant/metrica, mes siguiente: vuelve a haber cupo.
    const feb = await checkAndConsumeQuota(mem, TENANT_Q, 'posts', noonOf(2026, 1));
    expect(feb.allowed).toBe(true);
    expect(feb.used).toBe(1);
    expect(countOf(mem, TENANT_Q, 'posts')).toBe(2); // una fila por periodo.
  });

  it('las metricas son independientes entre si', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    seedSnapshot(TENANT_Q, { posts_month: 0, llm_calls_month: 5 });
    const mem = memQuotaDb();
    const now = noonOf(2026, 0);

    // posts sin cupo: bloquea de entrada.
    const posts = await checkAndConsumeQuota(mem, TENANT_Q, 'posts', now);
    expect(posts.allowed).toBe(false);
    expect(posts.used).toBe(0);
    // llm_calls con cupo: permite.
    const llm = await checkAndConsumeQuota(mem, TENANT_Q, 'llm_calls', now);
    expect(llm.allowed).toBe(true);
    expect(llm.used).toBe(1);
  });

  it('flag booleano true = ilimitado: permite sin contar', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    seedSnapshot(TENANT_Q, { posts_month: true });
    const mem = memQuotaDb();
    const res = await checkAndConsumeQuota(mem, TENANT_Q, 'posts', noonOf(2026, 0));
    expect(res.allowed).toBe(true);
    expect(res.limit).toBe(NO_LIMIT);
    expect(countOf(mem, TENANT_Q, 'posts')).toBe(0);
  });

  it('tier gratis sin snapshot: defaults 100 llm_calls / 20 posts por mes', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    // Sin snapshot para TENANT_FREE: fail-safe -> tier gratis.
    const mem = memQuotaDb();
    const now = noonOf(2026, 0);

    let last: Awaited<ReturnType<typeof checkAndConsumeQuota>> | undefined;
    for (let i = 0; i < 100; i++) {
      last = await checkAndConsumeQuota(mem, TENANT_FREE, 'llm_calls', now);
      expect(last.allowed).toBe(true);
    }
    expect(last?.limit).toBe(100);
    const over = await checkAndConsumeQuota(mem, TENANT_FREE, 'llm_calls', now);
    expect(over.allowed).toBe(false);
    expect(over.used).toBe(100);
    expect(countOf(mem, TENANT_FREE, 'llm_calls')).toBe(100);
  });

  it('errores de conteo se tragan (fail-open): tabla ausente no bloquea', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    seedSnapshot(TENANT_Q, { posts_month: 2 });
    const mem = memQuotaDb(false); // sin tabla quota_usage: leer/escribir falla.
    const res = await checkAndConsumeQuota(mem, TENANT_Q, 'posts', noonOf(2026, 0));
    expect(res.allowed).toBe(true);
  });

  it('getQuotaUsage reporta consumo y topes del periodo actual', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    seedSnapshot(TENANT_Q, { llm_calls_month: 100, posts_month: 20 });
    const mem = memQuotaDb();
    const now = noonOf(2026, 0);
    await checkAndConsumeQuota(mem, TENANT_Q, 'llm_calls', now);
    await checkAndConsumeQuota(mem, TENANT_Q, 'llm_calls', now);
    await checkAndConsumeQuota(mem, TENANT_Q, 'posts', now);

    const report = await getQuotaUsage(mem, TENANT_Q, now);
    expect(QUOTA_METRICS).toContain('llm_calls');
    expect(QUOTA_METRICS).toContain('posts');
    const llm = report.usage.find((u) => u.metric === 'llm_calls');
    const posts = report.usage.find((u) => u.metric === 'posts');
    expect(llm).toEqual({ metric: 'llm_calls', used: 2, limit: 100 });
    expect(posts).toEqual({ metric: 'posts', used: 1, limit: 20 });
  });
});

describe('entitlements: flags de cuota (S8a)', () => {
  beforeEach(() => {
    resetEntitlementsCache();
    clearSnapshots(TENANT_Q);
    delete process.env.ENTITLEMENTS_BACKEND;
    delete process.env.RETEIA_LICENSE_TOKEN;
    delete process.env.RETEIA_LICENSE_PUBLIC_KEY;
  });

  it('los flags de cuota estan en BUNDLE_FLAGS y en el tier gratis', () => {
    expect(BUNDLE_FLAGS).toContain('llm_calls_month');
    expect(BUNDLE_FLAGS).toContain('posts_month');
    expect(FREE_TIER_FLAGS.llm_calls_month).toBe(100);
    expect(FREE_TIER_FLAGS.posts_month).toBe(20);
  });

  it('dueño (isOwner): cuotas ilimitadas', async () => {
    const ent = await getEntitlements('owner', ctxOwner);
    expect(ent.flags.llm_calls_month).toBe(NO_LIMIT);
    expect(ent.flags.posts_month).toBe(NO_LIMIT);
  });

  it('standalone con licencia: cuotas ilimitadas (self-hosted sin tope propio)', async () => {
    const ent = await getEntitlements(TENANT_Q, ctxQ);
    expect(ent.flags.llm_calls_month).toBe(NO_LIMIT);
    expect(ent.flags.posts_month).toBe(NO_LIMIT);
  });

  it('platform: toma el flag numerico del bundle y persiste defaults en snapshot', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    seedSnapshot(TENANT_Q, { llm_calls_month: 7 });
    const mem = memQuotaDb();
    const res = await checkAndConsumeQuota(mem, TENANT_Q, 'llm_calls');
    expect(res.allowed).toBe(true);
    expect(res.limit).toBe(7);
    delete process.env.ENTITLEMENTS_BACKEND;
  });
});

describe('checkAndConsumeQuotaStrict (CW-131.2, fail-closed para el wallet agentico)', () => {
  beforeEach(() => {
    resetEntitlementsCache();
    clearSnapshots(TENANT_Q);
    delete process.env.ENTITLEMENTS_BACKEND;
    delete process.env.ENTITLEMENTS_PLATFORM_URL;
    delete process.env.ENTITLEMENTS_PLATFORM_API_KEY;
  });
  afterEach(() => {
    delete process.env.ENTITLEMENTS_BACKEND;
    delete process.env.ENTITLEMENTS_PLATFORM_URL;
    delete process.env.ENTITLEMENTS_PLATFORM_API_KEY;
  });

  it('tope numerico: consume una unidad por llamada y bloquea al alcanzarlo', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    seedSnapshot(TENANT_Q, { llm_calls_month: 2 });
    const mem = memQuotaDb();
    const now = noonOf(2026, 0);

    expect((await checkAndConsumeQuotaStrict(mem, TENANT_Q, 'llm_calls', now)).allowed).toBe(true);
    expect((await checkAndConsumeQuotaStrict(mem, TENANT_Q, 'llm_calls', now)).allowed).toBe(true);
    const third = await checkAndConsumeQuotaStrict(mem, TENANT_Q, 'llm_calls', now);
    expect(third.allowed).toBe(false);
    expect(third).toMatchObject({ used: 2, limit: 2 });
    expect(countOf(mem, TENANT_Q, 'llm_calls')).toBe(2);
  });

  it('tope ilimitado resuelto (self-hosted): permite sin contar', async () => {
    const mem = memQuotaDb();
    const res = await checkAndConsumeQuotaStrict(mem, TENANT_Q, 'llm_calls');
    expect(res.allowed).toBe(true);
    expect(res.limit).toBe(NO_LIMIT);
    expect(countOf(mem, TENANT_Q, 'llm_calls')).toBe(0);
  });

  it('limite irresoluble: BLOQUEA (fail-closed), a diferencia del fail-open general', async () => {
    // El resolver de entitlements frena sus propias excepciones (snapshot o
    // tier gratis), asi que el unico camino a "limite irresoluble" es un
    // getEntitlements que lanza: se simula con un mock del modulo. La
    // referencia real se captura antes: el namespace tiene bindings vivos y
    // tras el mock seguiria apuntando al stub.
    const actualEntitlements = await import('./entitlements');
    const realGetEntitlements = actualEntitlements.getEntitlements;
    mock.module('./entitlements', () => ({
      ...actualEntitlements,
      getEntitlements: async () => {
        throw new Error('plataforma de entitlements caida');
      },
    }));
    try {
      const mem = memQuotaDb();
      const now = noonOf(2026, 0);

      const open = await checkAndConsumeQuota(mem, TENANT_Q, 'llm_calls', now);
      expect(open.allowed).toBe(true); // fail-open comercial: permite.

      const strict = await checkAndConsumeQuotaStrict(mem, TENANT_Q, 'llm_calls', now);
      expect(strict.allowed).toBe(false); // fail-closed del wallet: bloquea.
      expect(countOf(mem, TENANT_Q, 'llm_calls')).toBe(0); // no consumio nada.
    } finally {
      mock.module('./entitlements', () => ({ ...actualEntitlements, getEntitlements: realGetEntitlements }));
      resetEntitlementsCache();
    }
  });
});

describe('e2e: POST /admin/publish/:id con cuota de posts agotada = 429', () => {
  let session = '';
  let csrf = '';
  let draftId = 0;

  function authedRequest(method: string, path: string, body?: string) {
    return app.fetch(new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body,
    }));
  }

  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('quota-e2e', 'Quota E2E', 'quota-e2e') ON CONFLICT(slug) DO NOTHING").run();
    seedSnapshot(TENANT_E2E, { posts_month: 0 });

    const user = await createUser('quota-e2e-user', 'TestPass1234!!!', 'admin', undefined, true, TENANT_E2E);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const created = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = created.session;
    csrf = created.csrf;

    const result = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status, created_at, updated_at, tenant_id)
      VALUES ('Quota E2E draft', 'Contenido de prueba', 'post', 'approved', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?)
    `).run(TENANT_E2E);
    draftId = Number(result.lastInsertRowid);
  });

  afterAll(() => {
    delete process.env.ENTITLEMENTS_BACKEND;
    resetEntitlementsCache();
    clearSnapshots(TENANT_E2E);
  });

  it('el tenant con posts_month=0 recibe 429 y mensaje humano', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    resetEntitlementsCache();
    const res = await authedRequest('POST', `/admin/publish/${draftId}`, 'publish_when=now');
    expect(res.status).toBe(429);
    const text = await res.text();
    expect(text).toContain('Llegaste al límite de publicaciones de tu plan este mes');
  });
});
