/*
 * tenant.test.ts - Tests del slice S1 (base multi-tenant).
 *
 * Cubre: helpers fail-closed de src/tenant.ts (null tenant = throw, filtro
 * automatico cross-tenant, dueno ve todo), claims tenant_id/partner_id en el
 * JWT, deny de usuarios sin tenant (403), y el modulo piloto end-to-end
 * (cuentas LinkedIn: crear como tenant A, listar como B no la ve, acceso
 * directo cross-tenant = 403).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll } from 'bun:test';
import { Database } from 'bun:sqlite';
import { SignJWT } from 'jose';
import {
  DEFAULT_TENANT_ID,
  buildTenantContext,
  withTenantFilter,
  tenantIdForInsert,
  dbAllTenant,
  dbGetTenant,
  dbRunTenant,
  belongsToOtherTenant,
  type TenantContext,
} from './tenant';
import { db } from './db';
import { createUser, createSession, verifySession } from './auth';
import { app } from './index';

const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP'; // base32 de ejemplo, evita el redirect a setup-2fa

const ctxTenantA: TenantContext = { tenantId: TENANT_A, partnerId: null, isOwner: false };
const ctxTenantB: TenantContext = { tenantId: TENANT_B, partnerId: null, isOwner: false };
const ctxOwner: TenantContext = { tenantId: null, partnerId: null, isOwner: true };
// Contexto invalido: ni dueno ni tenant (es lo que exige fail-closed).
const ctxNoTenant: TenantContext = { tenantId: null, partnerId: null, isOwner: false };

describe('tenant helpers (fail-closed)', () => {
  // Base en memoria aislada: los helpers reciben la conexion como parametro.
  const mem = new Database(':memory:');
  mem.exec(`
    CREATE TABLE items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      tenant_id TEXT NOT NULL
    );
  `);
  mem.prepare("INSERT INTO items (name, tenant_id) VALUES ('item-a', ?)").run(TENANT_A);
  mem.prepare("INSERT INTO items (name, tenant_id) VALUES ('item-b', ?)").run(TENANT_B);

  it('null tenant (sin ser dueno) lanza error en lectura', () => {
    expect(() => withTenantFilter(ctxNoTenant, 'SELECT * FROM items')).toThrow();
    expect(() => dbAllTenant(mem, ctxNoTenant, 'SELECT * FROM items')).toThrow();
    expect(() => dbGetTenant(mem, ctxNoTenant, 'SELECT * FROM items WHERE id = ?', [1])).toThrow();
    expect(() => dbRunTenant(mem, ctxNoTenant, 'DELETE FROM items WHERE id = ?', [1])).toThrow();
    expect(() => tenantIdForInsert(ctxNoTenant)).toThrow();
  });

  it('filtro automatico: tenant A no ve datos de tenant B', () => {
    const rows = dbAllTenant(mem, ctxTenantA, 'SELECT * FROM items ORDER BY id') as { name: string; tenant_id: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('item-a');
    expect(rows[0].tenant_id).toBe(TENANT_A);
  });

  it('el filtro respeta WHERE existente y ORDER BY', () => {
    const filtered = withTenantFilter(ctxTenantB, 'SELECT * FROM items WHERE name != ? ORDER BY id DESC LIMIT 5', ['x']);
    expect(filtered.sql).toContain('WHERE (name != ?) AND tenant_id = ? ORDER BY');
    expect(filtered.params).toEqual(['x', TENANT_B]);
  });

  it('agrega WHERE tenant_id cuando el SQL no tenia WHERE', () => {
    const filtered = withTenantFilter(ctxTenantA, 'SELECT * FROM items');
    expect(filtered.sql).toContain('WHERE tenant_id = ?');
    expect(filtered.params).toEqual([TENANT_A]);
  });

  it('params + ORDER BY + LIMIT: el tenant se bindea en su placeholder (no al final)', () => {
    // Regresion: el placeholder inyectado queda ANTES del ORDER BY/LIMIT, asi
    // que su valor debe ir en esa posicion del array de params. Si se agrega al
    // final, un LIMIT ? recibe el tenant_id (string) y SQLite falla con
    // SQLITE_MISMATCH. Mismo shape que crm/store.ts listQueue/pendingQueueItems.
    const filtered = withTenantFilter(ctxTenantA, 'SELECT * FROM items WHERE name != ? ORDER BY id DESC LIMIT ?', ['zz', 10]);
    expect(filtered.params).toEqual(['zz', TENANT_A, 10]);
    const rows = dbAllTenant(mem, ctxTenantA, 'SELECT * FROM items WHERE name != ? ORDER BY id DESC LIMIT ?', ['zz', 10]) as { name: string; tenant_id: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('item-a');
    expect(rows[0].tenant_id).toBe(TENANT_A);
  });

  it('1013 BOLA: OR in WHERE cannot leak another tenant (read/update/delete)', () => {
    const rows = dbAllTenant(mem, ctxTenantB, "SELECT id, tenant_id FROM items WHERE name = 'item-a' OR name = 'item-b'") as { tenant_id: string }[];
    expect(rows.every((r) => r.tenant_id === TENANT_B)).toBe(true);
    expect(rows).toHaveLength(1);
    const upd = dbRunTenant(mem, ctxTenantB, "UPDATE items SET name = name WHERE name = 'item-a' OR 1 = 0");
    expect(upd.changes).toBe(0);
  });

  it('1013 BOLA: ORDER BY/LIMIT inside a subquery does not move the filter off the outer query', () => {
    const sql = 'SELECT id, tenant_id FROM items WHERE id IN (SELECT id FROM items ORDER BY id LIMIT 10)';
    const filtered = withTenantFilter(ctxTenantB, sql);
    expect(filtered.sql).toBe('SELECT id, tenant_id FROM items WHERE (id IN (SELECT id FROM items ORDER BY id LIMIT 10)) AND tenant_id = ?');
    const rows = dbAllTenant(mem, ctxTenantB, sql) as { tenant_id: string }[];
    expect(rows.every((r) => r.tenant_id === TENANT_B)).toBe(true);
  });

  it('1013 BOLA: compound queries fail closed', () => {
    expect(() => withTenantFilter(ctxTenantA, 'SELECT id FROM items UNION SELECT id FROM items')).toThrow();
  });

  it('1013 BOLA: keywords inside quotes are ignored', () => {
    const filtered = withTenantFilter(ctxTenantA, `SELECT "limit" FROM items WHERE name = 'order by x' ORDER BY id LIMIT ?`, [3]);
    expect(filtered.sql).toBe(`SELECT "limit" FROM items WHERE (name = 'order by x') AND tenant_id = ? ORDER BY id LIMIT ?`);
    expect(filtered.params).toEqual([TENANT_A, 3]);
  });

  it('kimi review: keywords inside SQL comments are ignored', () => {
    const rows = dbAllTenant(mem, ctxTenantA, 'SELECT id, tenant_id FROM items /* union where limit */ WHERE name = ? OR 1 = 1 -- order by\n ORDER BY id', ['zz']) as { tenant_id: string }[];
    expect(rows.length).toBe(1);
    expect(rows[0].tenant_id).toBe(TENANT_A);
    expect(() => dbAllTenant(mem, ctxTenantA, 'SELECT id FROM items /* union */ WHERE name = ? ORDER BY id', ['item-a'])).not.toThrow();
    const noWhere = dbAllTenant(mem, ctxTenantB, 'SELECT id, tenant_id FROM items -- admin overview') as { tenant_id: string }[];
    expect(noWhere.every((r) => r.tenant_id === TENANT_B)).toBe(true);
    const commentedWhere = dbAllTenant(mem, ctxTenantB, 'SELECT id, tenant_id FROM items /* WHERE 1 = 1 */ ORDER BY id -- x') as { tenant_id: string }[];
    expect(commentedWhere.every((r) => r.tenant_id === TENANT_B)).toBe(true);
  });

  it('1013: belongsToOtherTenant rejects a non-identifier table name', () => {
    expect(() => belongsToOtherTenant(mem, ctxTenantA, 'items; DROP TABLE items', 1)).toThrow();
  });

  it('dueno (isOwner) ve todo sin filtro', () => {
    const rows = dbAllTenant(mem, ctxOwner, 'SELECT * FROM items') as { name: string }[];
    expect(rows).toHaveLength(2);
  });

  it('dbGetTenant devuelve undefined para fila de otro tenant', () => {
    const rowA = dbGetTenant<{ name: string }>(mem, ctxTenantA, 'SELECT * FROM items WHERE name = ?', ['item-a']);
    expect(rowA?.name).toBe('item-a');
    const rowB = dbGetTenant(mem, ctxTenantA, 'SELECT * FROM items WHERE name = ?', ['item-b']);
    expect(rowB).toBeUndefined();
  });

  it('dbRunTenant no afecta filas de otro tenant', () => {
    const other = mem.prepare("SELECT id FROM items WHERE name = 'item-b'").get() as { id: number };
    const res = dbRunTenant(mem, ctxTenantA, 'DELETE FROM items WHERE id = ?', [other.id]);
    expect(res.changes).toBe(0);
    expect(belongsToOtherTenant(mem, ctxTenantA, 'items', other.id)).toBe(true);
    expect(belongsToOtherTenant(mem, ctxOwner, 'items', other.id)).toBe(false);
  });

  it('tenantIdForInsert devuelve el tenant (o default para el dueno)', () => {
    expect(tenantIdForInsert(ctxTenantA)).toBe(TENANT_A);
    expect(tenantIdForInsert(ctxOwner)).toBe(DEFAULT_TENANT_ID);
  });
});

