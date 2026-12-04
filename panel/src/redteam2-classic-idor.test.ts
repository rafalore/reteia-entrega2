/**
 * redteam2-classic-idor.test.ts - RED TEAM audit, INVERTED after remediation.
 *
 * Cross-tenant IDOR: tenant B's admin tries to read/update/delete tenant A's
 * brand-voice profiles, drafts and campaigns. All three tables now carry
 * tenant_id (DEFAULT 'default' for pre-existing rows) and every route scopes
 * lookups by the caller's tenant (owner sees everything; a tenant user only
 * sees rows of their own tenant). Cross-tenant rows are therefore invisible:
 * lists exclude them and per-id routes answer 404/redirect without touching
 * the row.
 *
 * Expected result: every request by B is blocked AND A's resources are
 * untouched; A still sees its own resources -> BLOCKED.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import {
  db,
  createBrandVoiceProfile,
  getBrandVoiceProfile,
  createManualDraft,
  getDraftById,
  createCampaign,
  getCampaignById,
} from './db';
import { createUser, createSession } from './auth';
import { assignRoleToUser, getRoleByName } from './rbac';
import { resetRateLimits } from './security';

// Handler-logic: the HITL gate for these routes is covered by src/cowork/legacy-gate.test.ts; the original handler
// is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test), only for the calls that need it.
async function direct<T>(fn: () => Promise<T>): Promise<T> {
  const prev = process.env.COWORK_STRICT;
  process.env.COWORK_STRICT = '0';
  try { return await fn(); } finally { if (prev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = prev; }
}

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const TENANT_A = `rt2a-${RUN}`;
const TENANT_B = `rt2b-${RUN}`;
const USER_A = `rt2a-user-${RUN}`;
const USER_B = `rt2b-user-${RUN}`;
const MARKER_BV = `rt2-bv-marker-${RUN}`;
const MARKER_DRAFT = `rt2-draft-marker-${RUN}`;
const MARKER_CAMP = `rt2-camp-marker-${RUN}`;

let app: any;
let sessA = '', csrfA = '', sessB = '', csrfB = '';
let bvId = 0, draftId = 0, campId = 0;

function authed(method: string, path: string, body: BodyInit | null | undefined, session: string, csrf: string, extra: Record<string, string> = {}) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${session}; csrf_token=${csrf}`,
      'x-csrf-token': csrf,
      ...extra,
    },
    body,
  }));
}

const form = (obj: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(obj)) fd.append(k, v);
  return fd;
};

describe('RED TEAM: cross-tenant IDOR (brand voice / drafts / campaigns) (remediated)', () => {
  beforeAll(async () => {
    process.env.PORT = '0';
    resetRateLimits();
    db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT_A, TENANT_A, TENANT_A);
    db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT_B, TENANT_B, TENANT_B);

    const userA = await createUser(USER_A, 'TestPass1234!!!', 'admin', undefined, true, TENANT_A);
    const userB = await createUser(USER_B, 'TestPass1234!!!', 'admin', undefined, true, TENANT_B);
    // createUser leaves totp_secret = PENDING_TOTP which requireAuth blocks.
    db.prepare('UPDATE users SET totp_secret = ? WHERE id IN (?, ?)').run(TOTP, userA.id, userB.id);
    // The seeded test DB's 'admin' role predates the brandvoice permission;
    // grant the full superadmin role so permission checks pass and only the
    // tenant isolation is exercised.
    const superadmin = getRoleByName('superadmin');
    if (superadmin) {
      assignRoleToUser(userA.id, superadmin.id);
      assignRoleToUser(userB.id, superadmin.id);
    }
    const sA = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(userA.id) as any);
    const sB = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(userB.id) as any);
    sessA = sA.session; csrfA = sA.csrf; sessB = sB.session; csrfB = sB.csrf;

    app = (await import('./index')).app;

    // Seed tenant A's resources directly in the DB, stamped with A's tenant
    // (as A's routes would now do via tenantIdForInsert).
    const bv = createBrandVoiceProfile({ name: MARKER_BV, description: 'perfil de A', tone_words: ['amable'], tenant_id: TENANT_A });
    bvId = bv.id;
    const draft = createManualDraft({ title: MARKER_DRAFT, content: `contenido secreto de A ${RUN}`, content_type: 'post', status: 'pending', tenantId: TENANT_A });
    draftId = draft.id;
    const camp = createCampaign({ name: MARKER_CAMP, status: 'active', desiredPosts: 5, tenantId: TENANT_A });
    campId = camp.id;
  });

  afterAll(() => {
    db.prepare('DELETE FROM draft_revisions WHERE draft_id = ?').run(draftId);
    db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(campId);
    db.prepare('DELETE FROM brand_voice_profiles WHERE id = ?').run(bvId);
    db.prepare(`DELETE FROM users WHERE username IN ('${USER_A}', '${USER_B}')`).run();
    db.prepare('DELETE FROM tenants WHERE id IN (?, ?)').run(TENANT_A, TENANT_B);
  });

  // ---- Positive controls: tenant A still sees its own resources ----

  it('control: A lists its own brand-voice profile', async () => {
    const res = await authed('GET', '/admin/brand-voice', null, sessA, csrfA);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(MARKER_BV);
  });

  it('control: A reads its own draft review page', async () => {
    const res = await authed('GET', `/admin/review/${draftId}`, null, sessA, csrfA);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(MARKER_DRAFT);
    expect(html).toContain(`contenido secreto de A ${RUN}`);
  });

  // ---- Brand voice profile (tenant B attacking tenant A's profile) ----

  it('BLOCKED: B cannot list A\'s brand-voice profiles', async () => {
    const res = await authed('GET', '/admin/brand-voice', null, sessB, csrfB);
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain(MARKER_BV);
  });

  it('BLOCKED: B cannot read A\'s profile edit page', async () => {
    const res = await authed('GET', `/admin/brand-voice/${bvId}/edit`, null, sessB, csrfB);
    // Cross-tenant row is invisible: redirect back with "not found".
    expect(res.status).toBe(302);
    expect(getBrandVoiceProfile(bvId)?.name).toBe(MARKER_BV);
  });

  it('BLOCKED: B cannot overwrite A\'s profile', async () => {
    const res = await direct(() => authed('POST', `/admin/brand-voice/${bvId}`, form({
      name: `rt2-HIJACKED-BY-B-${RUN}`,
      description: 'modificado por tenant B',
      tone_words: 'hostil',
    }), sessB, csrfB));
    expect(res.status).toBe(302);
    expect(getBrandVoiceProfile(bvId)?.name).toBe(MARKER_BV);
  });

  // ---- Drafts (tenant B attacking tenant A's draft) ----

  it('BLOCKED: B cannot read A\'s draft review page', async () => {
    const res = await authed('GET', `/admin/review/${draftId}`, null, sessB, csrfB);
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).not.toContain(MARKER_DRAFT);
    expect(html).not.toContain(`contenido secreto de A ${RUN}`);
  });

  it('BLOCKED: B cannot edit A\'s draft', async () => {
    const res = await direct(() => authed('POST', `/admin/review/${draftId}`, form({
      action: 'save',
      title: `rt2-draft-hijacked-${RUN}`,
      content: 'contenido inyectado por tenant B',
      category: 'ia',
      country: 'both',
    }), sessB, csrfB));
    expect(res.status).toBe(404);
    const draft = getDraftById(draftId)!;
    expect(draft.title).toBe(MARKER_DRAFT);
    expect(draft.content).toContain('contenido secreto de A');
  });

  // ---- Campaigns (tenant B attacking tenant A's campaign) ----

  it('BLOCKED: B cannot list A\'s campaigns', async () => {
    const res = await authed('GET', '/admin/campaigns', null, sessB, csrfB);
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain(MARKER_CAMP);
  });

  it('BLOCKED: B cannot open A\'s campaign detail', async () => {
    const res = await authed('GET', `/admin/campaigns/${campId}`, null, sessB, csrfB);
    expect(res.status).toBe(404);
  });

  it('BLOCKED: B cannot change A\'s campaign status', async () => {
    const res = await authed('POST', `/admin/campaigns/${campId}/status`, form({ status: 'archived' }), sessB, csrfB);
    expect(res.status).toBe(409); // GNORM CW9: route migrated to Co-Work, refuses every direct write
    expect(getCampaignById(campId)?.status).toBe('active');
  });

  it('BLOCKED: B cannot delete A\'s campaign', async () => {
    const res = await authed('POST', `/admin/campaigns/${campId}/delete`, form({}), sessB, csrfB);
    expect(res.status).toBe(409); // GNORM CW9: route migrated to Co-Work, refuses every direct write
    expect(getCampaignById(campId)).toBeDefined();
  });

  it('BLOCKED: B cannot delete A\'s brand-voice profile', async () => {
    const res = await authed('POST', `/admin/brand-voice/${bvId}/delete`, form({}), sessB, csrfB);
    expect(res.status).toBe(404); // GNORM CW9 HITL gate: other tenant's record -> 404, row intact
    expect(getBrandVoiceProfile(bvId)).toBeDefined();
  });
});
