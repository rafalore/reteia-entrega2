/**
 * mcp-accounts.test.ts - Tests de contrato para los tools MCP accounts.list y
 * accounts.test (slice S4 del workflow multi-tenant/MCP, contrato §5.2).
 *
 * Cubre: tools listados (y accounts.publish ausente), shape de accounts.list
 * con cuentas seedeadas de 2 redes, filtro por tenant (MCP_TENANT_ID scoping
 * del server-to-server), accounts.test ok / no-implementado / not-found, y el
 * arg-firewall de zod (args inválidos = 400, nunca 5xx).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db } from './db';

process.env.MCP_API_KEY = 'test-key';
process.env.PORT = '0';

import { createMcpServer } from './mcp/server';

/** API key compartida de los requests MCP de esta suite. */
const API_KEY = 'test-key';
/** Prefijo de nombres para las cuentas seedeadas (cleanup por LIKE). */
const SEED_PREFIX = 'mcp-acct-';

/**
 * makeServer - Crea un servidor MCP con API key y tenant opcional.
 *
 * @param tenantId - Tenant para el scoping del server-to-server (opcional).
 * @returns Instancia de createMcpServer.
 */
function makeServer(tenantId?: string) {
  return createMcpServer({ apiKey: API_KEY, tenantId });
}

/**
 * mcpCall - POST /v1/tools/call autenticado al servidor MCP dado.
 *
 * @param server - Instancia del servidor MCP.
 * @param name - Nombre del tool.
 * @param args - Argumentos del tool.
 * @returns La Response del servidor.
 */
function mcpCall(server: ReturnType<typeof createMcpServer>, name: string, args: unknown) {
  return server.request(new Request('http://localhost/v1/tools/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({ name, arguments: args }),
  }));
}

/**
 * mcpTools - GET /v1/tools/list autenticado al servidor MCP dado.
 *
 * @param server - Instancia del servidor MCP.
 * @returns La Response del servidor.
 */
function mcpTools(server: ReturnType<typeof createMcpServer>) {
  return server.request(new Request('http://localhost/v1/tools/list', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
  }));
}

/**
 * seedLinkedIn - Inserta una cuenta LinkedIn personal de test.
 *
 * @param tenantId - tenant_id de la fila.
 * @param status - Status inicial (default 'active').
 * @returns ID interno de la cuenta creada.
 */
function seedLinkedIn(tenantId: string, status = 'active') {
  const r = db.prepare(
    `INSERT INTO linkedin_accounts (account_type, name, linkedin_id, access_token, refresh_token, expires_at, status, tenant_id)
     VALUES ('personal', ?, 'li-test-1', 'li-token', NULL, '2099-01-01T00:00:00Z', ?, ?)`,
  ).run(`${SEED_PREFIX}linkedin`, status, tenantId);
  return Number(r.lastInsertRowid);
}

/**
 * seedBluesky - Inserta una cuenta Bluesky de test.
 *
 * @param tenantId - tenant_id de la fila.
 * @param status - Status inicial (default 'active').
 * @returns ID interno de la cuenta creada.
 */
function seedBluesky(tenantId: string, status = 'active') {
  const r = db.prepare(
    `INSERT INTO bluesky_accounts (handle, app_password, status, tenant_id)
     VALUES (?, 'pass', ?, ?)`,
  ).run(`${SEED_PREFIX}bsky.test`, status, tenantId);
  return Number(r.lastInsertRowid);
}

/**
 * seedTwitter - Inserta una cuenta Twitter de test (red sin test implementado).
 *
 * @param tenantId - tenant_id de la fila.
 * @returns ID interno de la cuenta creada.
 */
function seedTwitter(tenantId: string) {
  const r = db.prepare(
    `INSERT INTO twitter_accounts (name, username, access_token, status, tenant_id)
     VALUES (?, 'mcp_acct_tw', 'tw-token', 'active', ?)`,
  ).run(`${SEED_PREFIX}twitter`, tenantId);
  return Number(r.lastInsertRowid);
}

/** cleanupSeeds - Borra las cuentas seedeadas por esta suite. */
function cleanupSeeds() {
  db.prepare(`DELETE FROM linkedin_accounts WHERE name LIKE '${SEED_PREFIX}%'`).run();
  db.prepare(`DELETE FROM bluesky_accounts WHERE handle LIKE '${SEED_PREFIX}%'`).run();
  db.prepare(`DELETE FROM twitter_accounts WHERE name LIKE '${SEED_PREFIX}%'`).run();
}

