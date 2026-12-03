/**
 * gdpr-routes.test.ts - Regression tests for GDPR route authorization
 * (kimi review, verified): export-complete ownership, inventory IDOR and
 * tenant scoping of deletion requests.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { Hono } from 'hono';
import { db } from './db';
import { registerGdprRoutes } from './gdpr-routes';
import { createDataExportRequest, createDeletionRequest, getDataExportById, getDeletionRequestById } from './gdpr';
import { getRoleByName, assignRoleToUser, invalidatePermissionCache } from './rbac';

const PREFIX = 'gdprr-test-';
const T1 = 'gdprr-t1';
const T2 = 'gdprr-t2';

function mkUser(name: string, tenant: string | null, role: string) {
  const id = Number(db.prepare('INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES (?, ?, ?, ?, ?)')
    .run(PREFIX + name, 'hash', 'secret', role === 'admin' ? 'admin' : 'editor', tenant).lastInsertRowid);
  const r = getRoleByName(role);
  if (r) assignRoleToUser(id, r.id);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
}

function cleanup() {
  db.exec(`DELETE FROM user_data_exports WHERE user_id IN (SELECT id FROM users WHERE username LIKE '${PREFIX}%')`);
  db.exec(`DELETE FROM gdpr_deletion_requests WHERE user_id IN (SELECT id FROM users WHERE username LIKE '${PREFIX}%')`);
  db.exec(`DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE username LIKE '${PREFIX}%')`);
  db.exec(`DELETE FROM audit_logs WHERE user_id IN (SELECT id FROM users WHERE username LIKE '${PREFIX}%')`);
  db.exec(`DELETE FROM users WHERE username LIKE '${PREFIX}%'`);
  db.exec(`DELETE FROM tenants WHERE id IN ('${T1}', '${T2}')`);
  invalidatePermissionCache();
}

let current: any = null;
const fakeAuth = (h: any) => (c: any) => { c.set('user', current); return h(c, current); };
const app = new Hono();
registerGdprRoutes(app as any, fakeAuth as any, ((c: any, html: string) => c.html(html)) as any);

let a1: any, a2: any, u1: any, u2: any;

beforeAll(() => {
  cleanup();
  for (const t of [T1, T2]) db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(t, t, t);
  a1 = mkUser('admin1', T1, 'admin');
  a2 = mkUser('admin2', T2, 'admin');
  u1 = mkUser('user1', T1, 'viewer');
  u2 = mkUser('user2', T2, 'viewer');
  invalidatePermissionCache();
});

afterAll(cleanup);

const req = (path: string, method = 'GET') => app.fetch(new Request(`http://localhost${path}`, { method }));

describe('gdpr-routes authorization', () => {
  it('export complete: cannot touch another user\'s export request', async () => {
    const other = createDataExportRequest(u2.id, u2.id);
    current = u1;
    const res = await req(`/admin/gdpr/exports/${other.id}/complete`, 'POST');
    expect(res.status).toBe(404);
    expect(getDataExportById(other.id)?.status).toBe(other.status);
  });

  it('export complete: own request still completes', async () => {
    const own = createDataExportRequest(u1.id, u1.id);
    current = u1;
    const res = await req(`/admin/gdpr/exports/${own.id}/complete`, 'POST');
    expect(res.status).toBe(200);
    expect(getDataExportById(own.id)?.status).toBe('ready');
  });

  it('inventory: non-manager cannot read another user', async () => {
    current = u1;
    expect((await req(`/admin/api/gdpr/inventory/${u2.id}`)).status).toBe(403);
    expect((await req(`/admin/api/gdpr/inventory/${a1.id}`)).status).toBe(403);
    expect((await req(`/admin/api/gdpr/inventory/${u1.id}`)).status).toBe(200);
  });

  it('inventory: tenant admin limited to own tenant', async () => {
    current = a1;
    expect((await req(`/admin/api/gdpr/inventory/${u1.id}`)).status).toBe(200);
    expect((await req(`/admin/api/gdpr/inventory/${u2.id}`)).status).toBe(403);
  });

  it('deletions: list and actions scoped to caller tenant', async () => {
    const d1 = createDeletionRequest(u1.id, 'gdprr-reason-t1');
    const d2 = createDeletionRequest(u2.id, 'gdprr-reason-t2');
    current = a1;
    const html = await (await req('/admin/gdpr/deletions')).text();
    expect(html).toContain('gdprr-reason-t1');
    expect(html).not.toContain('gdprr-reason-t2');

    const res = await req(`/admin/gdpr/deletions/${d2.id}/approve`, 'POST');
    expect(res.headers.get('location') || '').toContain('error=1');
    expect(getDeletionRequestById(d2.id)?.status).toBe('pending');

    await req(`/admin/gdpr/deletions/${d1.id}/approve`, 'POST');
    expect(getDeletionRequestById(d1.id)?.status).toBe('approved');
  });
});
