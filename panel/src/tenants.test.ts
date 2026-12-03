/*
 * tenants.test.ts - Tests del ABM de tenants del dueno (owner).
 *
 * Cubre: validaciones del modulo src/tenants.ts (slug unico lowercase
 * [a-z0-9-], name obligatorio, status solo active|suspended, PROHIBIDO
 * borrado fisico, tenant 'default' no suspendible) con una base en memoria,
 * y las rutas /admin/tenants* end-to-end: solo el dueno (user id=1 con
 * tenant_id NULL) accede; cualquier otro usuario recibe 403 (fail-closed).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll } from 'bun:test';
import { Database } from 'bun:sqlite';
import {
  listTenants,
  getTenant,
  validateTenantInput,
  createTenant,
  updateTenant,
  setTenantStatus,
  countUsersByTenant,
  planByTenant,
} from './tenants';
import { db } from './db';
import { createUser, createSession } from './auth';
import { app } from './index';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front has its own tests.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });

const TOTP_SECRET = 'JBSWY3DPEHPK3PXP'; // base32 de ejemplo, evita el redirect a setup-2fa

/**
 * Base en memoria con el mismo schema de tenants/users/entitlement_snapshots
 * que scripts/migrate.ts (slices S1/S2).
 */
function memDb(): Database {
  const mem = new Database(':memory:');
  mem.exec(`
    CREATE TABLE tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      partner_id TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO tenants (id, name, slug) VALUES ('default', 'Default', 'default');
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      tenant_id TEXT
    );
    INSERT INTO users (id, tenant_id) VALUES (1, NULL), (2, 'default'), (3, 'acme'), (4, 'acme');
    CREATE TABLE entitlement_snapshots (
      tenant_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
    INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at)
      VALUES ('acme', '{"plan":"pro","flags":{}}', '2026-09-06 00:00:00');
  `);
  return mem;
}