/** originalFetch - fetch real para restaurar después de los stubs. */
const originalFetch = globalThis.fetch;

/** beforeAll / afterAll / beforeEach - Limpieza de seeds y de stubs de fetch. */
beforeAll(() => cleanupSeeds());
afterAll(() => {
  cleanupSeeds();
  globalThis.fetch = originalFetch;
});
beforeEach(() => {
  cleanupSeeds();
  globalThis.fetch = originalFetch;
});

/**
 * MCP accounts tools — contrato §5.2
 *
 * Verifica que accounts.list y accounts.test estén listados, que accounts.publish
 * NO exista, y que el allowlist del server filtre ambos tools.
 */
describe('MCP accounts tools — contrato §5.2', () => {
  it('tools/list incluye accounts.list y accounts.test, y NO accounts.publish', async () => {
    const res = await mcpTools(makeServer());
    expect(res.status).toBe(200);
    const data = await res.json();
    const names = data.result.tools.map((t: any) => t.name);
    expect(names).toContain('accounts.list');
    expect(names).toContain('accounts.test');
    expect(names).not.toContain('accounts.publish');
  });

  it('accounts.* respeta el allowlist del servidor', async () => {
    const server = createMcpServer({ apiKey: API_KEY, allowedTools: ['accounts.list'] });
    const res = await mcpCall(server, 'accounts.test', { id: 1 });
    expect(res.status).toBe(403);
  });
});

/**
 * MCP accounts.list
 *
 * Valida el shape del contrato y el mapeo de status (active → valid,
 * expired → expired) con cuentas seedeadas de dos redes.
 */
describe('MCP accounts.list', () => {
  it('devuelve el shape del contrato con cuentas de 2 redes (owner legacy)', async () => {
    const liId = seedLinkedIn('default');
    const bsId = seedBluesky('default', 'expired');

    const res = await mcpCall(makeServer(), 'accounts.list', {});
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(false);
    const accounts = JSON.parse(data.result.content[0].text);
    expect(Array.isArray(accounts)).toBe(true);

    const li = accounts.find((a: any) => a.network === 'linkedin_personal' && a.id === liId);
    expect(li).toBeDefined();
    expect(li.label).toBe(`${SEED_PREFIX}linkedin`);
    expect(li.status).toBe('valid');
    expect(li.last_test_at).toBeNull();

    const bs = accounts.find((a: any) => a.network === 'bluesky' && a.id === bsId);
    expect(bs).toBeDefined();
    expect(bs.label).toBe(`${SEED_PREFIX}bsky.test`);
    expect(bs.status).toBe('expired');

    for (const a of accounts) {
      expect(Object.keys(a).sort()).toEqual(['id', 'label', 'last_test_at', 'network', 'status']);
    }
  });
});

/**
 * MCP accounts.list — scoping de tenant
 *
 * Con MCP_TENANT_ID definido (tenantId del servidor) las queries filtran
 * fail-closed: el server solo ve cuentas de su tenant.
 */
describe('MCP accounts.list — scoping de tenant', () => {
  it('con tenant definido solo ve cuentas de ese tenant', async () => {
    const ownId = seedLinkedIn('mcp-tenant-a');
    seedLinkedIn('mcp-tenant-b');

    const res = await mcpCall(makeServer('mcp-tenant-a'), 'accounts.list', {});
    expect(res.status).toBe(200);
    const data = await res.json();
    const accounts = JSON.parse(data.result.content[0].text);
    const liAccounts = accounts.filter((a: any) => a.network === 'linkedin_personal');
    expect(liAccounts.length).toBe(1);
    expect(liAccounts[0].id).toBe(ownId);
  });

  it('con otro tenant no ve la cuenta (fail-closed, no hay cross-tenant)', async () => {
    seedLinkedIn('mcp-tenant-a');

    const res = await mcpCall(makeServer('mcp-tenant-b'), 'accounts.list', {});
    expect(res.status).toBe(200);
    const data = await res.json();
    const accounts = JSON.parse(data.result.content[0].text);
    expect(accounts.filter((a: any) => a.network === 'linkedin_personal').length).toBe(0);
  });

  it('sin tenant definido ve cuentas de todos los tenants (owner legacy)', async () => {
    seedLinkedIn('mcp-tenant-a');
    seedLinkedIn('mcp-tenant-b');

    const res = await mcpCall(makeServer(), 'accounts.list', {});
    expect(res.status).toBe(200);
    const data = await res.json();
    const accounts = JSON.parse(data.result.content[0].text);
    expect(accounts.filter((a: any) => a.network === 'linkedin_personal' && String(a.label ?? '').startsWith(SEED_PREFIX)).length).toBe(2);
  });
});

