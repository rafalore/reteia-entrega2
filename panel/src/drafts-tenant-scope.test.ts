/*
 * drafts-tenant-scope.test.ts - Regresión IDOR cross-tenant en sub-rutas de drafts.
 *
 * Cubre la familia de endpoints que cargan un draft por id sin filtrar por
 * tenant (hallazgo red-team 2026-10-12, CONFIRMED por CT 1013):
 *   - GET  /admin/api/drafts/:id/email/preview   (email composer preview)
 *   - POST /admin/api/drafts/:id/email/test      (test send)
 *   - POST /admin/api/drafts/:id/email/schedule  (campaign schedule)
 *   - POST /admin/api/drafts/:id/wordpress/publish
 *   - GET  /admin/plagiarism/panel/:draftId y /admin/plagiarism/:draftId
 *   - GET  /admin/api/plagiarism/:draftId
 *   - POST /admin/api/drafts/:id/lock (+ refresh/delete)  (edit locks)
 *   - POST /admin/api/drafts/:id/improve
 *
 * Invariante: un usuario de tenant A recibe 404 sobre cualquier draft de
 * tenant B (objeto extranjero indistinguible de inexistente), y 200/2xx
 * sobre sus propios drafts. El owner (sin tenant) sigue viendo todo.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll } from 'bun:test';
import { createUser, createSession } from './auth';
import { db } from './db';
import { app } from './index';

const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

function insertDraft(tenantId: string, title: string): number {
  const res = db.prepare(
    "INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES (?, ?, 'post', 'pending', ?)"
  ).run(title, `Contenido de ${title}`, tenantId);
  return Number(res.lastInsertRowid);
}

describe('IDOR cross-tenant en sub-rutas de drafts (regresión red-team)', () => {
  let sessionA = '';
  let csrfA = '';
  let sessionOwner = '';
  let draftA = 0;
  let draftB = 0;

  // GET y POST comparten cookie de sesión; las mutaciones agregan el par
  // csrf_token (cookie) + x-csrf-token (header) que exige csrfMiddleware.
  const getHeaders = () => ({ Cookie: `session=${sessionA}` });
  const mutate = (method: string, path: string, body?: BodyInit) =>
    app.request(path, {
      method,
      headers: {
        Cookie: `session=${sessionA}; csrf_token=${csrfA}`,
        'x-csrf-token': csrfA,
      },
      body: body ?? new FormData(),
    });

  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-a', 'Tenant A', 'tenant-a') ON CONFLICT(slug) DO NOTHING").run();
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-b', 'Tenant B', 'tenant-b') ON CONFLICT(slug) DO NOTHING").run();

    // Owner primero: en una base de prueba vacía el primer usuario es id=1 y
    // ese id es el que opera sin tenant. Si userA ocupara el id=1 quedaría
    // convertido en owner por el UPDATE de abajo y el scope dejaría de probarse.
    db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'idor-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run(TOTP_SECRET);
    db.prepare('UPDATE users SET tenant_id = NULL, totp_secret = ? WHERE id = 1').run(TOTP_SECRET);
    const owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    sessionOwner = (await createSession(owner)).session;

    // Permisos que las rutas mutantes exigen y que el seed de roles no trae.
    const { getRoleByName, getPermissionByName } = await import('./rbac');
    const adminRole = getRoleByName('admin');
    const perms: Array<[string, string, string, string]> = [
      ['email.send', 'Enviar email', 'email', 'send'],
      ['wordpress.publish', 'Publicar en WordPress', 'wordpress', 'publish'],
      ['posts.view', 'Ver posts', 'posts', 'view'],
    ];
    for (const [name, desc, res, act] of perms) {
      db.prepare('INSERT INTO permissions (name, description, resource, action) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO NOTHING').run(name, desc, res, act);
      const perm = getPermissionByName(name);
      if (adminRole && perm) {
        db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(adminRole.id, perm.id);
      }
    }
    // El owner se inserta a mano (no por createUser): hay que darle su rol en
    // user_roles o hasAnyPermission no le resuelve ningun permiso (403).
    if (adminRole) {
      db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (1, ?)').run(adminRole.id);
    }

    const userA = await createUser('idor-user-a', 'TestPass1234!!!', 'admin', undefined, true, TENANT_A);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, userA.id);
    const sA = await createSession(userA);
    sessionA = sA.session;
    csrfA = sA.csrf;

    draftA = insertDraft(TENANT_A, 'Draft IDOR Tenant A');
    draftB = insertDraft(TENANT_B, 'Draft IDOR Tenant B');
  });

  it('email/preview: tenant A no lee el draft de tenant B (404)', async () => {
    const res = await app.request(`/admin/api/drafts/${draftB}/email/preview`, {
      headers: getHeaders(),
    });
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain('Tenant B');
  });

  it('email/preview: tenant A lee su propio draft (200)', async () => {
    const res = await app.request(`/admin/api/drafts/${draftA}/email/preview`, {
      headers: getHeaders(),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  it('email/test y email/schedule: 404 sobre draft extranjero', async () => {
    for (const path of ['email/test', 'email/schedule']) {
      const res = await mutate('POST', `/admin/api/drafts/${draftB}/${path}`);
      expect(res.status).toBe(404);
    }
  });

  it('wordpress/publish: 404 sobre draft extranjero', async () => {
    const res = await mutate('POST', `/admin/api/drafts/${draftB}/wordpress/publish`);
    expect(res.status).toBe(404);
  });

  it('plagiarism panel/detail/api: 404 sobre draft extranjero', async () => {
    const paths = [
      `/admin/plagiarism/panel/${draftB}`,
      `/admin/plagiarism/${draftB}`,
      `/admin/api/plagiarism/${draftB}`,
    ];
    for (const path of paths) {
      const res = await app.request(path, { headers: getHeaders() });
      expect(res.status).toBe(404);
    }
  });

  it('edit locks (get/post/refresh/delete): 404 sobre draft extranjero', async () => {
    const cases: Array<[string, string]> = [
      ['GET', `/admin/api/drafts/${draftB}/lock`],
      ['POST', `/admin/api/drafts/${draftB}/lock`],
      ['POST', `/admin/api/drafts/${draftB}/lock/refresh`],
      ['DELETE', `/admin/api/drafts/${draftB}/lock`],
    ];
    for (const [method, path] of cases) {
      const res = await mutate(method, path);
      expect(res.status).toBe(404);
    }
  });

  it('edit locks: 200 sobre draft propio y no bloquea al owner', async () => {
    const res = await mutate('POST', `/admin/api/drafts/${draftA}/lock`);
    expect(res.status).toBe(200);
    const ownerRes = await app.request(`/admin/api/drafts/${draftB}/lock`, {
      headers: { Cookie: `session=${sessionOwner}` },
    });
    expect(ownerRes.status).toBe(200);
  });

  it('improve: 404 sobre draft extranjero', async () => {
    const res = await app.request(`/admin/api/drafts/${draftB}/improve`, {
      method: 'POST',
      headers: {
        Cookie: `session=${sessionA}; csrf_token=${csrfA}`,
        'x-csrf-token': csrfA,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'engagement' }),
    });
    expect(res.status).toBe(404);
  });

  it('owner (sin tenant) sigue viendo drafts de ambos tenants', async () => {
    const res = await app.request(`/admin/api/drafts/${draftB}/email/preview`, {
      headers: { Cookie: `session=${sessionOwner}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});