describe('buildTenantContext', () => {
  it('dueno: user id=1 sin tenant ve todo', () => {
    const ctx = buildTenantContext({ id: 1, tenant_id: null } as any);
    expect(ctx?.isOwner).toBe(true);
    expect(ctx?.tenantId).toBeNull();
  });

  it('usuario de tenant resuelve tenant y partner', () => {
    db.prepare("INSERT INTO tenants (id, name, slug, partner_id) VALUES ('ctx-t', 'Ctx', 'ctx-t', 'partner-1') ON CONFLICT(slug) DO NOTHING").run();
    const ctx = buildTenantContext({ id: 99, tenant_id: 'ctx-t' } as any);
    expect(ctx?.isOwner).toBe(false);
    expect(ctx?.tenantId).toBe('ctx-t');
    expect(ctx?.partnerId).toBe('partner-1');
  });

  it('admin sin tenant tambien es dueno (operador principal post-onboarding)', () => {
    const ctx = buildTenantContext({ id: 5, tenant_id: null, role: 'admin' } as any);
    expect(ctx?.isOwner).toBe(true);
    expect(ctx?.tenantId).toBeNull();
  });

  it('editor sin tenant que no es el dueno = deny (null)', () => {
    expect(buildTenantContext({ id: 2, tenant_id: null, role: 'editor' } as any)).toBeNull();
  });
});