/**
 * MCP accounts.test
 *
 * Cubre el ok (con fetch stubbed), la red no implementada, el not-found (404)
 * y el arg-firewall de zod (id inválido = 400, network inválida = 400).
 */
describe('MCP accounts.test', () => {
  it('ok: dispara el test real de la cuenta (LinkedIn personal)', async () => {
    const id = seedLinkedIn('default');

    // Stub de fetch: testLinkedInConnection hace un solo GET a /v2/userinfo
    // cuando el token no está vencido (expires_at 2099 en el seed).
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      text: async () => '',
      json: async () => ({ sub: 'urn:li:person:123', name: 'Test User' }),
    })) as any;

    const res = await mcpCall(makeServer(), 'accounts.test', { id });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(false);
    const parsed = JSON.parse(data.result.content[0].text);
    expect(parsed.ok).toBe(true);
    expect(parsed.detail).toContain('Perfil personal OK');
  });

  it('red sin test implementado devuelve ok=false con detalle (nunca 5xx)', async () => {
    const id = seedTwitter('default');

    const res = await mcpCall(makeServer(), 'accounts.test', { id, network: 'twitter' });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(false);
    const parsed = JSON.parse(data.result.content[0].text);
    expect(parsed.ok).toBe(false);
    expect(parsed.detail).toBe('test no implementado para twitter');
  });

  it('not-found: id inexistente devuelve 404', async () => {
    const res = await mcpCall(makeServer(), 'accounts.test', { id: 999999999 });
    expect(res.status).toBe(404);
    const data = await res.json();
    expect(data.error.code).toBe(404);
  });

  it('not-found cross-tenant: la cuenta de otro tenant no es visible (404)', async () => {
    const id = seedLinkedIn('mcp-tenant-b');
    const res = await mcpCall(makeServer('mcp-tenant-a'), 'accounts.test', { id });
    expect(res.status).toBe(404);
  });

  it('arg-firewall: id inválido = 400 y network inválida = 400', async () => {
    const resBadId = await mcpCall(makeServer(), 'accounts.test', { id: -5 });
    expect(resBadId.status).toBe(400);

    const resBadNetwork = await mcpCall(makeServer(), 'accounts.test', { id: 1, network: 'noexiste' });
    expect(resBadNetwork.status).toBe(400);
  });
});

/**
 * MCP allowlist estricta para scope tenant — contrato SgChat (MSG 20/23)
 *
 * Un servidor MCP con MCP_TENANT_ID solo expone y solo ejecuta
 * accounts.list / accounts.test / entitlements.get. get_account_credentials
 * (cleartext) y social_reply (write) quedan bloqueados con 403, junto a
 * cualquier otro tool fuera de la allowlist. El owner legacy (sin tenant)
 * conserva todo. Fail-closed.
 */
describe('MCP tenant allowlist — hardening contrato SgChat', () => {
  it('scope tenant: social_reply bloqueado con 403', async () => {
    const res = await mcpCall(makeServer('mcp-tenant-a'), 'social_reply', {
      platform: 'google_business',
      target_id: 1,
      text: 'respuesta de test',
    });
    expect(res.status).toBe(403);
  });

  it('scope tenant: get_account_credentials bloqueado con 403 (nunca cleartext)', async () => {
    const res = await mcpCall(makeServer('mcp-tenant-a'), 'get_account_credentials', {
      platform: 'linkedin_personal',
    });
    expect(res.status).toBe(403);
  });

  it('scope tenant: cualquier tool fuera de la allowlist = 403 (guard_check, list_drafts, generate_content)', async () => {
    for (const name of ['guard_check', 'list_drafts', 'generate_content']) {
      const res = await mcpCall(makeServer('mcp-tenant-a'), name, {});
      expect(res.status).toBe(403);
    }
  });

  it('scope tenant: tools/list solo expone la allowlist estricta', async () => {
    const res = await mcpTools(makeServer('mcp-tenant-a'));
    expect(res.status).toBe(200);
    const data = await res.json();
    const names = data.result.tools.map((t: any) => t.name).sort();
    expect(names).toEqual(['accounts.list', 'accounts.test', 'entitlements.get']);
  });

  it('owner legacy (sin tenant): tools/list sigue exponiendo todo y get_account_credentials no se bloquea', async () => {
    const res = await mcpTools(makeServer());
    expect(res.status).toBe(200);
    const data = await res.json();
    const names = data.result.tools.map((t: any) => t.name);
    expect(names).toContain('get_account_credentials');
    expect(names).toContain('social_reply');
    expect(names).toContain('entitlements.get');
  });
});

