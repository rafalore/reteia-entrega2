/**
 * cw163-tenant-scope.test.ts - CW-163 Fix 5: cross-tenant IDOR on detail routes.
 *
 * Five resource families had id-lookups without tenant scoping: influencers,
 * utm_links, ab_tests, advocacy_campaigns and publications. The db getters now
 * accept an optional tenantId (AND tenant_id = ?) and the admin routes pass
 * tenantScope(c), so a tenant admin must not see, edit or delete a resource
 * that belongs to another tenant.
 *
 * Expected result: every cross-tenant access returns 404 (or is a no-op for
 * the scoped DELETE) -> BLOCKED.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { db } from './db';
import { createUser, createSession } from './auth';
import { resetRateLimits } from './security';
import { getRoleByName, getPermissionByName } from './rbac';

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const TENANT = `cw163s-${RUN}`;
const FOREIGN = `cw163s-foreign-${RUN}`;
const USER = `cw163s-user-${RUN}`;

let app: any;
let session = '', csrf = '';
let influencerId = 0, utmLinkId = 0, advocacyId = 0, publicationId = 0, foreignDraftId = 0;
const abTestId = `cw163s-ab-${RUN}`;

async function get(path: string): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`, {
    headers: {
      Cookie: `session=${session}; csrf_token=${csrf}`,
      'x-csrf-token': csrf,
    },
  }));
}

async function post(path: string): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      Cookie: `session=${session}; csrf_token=${csrf}`,
      'x-csrf-token': csrf,
    },
    body: new FormData(),
  }));
}

describe('CW-163: detail routes are tenant-scoped (IDOR)', () => {
  beforeAll(async () => {
    process.env.PORT = '0';
    resetRateLimits();
    // Idempotent permission upsert (dev DB may predate these permissions).
    const perms: Array<[string, string, string, string]> = [
      ['influencers.view', 'Ver influencers', 'influencers', 'view'],
      ['influencers.manage', 'Gestionar influencers', 'influencers', 'manage'],
      ['utm.view', 'Ver links UTM', 'utm', 'view'],
      ['utm.edit', 'Gestionar links UTM', 'utm', 'edit'],
      ['advocacy.manage', 'Gestionar advocacy', 'advocacy', 'manage'],
    ];
    const adminRole = getRoleByName('admin');
    for (const [name, description, resource, action] of perms) {
      db.prepare('INSERT INTO permissions (name, description, resource, action) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO NOTHING')
        .run(name, description, resource, action);
      const perm = getPermissionByName(name);
      if (adminRole && perm) {
        db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(adminRole.id, perm.id);
      }
    }
    db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT, TENANT, TENANT);
    const user = await createUser(USER, 'TestPass1234!!!', 'admin', undefined, true, TENANT);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP, user.id);
    const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = s.session; csrf = s.csrf;
    app = (await import('./index')).app;

    // Seed one foreign-tenant resource per family (tenant_id = FOREIGN).
    const r1 = db.prepare(`INSERT INTO influencers (name, tenant_id) VALUES ('CW163 Foreign Influencer', ?)`).run(FOREIGN);
    influencerId = Number(r1.lastInsertRowid);
    const r2 = db.prepare(`
      INSERT INTO utm_links (base_url, utm_source, utm_medium, utm_campaign, full_url, tenant_id)
      VALUES ('https://example.com', 'foreign', 'social', 'cw163', 'https://example.com?utm_source=foreign', ?)
    `).run(FOREIGN);
    utmLinkId = Number(r2.lastInsertRowid);
    db.prepare(`INSERT INTO ab_tests (id, name, metric, tenant_id) VALUES (?, 'CW163 Foreign AB', 'engagement', ?)`)
      .run(abTestId, FOREIGN);
    const r4 = db.prepare(`INSERT INTO advocacy_campaigns (name, tenant_id) VALUES ('CW163 Foreign Advocacy', ?)`).run(FOREIGN);
    advocacyId = Number(r4.lastInsertRowid);
    const rd = db.prepare(`INSERT INTO drafts (title, content, content_type, tenant_id) VALUES ('CW163 Foreign Draft', 'content', 'post', ?)`).run(FOREIGN);
    foreignDraftId = Number(rd.lastInsertRowid);
    const r5 = db.prepare(`INSERT INTO publications (draft_id, channel, status, tenant_id) VALUES (?, 'blog', 'pending', ?)`)
      .run(foreignDraftId, FOREIGN);
    publicationId = Number(r5.lastInsertRowid);
  });

  afterAll(() => {
    db.prepare('DELETE FROM publications WHERE id = ?').run(publicationId);
    db.prepare('DELETE FROM drafts WHERE id = ?').run(foreignDraftId);
    db.prepare('DELETE FROM advocacy_campaigns WHERE id = ?').run(advocacyId);
    db.prepare('DELETE FROM ab_tests WHERE id = ?').run(abTestId);
    db.prepare('DELETE FROM utm_links WHERE id = ?').run(utmLinkId);
    db.prepare('DELETE FROM influencers WHERE id = ?').run(influencerId);
    db.prepare('DELETE FROM users WHERE username = ?').run(USER);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(TENANT);
  });

  it('influencer detail: tenant admin cannot view another tenant influencer', async () => {
    const res = await get(`/admin/influencers/${influencerId}`);
    expect(res.status).toBe(404);
  });

  it('utm link metrics: tenant admin cannot view another tenant link', async () => {
    const res = await get(`/admin/utm/${utmLinkId}/metrics`);
    expect(res.status).toBe(404);
  });

  it('ab-test detail: tenant admin cannot view another tenant test', async () => {
    const res = await get(`/admin/ab-tests/${abTestId}`);
    expect(res.status).toBe(404);
  });

  it('advocacy campaign detail: tenant admin cannot view another tenant campaign', async () => {
    const res = await get(`/admin/advocacy/${advocacyId}`);
    expect(res.status).toBe(404);
  });

  it('publication detail: tenant admin cannot view another tenant publication', async () => {
    const res = await get(`/admin/publications/${publicationId}`);
    expect(res.status).toBe(404);
  });

  it('publication delete: tenant admin cannot delete another tenant publication', async () => {
    const res = await post(`/admin/publications/${publicationId}/delete`);
    expect(res.status).toBe(404); // GNORM CW9 HITL gate: other tenant's record -> 404 (no proposal, no oracle)
    const row = db.prepare('SELECT id FROM publications WHERE id = ?').get(publicationId);
    expect(row).toBeDefined();
  });
});