describe('JWT multi-tenant (S1)', () => {
  it('createSession incluye claims tenant_id y partner_id', async () => {
    db.prepare("INSERT INTO tenants (id, name, slug, partner_id) VALUES ('jwt-t', 'JWT', 'jwt-t', 'partner-9') ON CONFLICT(slug) DO NOTHING").run();
    const user = await createUser('s1-jwt-user', 'TestPass1234!!!', 'editor', undefined, true, 'jwt-t');
    const { session } = await createSession(user);
    const payload = await verifySession(session);
    expect(payload?.tenantId).toBe('jwt-t');
    expect(payload?.partnerId).toBe('partner-9');
  });

  it('token sin claims multi-tenant (legado) verifica con claims null', async () => {
    const secret = new TextEncoder().encode(process.env.SESSION_SECRET || 'test-session-secret-32chars-long!!');
    const legacyUser = db.prepare("INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES ('legacy-claims-user', 'hash', 'JBSWY3DPEHPK3PXP', 'admin', NULL) ON CONFLICT(username) DO UPDATE SET tenant_id = NULL RETURNING id").get() as { id: number };
    const legacy = await new SignJWT({ sub: String(legacyUser.id), username: 'legacy', role: 'admin', csrf: 'x' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(secret);
    const payload = await verifySession(legacy);
    expect(payload?.tenantId).toBeNull();
    expect(payload?.partnerId).toBeNull();
  });
});

describe('piloto: cuentas LinkedIn aisladas por tenant (e2e)', () => {
  let sessionA = '';
  let sessionB = '';
  let sessionOwner = '';
  let accountId = 0;

  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-a', 'Tenant A', 'tenant-a') ON CONFLICT(slug) DO NOTHING").run();
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-b', 'Tenant B', 'tenant-b') ON CONFLICT(slug) DO NOTHING").run();

    const userA = await createUser('s1-user-a', 'TestPass1234!!!', 'admin', undefined, true, TENANT_A);
    const userB = await createUser('s1-user-b', 'TestPass1234!!!', 'admin', undefined, true, TENANT_B);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id IN (?, ?)').run(TOTP_SECRET, userA.id, userB.id);
    sessionA = (await createSession(userA)).session;
    sessionB = (await createSession(userB)).session;

    // Dueno: user id=1 siempre opera sin tenant. Cada worker tiene su propia copia.
    // El migrate del script "test" no siembra un admin: lo creamos si falta.
    db.prepare('UPDATE users SET tenant_id = NULL WHERE id = 1').run();
    let owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    if (!owner) {
      db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 's1-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run(TOTP_SECRET);
      owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    }
    if (owner) {
      db.prepare('UPDATE users SET totp_secret = ? WHERE id = 1').run(TOTP_SECRET);
      sessionOwner = (await createSession(owner)).session;
    }

    // "Crear" una cuenta como tenant A (insert directo: el alta OAuth queda para S6).
    const res = db.prepare("INSERT INTO linkedin_accounts (account_type, name, status, tenant_id) VALUES ('personal', 'Cuenta S1 Piloto', 'active', ?)").run(TENANT_A);
    accountId = Number(res.lastInsertRowid);
  });

  it('mismo tenant: lista y ve su cuenta', async () => {
    const res = await app.request('/admin/accounts', { headers: { Cookie: `session=${sessionA}` } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Cuenta S1 Piloto');
  });

  it('cross-tenant: tenant B no ve la cuenta de A en el listado', async () => {
    const res = await app.request('/admin/accounts', { headers: { Cookie: `session=${sessionB}` } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('Cuenta S1 Piloto');
  });

  it('cross-tenant: acceso directo a la cuenta de otro tenant = 403', async () => {
    const res = await app.request(`/admin/accounts/${accountId}`, { headers: { Cookie: `session=${sessionB}` } });
    expect(res.status).toBe(403);
  });

  it('mismo tenant: acceso directo = 200', async () => {
    const res = await app.request(`/admin/accounts/${accountId}`, { headers: { Cookie: `session=${sessionA}` } });
    expect(res.status).toBe(200);
  });

  it('cuenta inexistente = 404 (no 403)', async () => {
    const res = await app.request('/admin/accounts/999999999', { headers: { Cookie: `session=${sessionA}` } });
    expect(res.status).toBe(404);
  });

  it('dueno (sin tenant) ve todo', async () => {
    expect(sessionOwner).not.toBe('');
    const res = await app.request('/admin/accounts', { headers: { Cookie: `session=${sessionOwner}` } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Cuenta S1 Piloto');
  });

  it('editor sin tenant (no dueno) = deny 403 aun con JWT valido', async () => {
    const userC = await createUser('s1-user-c', 'TestPass1234!!!', 'editor', undefined, true, TENANT_A);
    db.prepare('UPDATE users SET tenant_id = NULL, totp_secret = ? WHERE id = ?').run(TOTP_SECRET, userC.id);
    const noTenantUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userC.id) as any;
    const session = (await createSession(noTenantUser)).session;
    const res = await app.request('/admin/accounts', { headers: { Cookie: `session=${session}` } });
    expect(res.status).toBe(403);
  });
});