/**
 * MCP entitlements.get — shape firmado entitlements.get.v1
 *
 * Solo lectura, sin argumentos; resuelve siempre para el tenant del servidor
 * (scope fijado por MCP_TENANT_ID, no por el llamador). Fail-safe: sin datos
 * del tenant cae al tier gratis, nunca fail-open.
 */
describe('MCP entitlements.get', () => {
  it('scope tenant: devuelve el shape v1 para su propio tenant', async () => {
    const res = await mcpCall(makeServer('mcp-tenant-a'), 'entitlements.get', {});
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(false);
    const parsed = JSON.parse(data.result.content[0].text);
    expect(parsed.schema_version).toBe('entitlements.get.v1');
    expect(parsed.tenant_id).toBe('mcp-tenant-a');
    expect(['active', 'suspended']).toContain(parsed.status);
    expect(typeof parsed.plan).toBe('string');
    expect(typeof parsed.flags).toBe('object');
    expect(parsed.partner_id === null || typeof parsed.partner_id === 'string').toBe(true);
    expect(Number.isNaN(Date.parse(parsed.fetched_at))).toBe(false);
    // Plan según licencia local del servidor (standalone deriva del tier instalado).
    expect(parsed.plan.length).toBeGreaterThan(0);
    expect(typeof parsed.flags.tenant_active).toBe('boolean');
  });

  it('dos tenants distintos resuelven entitlements distintos (scope aislado)', async () => {
    const resA = await mcpCall(makeServer('mcp-tenant-a'), 'entitlements.get', {});
    const resB = await mcpCall(makeServer('mcp-tenant-b'), 'entitlements.get', {});
    const entA = JSON.parse((await resA.json()).result.content[0].text);
    const entB = JSON.parse((await resB.json()).result.content[0].text);
    expect(entA.tenant_id).toBe('mcp-tenant-a');
    expect(entB.tenant_id).toBe('mcp-tenant-b');
  });

  it('owner legacy: resuelve sin error (plan owner, todo habilitado)', async () => {
    const res = await mcpCall(makeServer(), 'entitlements.get', {});
    expect(res.status).toBe(200);
    const parsed = JSON.parse((await res.json()).result.content[0].text);
    expect(parsed.schema_version).toBe('entitlements.get.v1');
    expect(parsed.plan).toBe('owner');
    expect(parsed.flags.white_label).toBe(true);
  });
});

/**
 * MCP arg strictness — CW-163
 *
 * Todos los toolArgumentSchemas son .strict(): una clave desconocida en los
 * argumentos se rechaza con 422 Unprocessable Entity (nunca llega al handler).
 * Las violaciones de tipo/shape siguen devolviendo 400 (contrato existente).
 */
describe('MCP tool arguments strict mode (CW-163)', () => {
  it('clave desconocida en accounts.test = 422', async () => {
    const res = await mcpCall(makeServer(), 'accounts.test', { id: 1, extra_flag: true });
    expect(res.status).toBe(422);
    const data = await res.json();
    expect(data.error.code).toBe(422);
  });

  it('clave desconocida en create_draft (args válidos + smuggled key) = 422', async () => {
    const res = await mcpCall(makeServer(), 'create_draft', {
      title: 'Título',
      content: 'Contenido',
      content_type: 'post',
      internal_override: 'smuggled',
    });
    expect(res.status).toBe(422);
  });

  it('clave desconocida en tenant.enable = 422 (schemas tenant strict)', async () => {
    const res = await mcpCall(makeServer(), 'tenant.enable', {
      idempotency_key: 'cw163-strict-1',
      plan: 'pro',
      surprise: 'nope',
    });
    expect(res.status).toBe(422);
  });

  it('tool sin args sigue aceptando {} (strict no rompe el vacío)', async () => {
    const res = await mcpCall(makeServer(), 'accounts.list', {});
    expect(res.status).toBe(200);
  });

  it('violación de tipo sigue siendo 400 (no 422)', async () => {
    const res = await mcpCall(makeServer(), 'accounts.test', { id: 'no-es-numero' });
    expect(res.status).toBe(400);
  });
});