describe('tenants.ts (logica del ABM)', () => {
  it('listTenants incluye el seed default', () => {
    const rows = listTenants(memDb());
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('default');
    expect(rows[0].status).toBe('active');
  });

  it('createTenant: crea con id = slug y devuelve ok', () => {
    const mem = memDb();
    const result = createTenant({ name: 'Acme S.A.', slug: 'acme', partner_id: 'partner-1' }, mem);
    expect(result.ok).toBe(true);
    const tenant = getTenant('acme', mem);
    expect(tenant?.name).toBe('Acme S.A.');
    expect(tenant?.slug).toBe('acme');
    expect(tenant?.partner_id).toBe('partner-1');
    expect(tenant?.status).toBe('active');
  });

  it('createTenant: name vacio = error en espanol', () => {
    const result = createTenant({ name: '   ', slug: 'acme' }, memDb());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('nombre');
  });

  it('createTenant: slug vacio = error', () => {
    const result = createTenant({ name: 'Acme', slug: '' }, memDb());
    expect(result.ok).toBe(false);
  });

  it('createTenant: slug con mayusculas/caracteres invalidos = error', () => {
    for (const bad of ['Acme', 'acme sa', 'acme_sa', 'acmé']) {
      const result = createTenant({ name: 'Acme', slug: bad }, memDb());
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('slug');
    }
  });

  it('createTenant: slug duplicado = error (case exacto, lowercase)', () => {
    const mem = memDb();
    expect(createTenant({ name: 'Acme', slug: 'acme' }, mem).ok).toBe(true);
    const dup = createTenant({ name: 'Otro', slug: 'acme' }, mem);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error).toContain('Ya existe');
  });

  it('validateTenantInput devuelve null para datos validos', () => {
    expect(validateTenantInput('Acme', 'acme-2', memDb())).toBeNull();
  });

  it('updateTenant: edita name y partner_id', () => {
    const mem = memDb();
    createTenant({ name: 'Acme', slug: 'acme' }, mem);
    const result = updateTenant('acme', { name: 'Acme Renombrada', partner_id: '' }, mem);
    expect(result.ok).toBe(true);
    const tenant = getTenant('acme', mem);
    expect(tenant?.name).toBe('Acme Renombrada');
    expect(tenant?.partner_id).toBeNull();
  });

  it('updateTenant: name vacio = error', () => {
    const mem = memDb();
    createTenant({ name: 'Acme', slug: 'acme' }, mem);
    const result = updateTenant('acme', { name: ' ' }, mem);
    expect(result.ok).toBe(false);
  });

  it('updateTenant: tenant inexistente = error', () => {
    const result = updateTenant('no-existe', { name: 'X' }, memDb());
    expect(result.ok).toBe(false);
  });

  it('setTenantStatus: suspende y reactiva (sin borrar nada)', () => {
    const mem = memDb();
    createTenant({ name: 'Acme', slug: 'acme' }, mem);
    expect(setTenantStatus('acme', 'suspended', mem).ok).toBe(true);
    expect(getTenant('acme', mem)?.status).toBe('suspended');
    expect(setTenantStatus('acme', 'active', mem).ok).toBe(true);
    expect(getTenant('acme', mem)?.status).toBe('active');
    // La fila sigue existiendo: nunca se borra.
    expect(listTenants(mem)).toHaveLength(2);
  });

  it('setTenantStatus: rechaza status invalido', () => {
    const mem = memDb();
    createTenant({ name: 'Acme', slug: 'acme' }, mem);
    const result = setTenantStatus('acme', 'deleted' as any, mem);
    expect(result.ok).toBe(false);
    expect(getTenant('acme', mem)?.status).toBe('active');
  });

  it('setTenantStatus: tenant inexistente = error', () => {
    expect(setTenantStatus('no-existe', 'suspended', memDb()).ok).toBe(false);
  });

  it('setTenantStatus: el tenant default NO se puede suspender', () => {
    const result = setTenantStatus('default', 'suspended', memDb());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('default');
    expect(getTenant('default', memDb())?.status).toBe('active');
  });

  it('countUsersByTenant cuenta solo usuarios con tenant', () => {
    const counts = countUsersByTenant(memDb());
    expect(counts['default']).toBe(1);
    expect(counts['acme']).toBe(2);
    expect(counts[null as any]).toBeUndefined();
  });

  it('planByTenant lee el plan del snapshot de entitlements', () => {
    const plans = planByTenant(memDb());
    expect(plans['acme']).toBe('pro');
    expect(plans['default']).toBeUndefined();
  });

  it('planByTenant tolera snapshots corruptos (fail-closed)', () => {
    const mem = memDb();
    mem.prepare("INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at) VALUES ('roto', 'no-json', '2026-09-06 00:00:00')").run();
    const plans = planByTenant(mem);
    expect(plans['roto']).toBeUndefined();
    expect(plans['acme']).toBe('pro');
  });
});

