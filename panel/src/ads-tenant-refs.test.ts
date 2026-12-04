/**
 * ads-tenant-refs.test.ts - Regression tests for the kimi review of ads-routes.ts (tenant isolation
 * of foreign-key ids in form bodies, A/B winner IDOR, sync external-id matching, tenant-scoped
 * recommendations, metrics account filter, combined-report organic parameter order).
 *
 * Project: Reteia (comway-panel)
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
  process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
}
if (!process.env.SESSION_SECRET) {
  process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
}

import {
  db, createAdAccount, createAdCampaign, createAdSet, createAd, createAdCreative, createAudienceSegment,
  upsertAdMetric, createAdAbTest, getAdById, setFeatureOverride, clearFeatureOverrides,
} from './db';
import { createUser, createSession } from './auth';
import { resetRateLimits } from './security';
import { getRoleByName, getPermissionByName } from './rbac';

const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const TENANT_A = `kimig1-a-${RUN}`;
const TENANT_B = `kimig1-b-${RUN}`;
const USER_A = `kimig1-user-a-${RUN}`;
const EXT = `kimig1-ext-${RUN}`;
const AD_B_NAME = `KimiG1 ad B ${RUN}`;

let app: any;
let sessionA = '', csrfA = '';
let accA = 0, accA2 = 0, accB = 0;
let campA = 0, campA2 = 0, campB = 0;
let setA = 0, setA2 = 0, setB = 0;
let adA = 0, adB = 0;
let creativeB = 0, audienceB = 0;
const originalFetch = global.fetch;

beforeAll(async () => {
  process.env.PORT = '0';
  resetRateLimits();
  setFeatureOverride('ads', true);
  const adminRole = getRoleByName('admin');
  for (const [name, resource, action] of [['ads.view', 'ads', 'view'], ['ads.manage', 'ads', 'manage']]) {
    db.prepare('INSERT INTO permissions (name, description, resource, action) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO NOTHING').run(name, name, resource, action);
    const perm = getPermissionByName(name);
    if (adminRole && perm) db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(adminRole.id, perm.id);
  }
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT_A, TENANT_A, TENANT_A);
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT_B, TENANT_B, TENANT_B);
  const userA = await createUser(USER_A, 'TestPass1234!!!', 'admin', undefined, true, TENANT_A);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP, userA.id);
  const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(userA.id) as any);
  sessionA = s.session; csrfA = s.csrf;
  app = (await import('./index')).app;

  accA = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_g1a', accessToken: 'token', createdBy: null, tenantId: TENANT_A }).id;
  accA2 = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_g1a2', accessToken: 'token', createdBy: null, tenantId: TENANT_A }).id;
  accB = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_g1b', accessToken: 'token', createdBy: null, tenantId: TENANT_B }).id;
  campA = createAdCampaign({ adAccountId: accA, name: `G1 camp A ${RUN}`, tenantId: TENANT_A }).id;
  campA2 = createAdCampaign({ adAccountId: accA2, name: `G1 camp A2 ${RUN}`, tenantId: TENANT_A }).id;
  campB = createAdCampaign({ adAccountId: accB, name: `G1 camp B ${RUN}`, tenantId: TENANT_B }).id;
  setA = createAdSet({ campaignId: campA, name: 'G1 set A', tenantId: TENANT_A }).id;
  setA2 = createAdSet({ campaignId: campA2, name: 'G1 set A2', tenantId: TENANT_A }).id;
  setB = createAdSet({ campaignId: campB, name: 'G1 set B', tenantId: TENANT_B, externalAdsetId: EXT }).id;
  adA = createAd({ adSetId: setA, name: 'G1 ad A', status: 'draft', tenantId: TENANT_A }).id;
  adB = createAd({ adSetId: setB, name: AD_B_NAME, status: 'active', tenantId: TENANT_B, externalAdId: EXT }).id;
  creativeB = createAdCreative({ adAccountId: accB, name: 'G1 creative B', tenantId: TENANT_B }).id;
  audienceB = createAudienceSegment({ adAccountId: accB, name: 'G1 audience B', tenantId: TENANT_B }).id;
});

afterAll(() => {
  global.fetch = originalFetch;
  clearFeatureOverrides();
  for (const t of ['ad_metrics', 'ads', 'ad_creatives', 'ad_sets', 'audience_segments', 'ad_campaigns', 'ad_accounts']) {
    db.prepare(`DELETE FROM ${t} WHERE tenant_id IN (?, ?)`).run(TENANT_A, TENANT_B);
  }
  db.prepare('DELETE FROM linkedin_analytics WHERE publication_id IN (SELECT id FROM publications WHERE tenant_id IN (?, ?))').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM publications WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM drafts WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM users WHERE username = ?').run(USER_A);
  db.prepare('DELETE FROM tenants WHERE id IN (?, ?)').run(TENANT_A, TENANT_B);
});

function get(path: string): Promise<Response> {
  return app.request(path, { headers: { Cookie: `session=${sessionA}` } });
}

function post(path: string, fields: Record<string, string | number>): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
  return app.request(path, {
    method: 'POST',
    headers: { Cookie: `session=${sessionA}; csrf_token=${csrfA}`, 'x-csrf-token': csrfA },
    body: form,
  });
}

function count(table: string, where: string, ...params: Array<string | number | null>): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get(...params) as { n: number }).n;
}

describe('kimi g1: cross-tenant ids in form bodies are rejected (fail-closed)', () => {
  it('POST /ads/new with another tenant ad_set_id -> 403, nothing created', async () => {
    const res = await post('/admin/ads/ads/new', { ad_set_id: setB, name: `x-${RUN}-1` });
    expect(res.status).toBe(403);
    expect(count('ads', 'name = ?', `x-${RUN}-1`)).toBe(0);
  });

  it('POST /ads/new with another tenant creative_id -> 403', async () => {
    const res = await post('/admin/ads/ads/new', { ad_set_id: setA, creative_id: creativeB, name: `x-${RUN}-2` });
    expect(res.status).toBe(403);
    expect(count('ads', 'name = ?', `x-${RUN}-2`)).toBe(0);
  });

  it('POST /ads/:id/edit re-pointing to another tenant ad set or creative -> 403, ad unchanged', async () => {
    expect((await post(`/admin/ads/ads/${adA}/edit`, { ad_set_id: setB, name: 'moved' })).status).toBe(403);
    expect((await post(`/admin/ads/ads/${adA}/edit`, { ad_set_id: setA, creative_id: creativeB, name: 'moved' })).status).toBe(403);
    const ad = getAdById(adA)!;
    expect(ad.ad_set_id).toBe(setA);
    expect(ad.creative_id ?? null).toBeNull();
    expect(ad.name).toBe('G1 ad A');
  });

  it('POST /ads/new with own ad set still works', async () => {
    const res = await post('/admin/ads/ads/new', { ad_set_id: setA, name: `ok-${RUN}` });
    expect(res.status).toBe(302);
    expect(count('ads', 'name = ? AND tenant_id = ?', `ok-${RUN}`, TENANT_A)).toBe(1);
  });

  it('POST /adsets/new with another tenant campaign_id or audience_id -> 403', async () => {
    expect((await post('/admin/ads/adsets/new', { campaign_id: campB, name: `x-${RUN}-3` })).status).toBe(403);
    expect((await post('/admin/ads/adsets/new', { campaign_id: campA, audience_id: audienceB, name: `x-${RUN}-3` })).status).toBe(403);
    expect(count('ad_sets', 'name = ?', `x-${RUN}-3`)).toBe(0);
  });

  it('POST /adsets/:id/edit with another tenant audience_id -> 403', async () => {
    const res = await post(`/admin/ads/adsets/${setA}/edit`, { campaign_id: campA, audience_id: audienceB, name: 'G1 set A' });
    expect(res.status).toBe(403);
    expect(count('ad_sets', 'id = ? AND audience_id IS NULL', setA)).toBe(1);
  });

  it('POST /audiences/new, /creatives/new, /campaigns/new with another tenant ad_account_id -> 403', async () => {
    expect((await post('/admin/ads/audiences/new', { ad_account_id: accB, name: `x-${RUN}-4` })).status).toBe(403);
    expect((await post('/admin/ads/creatives/new', { ad_account_id: accB, name: `x-${RUN}-4` })).status).toBe(403);
    expect((await post('/admin/ads/campaigns/new', { ad_account_id: accB, name: `x-${RUN}-4` })).status).toBe(403);
    expect(count('audience_segments', 'name = ?', `x-${RUN}-4`)).toBe(0);
    expect(count('ad_creatives', 'name = ?', `x-${RUN}-4`)).toBe(0);
    expect(count('ad_campaigns', 'name = ?', `x-${RUN}-4`)).toBe(0);
  });
});

describe('kimi g1: creative push/toggle never uses another tenant ad account', () => {
  it('creative pointing at a foreign ad account -> 404 on push and toggle', async () => {
    const cr = createAdCreative({ adAccountId: accB, name: 'G1 legacy cross ref', tenantId: TENANT_A, externalCreativeId: 'ext-cr' }).id;
    expect((await post(`/admin/ads/creatives/${cr}/push`, {})).status).toBe(404);
    expect((await post(`/admin/ads/creatives/${cr}/toggle-status`, {})).status).toBe(404);
  });
});

describe('kimi g1: A/B winner must be a variant of the test in the caller tenant', () => {
  it('winner_ad_id of another tenant -> 404 and the foreign ad is untouched', async () => {
    const origin = createAd({ adSetId: setA, name: 'G1 ab origin', status: 'draft', tenantId: TENANT_A }).id;
    createAdAbTest({ name: `G1 ab ${RUN}`, adId: origin });
    db.prepare("UPDATE ads SET status = 'paused' WHERE id = ?").run(adB);
    const res = await post(`/admin/ads/ads/${origin}/ab-test/winner`, { winner_ad_id: adB });
    expect(res.status).toBe(404);
    expect(getAdById(adB)!.status).toBe('paused');
    const ok = await post(`/admin/ads/ads/${origin}/ab-test/winner`, { winner_ad_id: origin });
    expect(ok.status).toBe(302);
    expect(getAdById(origin)!.status).toBe('active');
    db.prepare("UPDATE ads SET status = 'active' WHERE id = ?").run(adB);
  });
});

describe('kimi g1: recommendations are tenant scoped', () => {
  it('tenant A does not see tenant B ads in /recommendations', async () => {
    const today = new Date().toISOString().slice(0, 10);
    upsertAdMetric({ adId: adB, campaignId: campB, adsetId: setB, metricDate: today, impressions: 5000, clicks: 1, spend: 10, tenantId: TENANT_B });
    const res = await get('/admin/ads/recommendations');
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain(AD_B_NAME);
    const { getAdsRecommendations } = await import('./ads-ai');
    expect(getAdsRecommendations(200, TENANT_B).some((r) => r.adId === adB)).toBe(true);
    expect(getAdsRecommendations(200, TENANT_A).some((r) => r.adId === adB)).toBe(false);
  });
});

describe('kimi g1: metrics account filter', () => {
  it('account_id keeps only metrics of campaigns on that account', async () => {
    const adA2 = createAd({ adSetId: setA2, name: 'G1 ad A2', status: 'draft', tenantId: TENANT_A }).id;
    upsertAdMetric({ adId: adA, campaignId: campA, adsetId: setA, metricDate: '2026-05-10', network: 'meta', impressions: 13579, tenantId: TENANT_A });
    upsertAdMetric({ adId: adA2, campaignId: campA2, adsetId: setA2, metricDate: '2026-05-10', network: 'meta', impressions: 24680, tenantId: TENANT_A });
    const html = await (await get(`/admin/ads/metrics?account_id=${accA}`)).text();
    expect(html).toContain((13579).toLocaleString('es-AR'));
    expect(html).not.toContain((24680).toLocaleString('es-AR'));
  });
});

describe('kimi g1: combined report organic params bound in placeholder order', () => {
  it('tenant-scoped organic impressions are counted', async () => {
    const draft = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('G1', 'x', 'post', 'pending', ?)").run(TENANT_A).lastInsertRowid);
    const pub = Number(db.prepare("INSERT INTO publications (draft_id, channel, status, tenant_id) VALUES (?, 'linkedin_page', 'success', ?)").run(draft, TENANT_A).lastInsertRowid);
    db.prepare("INSERT INTO linkedin_analytics (publication_id, likes, comments, shares, impressions, clicks, fetched_at) VALUES (?, 0, 0, 0, 4321, 0, '2026-06-15T12:00:00.000Z')").run(pub);
    const html = await (await get('/admin/ads/combined-report?since=2026-06-01&until=2026-06-30')).text();
    expect(html).toContain(`${(4321).toLocaleString('es-AR')}</div><div style="color:var(--muted);font-size:0.85rem">Impresiones orgánicas`);
  });
});

describe('kimi g1: sync matches external ids only within the campaign tenant', () => {
  it('a colliding external ad set / ad id of another tenant is never updated', async () => {
    global.fetch = (async () => new Response(JSON.stringify({ data: [{ id: EXT, adset_id: EXT, name: 'Synced', status: 'PAUSED' }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })) as unknown as typeof fetch;
    try {
      await post(`/admin/ads/campaigns/${campA}/sync`, {});
    } finally {
      global.fetch = originalFetch;
    }
    expect(count('ad_sets', 'id = ? AND name = ?', setB, 'G1 set B')).toBe(1);
    expect(count('ads', 'id = ? AND name = ? AND status = ?', adB, AD_B_NAME, 'active')).toBe(1);
    expect(count('ad_sets', 'external_adset_id = ? AND tenant_id = ?', EXT, TENANT_A)).toBe(1);
    expect(count('ads', 'external_ad_id = ? AND tenant_id = ?', EXT, TENANT_A)).toBe(1);
  });
});
