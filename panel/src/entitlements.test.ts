/*
 * entitlements.test.ts - Tests del slice S2 (resolver de entitlements 2 backends).
 *
 * Cubre:
 *   - Seleccion de backend por env/opciones (standalone default, platform).
 *   - Backend standalone: licencia ausente = todo habilitado (espejo de
 *     hasFeature), flags del contrato presentes, limits -> flags numericos.
 *   - Backend platform: shape MCP entitlements.get (workflow §5.1), snapshot
 *     persistido, fail-safe (caida/timeout/403 -> snapshot fresco -> tier
 *     gratis), NUNCA fail-open, suspended bloquea.
 *   - Backend platform via MCP Odoo (slice S3): ODOO_MCP_URL definido -> pull
 *     directo por tools/call (tool/auth/timeout por env), snake/camel
 *     normalizado, misma cadena fail-safe; sin ODOO_MCP_URL -> REST actual.
 *   - Dueño (isOwner) siempre resuelve todo habilitado.
 *   - Gate por tenant (features.ts): feature on/off segun flags del tenant,
 *     sin cambios de comportamiento sin tenant (rutas publicas/tests).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, afterAll, afterEach } from 'bun:test';
import { Hono } from 'hono';
import {
  getEntitlements,
  resetEntitlementsCache,
  FREE_TIER_FLAGS,
  BUNDLE_FLAGS,
  type TenantEntitlements,
} from './entitlements';
import { featureGateMiddleware, tenantAllowsFeature } from './features';
import { db } from './db';
import type { TenantContext } from './tenant';

const TENANT_X = 'ent-x';
const TENANT_Y = 'ent-y';

const ctxX: TenantContext = { tenantId: TENANT_X, partnerId: null, isOwner: false };
const ctxY: TenantContext = { tenantId: TENANT_Y, partnerId: 'partner-1', isOwner: false };
const ctxOwner: TenantContext = { tenantId: null, partnerId: null, isOwner: true };

const PLATFORM_URL = 'http://entitlements.test/get';

function platformResponse(
  overrides: Record<string, unknown> = {},
  status = 200
): typeof fetch {
  const body = {
    schema_version: 1,
    tenant_id: TENANT_X,
    status: 'active',
    plan: 'growth',
    flags: { blog_content: true, social_networks: 5, white_label: true },
    partner_id: 'partner-9',
    fetched_at: new Date().toISOString(),
    ...overrides,
  };
  return (() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
    )) as unknown as typeof fetch;
}

function failingFetcher(message = 'network down'): typeof fetch {
  return (() => Promise.reject(new Error(message))) as unknown as typeof fetch;
}

function clearSnapshots(tenantId: string) {
  db.prepare('DELETE FROM entitlement_snapshots WHERE tenant_id = ?').run(tenantId);
}

function seedSnapshot(tenantId: string, ent: TenantEntitlements) {
  db.prepare(
    `INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at)
     VALUES (?, ?, ?)
     ON CONFLICT(tenant_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`
  ).run(tenantId, JSON.stringify(ent), new Date(ent.fetchedAt).toISOString());
}

describe('entitlements: seleccion de backend y standalone', () => {
  beforeEach(() => {
    resetEntitlementsCache();
    delete process.env.ENTITLEMENTS_BACKEND;
    delete process.env.RETEIA_LICENSE_TOKEN;
    delete process.env.RETEIA_LICENSE_PUBLIC_KEY;
  });

  it('default: backend standalone derivado del estado local perpetuo', async () => {
    // Licencia perpetua: espejo de hasFeature -> todo permitido, tier owner.
    const ent = await getEntitlements(TENANT_X, ctxX);
    expect(ent.status).toBe('active');
    expect(ent.plan).toBe('owner');
    expect(ent.flags.tenant_active).toBe(true);
    expect(ent.flags.blog_content).toBe(true);
    expect(ent.flags.white_label).toBe(true);
    expect(ent.flags.social_networks).toBe(Number.MAX_SAFE_INTEGER);
    expect(ent.flags.users_seats).toBe(Number.MAX_SAFE_INTEGER);
    expect(ent.partnerId).toBeNull();
  });

  it('ENV ENTITLEMENTS_BACKEND=platform selecciona el backend plataforma', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    try {
      const ent = await getEntitlements(TENANT_X, ctxX, { fetcher: platformResponse() });
      expect(ent.plan).toBe('growth');
      expect(ent.partnerId).toBe('partner-9');
      expect(ent.flags.social_networks).toBe(5);
    } finally {
      delete process.env.ENTITLEMENTS_PLATFORM_URL;
      delete process.env.ENTITLEMENTS_BACKEND;
    }
  });

  it('flags del contrato firmado presentes en el tier gratis', () => {
    for (const flag of BUNDLE_FLAGS) {
      expect(FREE_TIER_FLAGS).toHaveProperty(flag);
    }
    // NUNCA fail-open: el tier gratis no habilita capacidades de pago.
    expect(FREE_TIER_FLAGS.white_label).toBe(false);
    expect(FREE_TIER_FLAGS.social_networks).toBe(0);
    expect(FREE_TIER_FLAGS.tenant_active).toBe(true);
  });

  it('dueno (isOwner) resuelve todo habilitado en cualquier backend', async () => {
    const ent = await getEntitlements('owner', ctxOwner, {
      backend: 'platform',
      fetcher: failingFetcher(),
    });
    expect(ent.status).toBe('active');
    expect(ent.plan).toBe('owner');
    expect(Object.values(ent.flags).every((v) => v === true || v === Number.MAX_SAFE_INTEGER)).toBe(true);
  });
});

describe('entitlements: backend platform (shape MCP entitlements.get)', () => {
  beforeEach(() => {
    resetEntitlementsCache();
    clearSnapshots(TENANT_X);
    clearSnapshots(TENANT_Y);
    delete process.env.ODOO_MCP_URL;
  });
  afterEach(() => {
    delete process.env.ENTITLEMENTS_PLATFORM_URL;
    delete process.env.ENTITLEMENTS_PLATFORM_API_KEY;
  });

  it('mapea la respuesta del contrato y persiste el snapshot', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: platformResponse(),
    });
    expect(ent.tenantId).toBe(TENANT_X);
    expect(ent.status).toBe('active');
    expect(ent.plan).toBe('growth');
    expect(ent.flags.blog_content).toBe(true);
    expect(ent.flags.white_label).toBe(true);

    const row = db
      .prepare('SELECT payload FROM entitlement_snapshots WHERE tenant_id = ?')
      .get(TENANT_X) as { payload: string } | undefined;
    expect(row).toBeDefined();
    const saved = JSON.parse(row!.payload) as TenantEntitlements;
    expect(saved.plan).toBe('growth');
  });

  it('respuesta 403 (fuera de scope): fail-closed a tier gratis, sin flags vacios', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: platformResponse({}, 403),
    });
    expect(ent.status).toBe('active');
    expect(ent.plan).toBe('free');
    expect(ent.flags.white_label).toBe(false);
    expect(ent.flags.blog_content).toBe(false);
    expect(Object.keys(ent.flags)).toEqual(expect.arrayContaining([...BUNDLE_FLAGS]));
  });

  it('plataforma caida + snapshot fresco = ultimo snapshot cacheado', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    const snapshot: TenantEntitlements = {
      tenantId: TENANT_X,
      status: 'active',
      plan: 'pro',
      flags: { ...FREE_TIER_FLAGS, blog_content: true, social_networks: 10, white_label: true },
      partnerId: 'partner-9',
      fetchedAt: Date.now() - 5_000, // fresco (TTL default 60s)
    };
    seedSnapshot(TENANT_X, snapshot);

    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: failingFetcher(),
    });
    expect(ent.plan).toBe('pro');
    expect(ent.flags.white_label).toBe(true);
    expect(ent.flags.social_networks).toBe(10);
  });

  it('plataforma caida + snapshot VENCIDO (fetched_at+TTL) = tier gratis', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    const stale: TenantEntitlements = {
      tenantId: TENANT_X,
      status: 'active',
      plan: 'pro',
      flags: { ...FREE_TIER_FLAGS, white_label: true },
      partnerId: null,
      fetchedAt: Date.now() - 120_000, // vencido contra el TTL de 60s
    };
    seedSnapshot(TENANT_X, stale);

    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: failingFetcher(),
    });
    expect(ent.plan).toBe('free');
    // NUNCA fail-open: no hereda el white_label del snapshot vencido.
    expect(ent.flags.white_label).toBe(false);
  });

  it('plataforma caida + cache-miss = tier gratis (degradado pero usable)', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: failingFetcher(),
    });
    expect(ent.status).toBe('active');
    expect(ent.plan).toBe('free');
    expect(ent.flags.tenant_active).toBe(true);
    expect(ent.flags.users_seats).toBe(1);
    expect(ent.flags.white_label).toBe(false);
  });

  it('sin ENTITLEMENTS_PLATFORM_URL configurado: fail-safe a tier gratis', async () => {
    delete process.env.ENTITLEMENTS_PLATFORM_URL;
    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: platformResponse(),
    });
    expect(ent.plan).toBe('free');
  });

  it('flags ausentes en la respuesta: default fail-closed al tier gratis por flag', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: platformResponse({ flags: { blog_content: true } }),
    });
    expect(ent.flags.blog_content).toBe(true);
    expect(ent.flags.white_label).toBe(false); // ausente -> tier gratis
    expect(ent.flags.social_networks).toBe(0);
  });

  it('tenant suspended desde la plataforma: status suspended', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: platformResponse({ status: 'suspended', plan: 'growth' }),
    });
    expect(ent.status).toBe('suspended');
  });

  it('respuesta con shape invalido (status desconocido): fail-safe', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: platformResponse({ status: 'weird' }),
    });
    expect(ent.plan).toBe('free');
  });

  it('usa cache en memoria dentro del TTL (un solo fetch)', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    let calls = 0;
    const counting = (() => {
      calls++;
      return platformResponse()('', {} as any);
    }) as unknown as typeof fetch;
    const opts = { backend: 'platform' as const, fetcher: counting };
    await getEntitlements(TENANT_Y, ctxY, opts);
    await getEntitlements(TENANT_Y, ctxY, opts);
    expect(calls).toBe(1);
  });
});

describe('entitlements: backend platform via MCP Odoo (slice S3)', () => {
  const ODOO_MCP_URL = 'http://odoo-mcp.test';

  // Shape v1 del contrato (snake_case) envuelto en envelope MCP estandar.
  function mcpResponse(
    overrides: Record<string, unknown> = {},
    status = 200
  ): typeof fetch {
    const result = {
      schema_version: 1,
      tenant_id: TENANT_X,
      status: 'active',
      plan: 'pro',
      flags: {
        blog_content: true,
        social_networks: 7,
        users_seats: 3,
        llm_calls_month: 500,
        posts_month: 100,
        white_label: true,
      },
      partner_id: 'partner-7',
      fetched_at: new Date().toISOString(),
      ...overrides,
    };
    return (() =>
      Promise.resolve(
        new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), {
          status,
          headers: { 'Content-Type': 'application/json' },
        })
      )) as unknown as typeof fetch;
  }

  function freshSnapshot(plan = 'pro'): TenantEntitlements {
    return {
      tenantId: TENANT_X,
      status: 'active',
      plan,
      flags: { ...FREE_TIER_FLAGS, blog_content: true, white_label: true },
      partnerId: 'partner-7',
      fetchedAt: Date.now() - 5_000, // fresco (TTL default 60s)
    };
  }

  beforeEach(() => {
    resetEntitlementsCache();
    clearSnapshots(TENANT_X);
    clearSnapshots(TENANT_Y);
    delete process.env.ODOO_MCP_URL;
    delete process.env.ODOO_MCP_API_KEY;
    delete process.env.ODOO_MCP_TOOL;
    delete process.env.ODOO_MCP_TIMEOUT_MS;
    delete process.env.ENTITLEMENTS_PLATFORM_URL;
  });

  it('ODOO_MCP_URL definido: pull MCP mapeado (flags numericos preservados)', async () => {
    process.env.ODOO_MCP_URL = ODOO_MCP_URL;
    process.env.ODOO_MCP_API_KEY = 'odoo-key-123';
    process.env.ODOO_MCP_TOOL = 'entitlements.get';

    let requestUrl = '';
    let authHeader = '';
    let requestBody: any = null;
    const recording = ((url: any, init: any) => {
      requestUrl = String(url);
      authHeader = String(init?.headers?.Authorization || '');
      requestBody = JSON.parse(String(init?.body));
      return mcpResponse()(url, init);
    }) as unknown as typeof fetch;

    const ent = await getEntitlements(TENANT_X, ctxX, { backend: 'platform', fetcher: recording });

    // Llamado MCP directo: tools/call con tool, argumento tenant_id y Bearer.
    expect(requestUrl).toBe(`${ODOO_MCP_URL}/v1/tools/call`);
    expect(authHeader).toBe('Bearer odoo-key-123');
    expect(requestBody).toEqual({ name: 'entitlements.get', arguments: { tenant_id: TENANT_X } });

    expect(ent.tenantId).toBe(TENANT_X);
    expect(ent.status).toBe('active');
    expect(ent.plan).toBe('pro');
    expect(ent.partnerId).toBe('partner-7');
    // Flags numericos preservados como number (topes de plan).
    expect(ent.flags.social_networks).toBe(7);
    expect(ent.flags.users_seats).toBe(3);
    expect(ent.flags.llm_calls_month).toBe(500);
    expect(ent.flags.posts_month).toBe(100);
    expect(ent.flags.white_label).toBe(true);

    // Snapshot persistido como en el backend REST.
    const row = db
      .prepare('SELECT payload FROM entitlement_snapshots WHERE tenant_id = ?')
      .get(TENANT_X) as { payload: string } | undefined;
    expect(row).toBeDefined();
    expect((JSON.parse(row!.payload) as TenantEntitlements).plan).toBe('pro');
  });

  it('respuesta camelCase (tenantId, partnerId, fetchedAt) sin envelope: normaliza igual', async () => {
    process.env.ODOO_MCP_URL = ODOO_MCP_URL;
    const camel = {
      tenantId: TENANT_X,
      status: 'active',
      plan: 'growth',
      flags: { blog_content: true, social_networks: 2 },
      partnerId: 'partner-2',
      fetchedAt: Date.now(),
    };
    const fetcher = (() =>
      Promise.resolve(
        new Response(JSON.stringify(camel), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )) as unknown as typeof fetch;

    const ent = await getEntitlements(TENANT_X, ctxX, { backend: 'platform', fetcher });
    expect(ent.tenantId).toBe(TENANT_X);
    expect(ent.plan).toBe('growth');
    expect(ent.partnerId).toBe('partner-2');
    expect(ent.flags.social_networks).toBe(2);
  });

  it('Odoo responde 500 + snapshot fresco = ultimo snapshot (fail-safe)', async () => {
    process.env.ODOO_MCP_URL = ODOO_MCP_URL;
    seedSnapshot(TENANT_X, freshSnapshot());

    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: mcpResponse({}, 500),
    });
    expect(ent.plan).toBe('pro');
    expect(ent.flags.white_label).toBe(true);
  });

  it('Odoo devuelve JSON invalido sin snapshot = tier gratis (sin excepcion)', async () => {
    process.env.ODOO_MCP_URL = ODOO_MCP_URL;
    const broken = (() =>
      Promise.resolve(new Response('<html>error</html>', { status: 200 }))) as unknown as typeof fetch;

    const ent = await getEntitlements(TENANT_X, ctxX, { backend: 'platform', fetcher: broken });
    expect(ent.status).toBe('active');
    expect(ent.plan).toBe('free');
    expect(ent.flags.tenant_active).toBe(true);
    expect(ent.flags.white_label).toBe(false);
  });

  it('Odoo timeout + snapshot fresco = snapshot (NUNCA excepcion)', async () => {
    process.env.ODOO_MCP_URL = ODOO_MCP_URL;
    process.env.ODOO_MCP_TIMEOUT_MS = '50';
    seedSnapshot(TENANT_X, freshSnapshot());

    const slow = (() =>
      new Promise<Response>((resolve) =>
        setTimeout(
          () => resolve(new Response(JSON.stringify({ status: 'active' }), { status: 200 })),
          500
        )
      )) as unknown as typeof fetch;

    const ent = await getEntitlements(TENANT_X, ctxX, { backend: 'platform', fetcher: slow });
    expect(ent.plan).toBe('pro');
    expect(ent.flags.white_label).toBe(true);
  });

  it('sin ODOO_MCP_URL: conserva el backend REST actual', async () => {
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;

    let requestUrl = '';
    const recording = ((url: any, init: any) => {
      requestUrl = String(url);
      return platformResponse()(url, init);
    }) as unknown as typeof fetch;

    const ent = await getEntitlements(TENANT_X, ctxX, { backend: 'platform', fetcher: recording });
    expect(requestUrl).toBe(PLATFORM_URL);
    expect(ent.plan).toBe('growth');
    expect(ent.partnerId).toBe('partner-9');
    expect(ent.flags.social_networks).toBe(5);
  });

  it('tenant suspended desde Odoo: status suspended', async () => {
    process.env.ODOO_MCP_URL = ODOO_MCP_URL;
    const ent = await getEntitlements(TENANT_X, ctxX, {
      backend: 'platform',
      fetcher: mcpResponse({ status: 'suspended', plan: 'pro' }),
    });
    expect(ent.status).toBe('suspended');
    expect(tenantAllowsFeature(ent, 'rss_feeds')).toBe(false);
  });

  it('usa cache en memoria dentro del TTL (un solo tools/call)', async () => {
    process.env.ODOO_MCP_URL = ODOO_MCP_URL;
    let calls = 0;
    const counting = ((url: any, init: any) => {
      calls++;
      return mcpResponse()(url, init);
    }) as unknown as typeof fetch;
    const opts = { backend: 'platform' as const, fetcher: counting };
    await getEntitlements(TENANT_Y, ctxY, opts);
    await getEntitlements(TENANT_Y, ctxY, opts);
    expect(calls).toBe(1);
  });
});

describe('tenantAllowsFeature (flags on/off del contrato)', () => {
  const base: TenantEntitlements = {
    tenantId: TENANT_X,
    status: 'active',
    plan: 'growth',
    flags: { ...FREE_TIER_FLAGS, blog_content: true, social_networks: 2 },
    partnerId: null,
    fetchedAt: Date.now(),
  };

  it('tenant suspended bloquea todo (fail-closed)', () => {
    const suspended = { ...base, status: 'suspended' as const };
    expect(tenantAllowsFeature(suspended, 'rss_feeds')).toBe(false);
    expect(tenantAllowsFeature(suspended, 'campaigns')).toBe(false);
    expect(tenantAllowsFeature(suspended, 'reports')).toBe(false);
  });

  it('flag booleana off bloquea la feature mapeada', () => {
    expect(tenantAllowsFeature(base, 'rss_feeds')).toBe(true); // blog_content: true
    const noBlog = { ...base, flags: { ...base.flags, blog_content: false } };
    expect(tenantAllowsFeature(noBlog, 'rss_feeds')).toBe(false);
    expect(tenantAllowsFeature(noBlog, 'link_in_bio')).toBe(false);
  });

  it('flag numerico 0 bloquea; > 0 habilita', () => {
    const noSocial = { ...base, flags: { ...base.flags, social_networks: 0 } };
    expect(tenantAllowsFeature(noSocial, 'social_inbox')).toBe(false);
    expect(tenantAllowsFeature(base, 'social_inbox')).toBe(true);
  });

  it('features sin flag propio se rigen por tenant_active', () => {
    expect(base.flags.tenant_active).toBe(true);
    expect(tenantAllowsFeature(base, 'reports')).toBe(true);
    const inactive = { ...base, flags: { ...base.flags, tenant_active: false } };
    expect(tenantAllowsFeature(inactive, 'reports')).toBe(false);
  });
});

describe('featureGateMiddleware por tenant (S2)', () => {
  let originalFetch: typeof fetch;

  beforeEach(() => {
    resetEntitlementsCache();
    clearSnapshots(TENANT_X);
    clearSnapshots(TENANT_Y);
    originalFetch = globalThis.fetch;
    process.env.ENTITLEMENTS_PLATFORM_URL = PLATFORM_URL;
    delete process.env.ODOO_MCP_URL;
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env.ENTITLEMENTS_PLATFORM_URL;
    delete process.env.ENTITLEMENTS_BACKEND;
  });

  function buildApp(ctx: TenantContext | null) {
    const app = new Hono();
    if (ctx) {
      app.use('/admin/*', async (c: any, next) => {
        c.set('tenantContext', ctx);
        await next();
      });
    }
    app.use('/admin/*', featureGateMiddleware());
    app.get('/admin/rss-feeds', (c) => c.text('ok'));
    return app;
  }

  it('tenant con flag on (blog_content) accede a /admin/rss-feeds', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    globalThis.fetch = platformResponse({
      tenant_id: TENANT_X,
      flags: { ...FREE_TIER_FLAGS, blog_content: true },
    });
    const res = await buildApp(ctxX).request('/admin/rss-feeds', { method: 'GET' });
    expect(res.status).toBe(200);
  });

  it('tenant con flag off (blog_content false) recibe 403', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    globalThis.fetch = platformResponse({
      tenant_id: TENANT_X,
      flags: { ...FREE_TIER_FLAGS, blog_content: false },
    });
    const res = await buildApp(ctxX).request('/admin/rss-feeds', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    expect(res.status).toBe(403);
    const json = (await res.json()) as any;
    expect(json.feature).toBe('rss_feeds');
  });

  it('tenant suspended recibe 403 aunque el flag este on', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    globalThis.fetch = platformResponse({
      tenant_id: TENANT_X,
      status: 'suspended',
      flags: { ...FREE_TIER_FLAGS, blog_content: true },
    });
    const res = await buildApp(ctxX).request('/admin/rss-feeds', { method: 'GET' });
    expect(res.status).toBe(403);
  });

  it('plataforma caida: cache-miss = tier gratis, flag de pago bloqueado (403)', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    globalThis.fetch = failingFetcher();
    const res = await buildApp(ctxX).request('/admin/rss-feeds', { method: 'GET' });
    expect(res.status).toBe(403); // blog_content false en tier gratis
  });

  it('dueño (isOwner) pasa el gate aunque la plataforma lo niegue todo', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    globalThis.fetch = platformResponse({ status: 'suspended', flags: {} });
    const res = await buildApp(ctxOwner).request('/admin/rss-feeds', { method: 'GET' });
    expect(res.status).toBe(200);
  });

  it('sin tenantContext (ruta publica/tests): comportamiento actual intacto', async () => {
    delete process.env.ENTITLEMENTS_BACKEND; // standalone
    delete process.env.RETEIA_LICENSE_TOKEN;
    delete process.env.RETEIA_LICENSE_PUBLIC_KEY;
    const res = await buildApp(null).request('/admin/rss-feeds', { method: 'GET' });
    expect(res.status).toBe(200); // licencia ausente = permitido (espejo hasFeature)
  });
});