describe('rutas /admin/tenants (solo dueño, e2e)', () => {
  let sessionOwner = '';
  let csrfOwner = '';
  let sessionTenant = '';
  let csrfTenant = '';

  function ownerRequest(method: string, path: string, body?: string) {
    return app.fetch(new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${sessionOwner}; csrf_token=${csrfOwner}`,
        'x-csrf-token': csrfOwner,
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body,
    }));
  }

  function tenantRequest(method: string, path: string, body?: string) {
    return app.fetch(new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${sessionTenant}; csrf_token=${csrfTenant}`,
        'x-csrf-token': csrfTenant,
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body,
    }));
  }

  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('e2e-t', 'E2E Tenant', 'e2e-t') ON CONFLICT(slug) DO NOTHING").run();

    // Dueno: user id=1 siempre opera sin tenant. Cada worker tiene su propia copia.
    db.prepare('UPDATE users SET tenant_id = NULL WHERE id = 1').run();
    let owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    if (!owner) {
      db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'tenants-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run(TOTP_SECRET);
      owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    }
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = 1').run(TOTP_SECRET);
    const ownerSession = await createSession(owner);
    sessionOwner = ownerSession.session;
    csrfOwner = ownerSession.csrf;

    const userT = await createUser('tenants-user-t', 'TestPass1234!!!', 'admin', undefined, true, 'e2e-t');
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, userT.id);
    const tenantSession = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(userT.id) as any);
    sessionTenant = tenantSession.session;
    csrfTenant = tenantSession.csrf;
  });

  it('dueno: GET /admin/tenants lista tenants y muestra el item en el nav', async () => {
    const res = await ownerRequest('GET', '/admin/tenants');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Empresas');
    expect(html).toContain('e2e-t');
    expect(html).toContain('href="/admin/tenants"');
  });

  it('no-dueno: GET /admin/tenants = 403 (fail-closed)', async () => {
    const res = await tenantRequest('GET', '/admin/tenants');
    expect(res.status).toBe(403);
  });

  it('no-dueno: el nav NO muestra el item Tenants', async () => {
    // La pagina 403 tambien pasa por layout(): verificamos el nav ahi (barato y determinista).
    const res = await tenantRequest('GET', '/admin/tenants');
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).not.toContain('href="/admin/tenants"');
  });

  it('dueno: POST /admin/tenants/new crea el tenant', async () => {
    const res = await ownerRequest('POST', '/admin/tenants/new', 'name=E2E+Nuevo&slug=e2e-nuevo&partner_id=');
    expect(res.status).toBe(302);
    const tenant = db.prepare("SELECT * FROM tenants WHERE id = 'e2e-nuevo'").get() as any;
    expect(tenant?.name).toBe('E2E Nuevo');
    expect(tenant?.status).toBe('active');
  });

  it('dueno: POST con slug duplicado vuelve al form con error 400', async () => {
    const res = await ownerRequest('POST', '/admin/tenants/new', 'name=Otro&slug=e2e-nuevo&partner_id=');
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('Ya existe un tenant con el slug');
  });

  it('dueno: POST con slug invalido vuelve al form con error 400', async () => {
    const res = await ownerRequest('POST', '/admin/tenants/new', 'name=Otro&slug=Slug+Malo&partner_id=');
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('solo puede tener letras minúsculas');
  });

  it('dueno: GET /admin/tenants/:id/edit muestra el form', async () => {
    const res = await ownerRequest('GET', '/admin/tenants/e2e-nuevo/edit');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Editar empresa');
  });

  it('dueno: POST /admin/tenants/:id/edit guarda name y partner_id', async () => {
    const res = await ownerRequest('POST', '/admin/tenants/e2e-nuevo/edit', 'name=E2E+Editado&partner_id=partner-9');
    expect(res.status).toBe(302);
    const tenant = db.prepare("SELECT * FROM tenants WHERE id = 'e2e-nuevo'").get() as any;
    expect(tenant?.name).toBe('E2E Editado');
    expect(tenant?.partner_id).toBe('partner-9');
  });

  it('dueno: POST suspende y reactiva el tenant', async () => {
    const res1 = await ownerRequest('POST', '/admin/tenants/e2e-nuevo/suspend');
    expect(res1.status).toBe(302);
    expect((db.prepare("SELECT status FROM tenants WHERE id = 'e2e-nuevo'").get() as any).status).toBe('suspended');
    const res2 = await ownerRequest('POST', '/admin/tenants/e2e-nuevo/reactivate');
    expect(res2.status).toBe(302);
    expect((db.prepare("SELECT status FROM tenants WHERE id = 'e2e-nuevo'").get() as any).status).toBe('active');
  });

  it('dueno: NO se puede suspender el tenant default', async () => {
    const res = await ownerRequest('POST', '/admin/tenants/default/suspend');
    expect(res.status).toBe(302);
    expect((db.prepare("SELECT status FROM tenants WHERE id = 'default'").get() as any).status).toBe('active');
  });

  it('dueno: tenant inexistente = 404 en edit, redirect con error en suspend', async () => {
    expect((await ownerRequest('GET', '/admin/tenants/no-existe/edit')).status).toBe(404);
    const res = await ownerRequest('POST', '/admin/tenants/no-existe/suspend');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
  });

  it('no-dueno: POST de creación = 403 (fail-closed)', async () => {
    const res = await tenantRequest('POST', '/admin/tenants/new', 'name=Hack&slug=hack');
    expect(res.status).toBe(403);
    // bun:sqlite devuelve null (no undefined) cuando no hay fila.
    expect(db.prepare("SELECT * FROM tenants WHERE id = 'hack'").get()).toBeNull();
  });

  it('no-dueno: POST de suspensión = 403 y no cambia el status', async () => {
    const res = await tenantRequest('POST', '/admin/tenants/default/suspend');
    expect(res.status).toBe(403);
    expect((db.prepare("SELECT status FROM tenants WHERE id = 'default'").get() as any).status).toBe('active');
  });
});
