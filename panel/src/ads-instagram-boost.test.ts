/**
 * ads-instagram-boost.test.ts - CW-185: boost de Instagram con pago real.
 *
 * Cubre:
 *  - Push completo del boost a Meta via cola ads_jobs (job boost_push):
 *    cadena campana -> ad set -> creativo -> ad, con object_story_id para
 *    promocionar un post existente (page_id_ig_media_id), placements de
 *    Instagram (publisher_platforms/instagram_positions) y persistencia de
 *    cada external id.
 *  - Reintento idempotente: si una etapa falla, el error queda marcado por
 *    etapa en el job y al reintentar solo se crean las etapas faltantes.
 *  - Validacion de que la cuenta de Ads pertenezca a la misma pagina de
 *    Facebook/Instagram que la cuenta de Instagram (error amigable).
 *  - Aislamiento multi-tenant: un tenant no puede promocionar el post de
 *    Instagram de otro tenant.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'bun:test';

if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
  process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
}
if (!process.env.SESSION_SECRET) {
  process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
}

import {
  db,
  createAdAccount,
  createInstagramAccount,
  createPublication,
  setFeatureOverride,
  clearFeatureOverrides,
} from './db';
import { createUser, createSession } from './auth';
import { resetRateLimits } from './security';
import { getRoleByName, getPermissionByName } from './rbac';
import { processAdsJobs, type AdsJobStatus } from './ads-job-queue';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });


const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const TENANT_A = `cw185-a-${RUN}`;
const TENANT_B = `cw185-b-${RUN}`;
const USER_A = `cw185-user-a-${RUN}`;
const USER_B = `cw185-user-b-${RUN}`;

let app: any;
let sessionA = '', csrfA = '';
let sessionB = '', csrfB = '';
let accountAId = 0, accountBId = 0, accountWrongPageId = 0;
let instagramAccountId = 0;
let draftAId = 0, draftBId = 0;
let publicationAId = 0;

/** originalFetch - Referencia al fetch real para restaurar tras cada mock. */
const originalFetch = global.fetch;

type FetchCall = { url: string; init?: RequestInit };

/** fetchCalls - Registro de llamadas al fetch mockeado. */
let fetchCalls: FetchCall[] = [];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * installMetaChainMock - Mockea global.fetch para simular la cadena de
 * creacion en la Marketing API de Meta (campaigns/adsets/adcreatives/ads).
 * Cuando adsetsStatus >= 400, la creacion del ad set falla con error 400.
 */
function installMetaChainMock(opts: { adsetsStatus?: number } = {}): void {
  fetchCalls = [];
  (global.fetch as any) = async (input: any, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    fetchCalls.push({ url, init });
    if (url.includes('/campaigns')) return jsonResponse({ id: 'ext_campaign_1' });
    if (url.includes('/adsets')) {
      if (opts.adsetsStatus && opts.adsetsStatus >= 400) {
        return jsonResponse({ error: { message: 'Invalid parameter' } }, opts.adsetsStatus);
      }
      return jsonResponse({ id: 'ext_adset_1' });
    }
    if (url.includes('/adcreatives')) return jsonResponse({ id: 'ext_creative_1' });
    if (/\/ads$/.test(url)) return jsonResponse({ id: 'ext_ad_1' });
    return jsonResponse({});
  };
}

function postCallsTo(pathSuffix: string): FetchCall[] {
  // '/ads' es substring de '/adsets': para la raiz de ads se exige el final de path.
  if (pathSuffix === '/ads') {
    return fetchCalls.filter((c) => c.init?.method === 'POST' && /\/ads$/.test(c.url));
  }
  return fetchCalls.filter((c) => c.init?.method === 'POST' && c.url.includes(pathSuffix));
}

function bodyOf(call: FetchCall): URLSearchParams {
  return call.init?.body as URLSearchParams;
}

function findBoostPushJob(adId: number): { id: number; status: AdsJobStatus; error: string | null; retries: number } | undefined {
  return db
    .prepare("SELECT id, status, error, retries FROM ads_jobs WHERE type = 'boost_push' AND payload_json LIKE ? ORDER BY id DESC LIMIT 1")
    .get(`%"adId":${adId},%`) as { id: number; status: AdsJobStatus; error: string | null; retries: number } | undefined;
}

/** createBoost - Crea el boost local via POST del form y devuelve los ids parseados del HTML. */
async function createBoost(session: string, csrf: string, draftId: number, fields: Record<string, string>) {
  const form = new FormData();
  form.set('objective', 'engagement');
  form.set('budget', '20');
  form.set('ad_account_id', String(accountAId));
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  const res = await post(`/admin/ads/boost/${draftId}`, session, csrf, form);
  const html = await res.text();
  const adId = Number(/\/admin\/ads\/boost\/(\d+)\/push/.exec(html)?.[1] || 0);
  const campaignId = Number(/\/admin\/ads\/campaigns\/(\d+)/.exec(html)?.[1] || 0);
  const adsetId = Number(/\/admin\/ads\/adsets\/(\d+)\/edit/.exec(html)?.[1] || 0);
  const creativeId = Number(/\/admin\/ads\/creatives\/(\d+)\/edit/.exec(html)?.[1] || 0);
  return { res, html, adId, campaignId, adsetId, creativeId };
}

function externalIds(entity: string, id: number): string | null {
  const column = entity === 'campaign' ? 'external_campaign_id' : entity === 'adset' ? 'external_adset_id' : entity === 'creative' ? 'external_creative_id' : 'external_ad_id';
  const table = entity === 'campaign' ? 'ad_campaigns' : entity === 'adset' ? 'ad_sets' : entity === 'creative' ? 'ad_creatives' : 'ads';
  const row = db.prepare(`SELECT ${column} AS ext FROM ${table} WHERE id = ?`).get(id) as { ext: string | null } | undefined;
  return row?.ext ?? null;
}

beforeAll(async () => {
  process.env.PORT = '0';
  resetRateLimits();
  setFeatureOverride('ads', true);

  // Permisos del modulo ads para el rol admin (idempotente).
  const perms: Array<[string, string, string, string]> = [
    ['ads.view', 'Ver ads', 'ads', 'view'],
    ['ads.manage', 'Gestionar ads', 'ads', 'manage'],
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

  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT_A, TENANT_A, TENANT_A);
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT_B, TENANT_B, TENANT_B);

  const userA = await createUser(USER_A, 'TestPass1234!!!', 'admin', undefined, true, TENANT_A);
  const userB = await createUser(USER_B, 'TestPass1234!!!', 'admin', undefined, true, TENANT_B);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id IN (?, ?)').run(TOTP, userA.id, userB.id);
  const sA = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(userA.id) as any);
  const sB = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(userB.id) as any);
  sessionA = sA.session; csrfA = sA.csrf;
  sessionB = sB.session; csrfB = sB.csrf;

  app = (await import('./index')).app;

  // Cuentas Meta: A y B ligadas a page_111, C (tenant A) ligada a otra pagina.
  accountAId = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_cw185_a', networkAccountId: 'page_111', accessToken: 'token', tenantId: TENANT_A }).id;
  accountBId = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_cw185_b', networkAccountId: 'page_111', accessToken: 'token', tenantId: TENANT_B }).id;
  accountWrongPageId = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_cw185_wrong', networkAccountId: 'page_999', accessToken: 'token', tenantId: TENANT_A }).id;

  // Cuenta de Instagram ligada a page_111.
  const ig = createInstagramAccount({ name: `IG CW185 ${RUN}`, instagramId: 'ig_user_1', pageId: 'page_111', accessToken: 'token' });
  instagramAccountId = ig.id;

  // Borradores aprobados para abrir el form de boost.
  draftAId = Number(
    db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES (?, ?, 'post', 'approved', ?)")
      .run(`Borrador CW185 A ${RUN}`, 'Contenido del post', TENANT_A).lastInsertRowid
  );
  draftBId = Number(
    db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES (?, ?, 'post', 'approved', ?)")
      .run(`Borrador CW185 B ${RUN}`, 'Contenido del post B', TENANT_B).lastInsertRowid
  );

  // Post de Instagram publicado por el tenant A (ig media id = ig_media_123).
  const pub = createPublication({
    draftId: draftAId,
    channel: 'instagram',
    accountId: ig.id,
    status: 'success',
    externalId: 'ig_media_123',
    url: 'https://instagram.com/p/cw185',
    publishedAt: new Date().toISOString(),
  }, true);
  publicationAId = pub.id;
  db.prepare('UPDATE publications SET tenant_id = ? WHERE id = ?').run(TENANT_A, pub.id);
});

afterAll(() => {
  global.fetch = originalFetch;
  clearFeatureOverrides();
  db.prepare('DELETE FROM ads_jobs WHERE type = ? AND payload_json LIKE ?').run('boost_push', `%${TENANT_A}%`);
  db.prepare('DELETE FROM ads_jobs WHERE type = ? AND payload_json LIKE ?').run('boost_push', `%${TENANT_B}%`);
  db.prepare('DELETE FROM ads WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM ad_creatives WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM ad_sets WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM ad_campaigns WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM ad_accounts WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM publications WHERE draft_id IN (?, ?)').run(draftAId, draftBId);
  db.prepare('DELETE FROM drafts WHERE id IN (?, ?)').run(draftAId, draftBId);
  db.prepare('DELETE FROM instagram_accounts WHERE id = ?').run(instagramAccountId);
  db.prepare('DELETE FROM users WHERE username IN (?, ?)').run(USER_A, USER_B);
  db.prepare('DELETE FROM tenants WHERE id IN (?, ?)').run(TENANT_A, TENANT_B);
});

async function get(path: string, session: string): Promise<Response> {
  return app.request(path, { headers: { Cookie: `session=${session}` } });
}

async function post(path: string, session: string, csrf: string, form?: FormData): Promise<Response> {
  return app.request(path, {
    method: 'POST',
    headers: {
      Cookie: `session=${session}; csrf_token=${csrf}`,
      'x-csrf-token': csrf,
    },
    body: form ?? new FormData(),
  });
}

describe('CW-185 boost de Instagram (pago real via cola boost_push)', () => {
  beforeEach(() => installMetaChainMock());
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('push completo: crea la cadena en Meta con object_story_id y placements de Instagram', async () => {
    const created = await createBoost(sessionA, csrfA, draftAId, {
      ad_account_id: String(accountAId),
      boost_mode: 'existing_post',
      instagram_account_id: String(instagramAccountId),
      instagram_publication_id: String(publicationAId),
    });
    expect(created.res.status).toBe(200);
    expect(created.adId).toBeGreaterThan(0);
    expect(created.html).toContain('Campaña creada localmente');

    const pushRes = await post(`/admin/ads/boost/${created.adId}/push`, sessionA, csrfA);
    const pushHtml = await pushRes.text();
    expect(pushHtml).toContain('Push encolado');

    await processAdsJobs();

    // La cadena completa se ejecuto contra la Marketing API.
    const campaignCalls = postCallsTo('/campaigns');
    const adsetCalls = postCallsTo('/adsets');
    const creativeCalls = postCallsTo('/adcreatives');
    const adCalls = postCallsTo('/ads');
    expect(campaignCalls.length).toBe(1);
    expect(adsetCalls.length).toBe(1);
    expect(creativeCalls.length).toBe(1);
    expect(adCalls.length).toBe(1);
    expect(campaignCalls[0].url).toContain('act_cw185_a');

    // El creativo promueve el post existente via object_story_id = {page_id}_{ig_media_id}.
    const creativeBody = bodyOf(creativeCalls[0]);
    expect(creativeBody.get('object_story_id')).toBe('page_111_ig_media_123');

    // El ad set queda limitado a Instagram, con positions validos (incluye 'reels').
    const adsetBody = bodyOf(adsetCalls[0]);
    expect(adsetBody.get('publisher_platforms')).toBe('["instagram"]');
    const positions = JSON.parse(adsetBody.get('instagram_positions') || '[]') as string[];
    expect(positions).toContain('reels');
    expect(positions).toContain('stream');

    // Los budgets de Meta viajan en centavos (20 -> 2000).
    expect(bodyOf(campaignCalls[0]).get('daily_budget')).toBe('2000');

    // Cada external id quedo persistido en la base local.
    expect(externalIds('campaign', created.campaignId)).toBe('ext_campaign_1');
    expect(externalIds('adset', created.adsetId)).toBe('ext_adset_1');
    expect(externalIds('creative', created.creativeId)).toBe('ext_creative_1');
    expect(externalIds('ad', created.adId)).toBe('ext_ad_1');

    // El job termino en done.
    const job = findBoostPushJob(created.adId);
    expect(job?.status).toBe('done');
  });

  it('fallo en adsets: error por etapa, y el reintento no duplica la campaña ya creada', async () => {
    const created = await createBoost(sessionA, csrfA, draftAId, {
      ad_account_id: String(accountAId),
      boost_mode: 'existing_post',
      instagram_account_id: String(instagramAccountId),
      instagram_publication_id: String(publicationAId),
    });
    expect(created.adId).toBeGreaterThan(0);
    await post(`/admin/ads/boost/${created.adId}/push`, sessionA, csrfA);

    // Primer run: la campaña se crea, el ad set falla con 400.
    installMetaChainMock({ adsetsStatus: 400 });
    await processAdsJobs();

    let job = findBoostPushJob(created.adId);
    expect(job).toBeDefined();
    expect(job!.status).toBe('pending'); // retries < 3: vuelve a pending con backoff.
    expect(job!.error).toContain("Etapa 'ad set'");
    expect(postCallsTo('/campaigns').length).toBe(1);
    expect(postCallsTo('/adsets').length).toBe(1);
    // La campaña ya quedo persistida pese al fallo del ad set.
    expect(externalIds('campaign', created.campaignId)).toBe('ext_campaign_1');
    expect(externalIds('adset', created.adsetId)).toBeNull();

    // Reintento manual (se resetea el backoff) con Meta sana.
    installMetaChainMock();
    db.prepare("UPDATE ads_jobs SET status = 'pending', run_after = NULL WHERE id = ?").run(job!.id);
    await processAdsJobs();

    // Idempotente: la campaña no se recreo; siguen las etapas faltantes.
    expect(postCallsTo('/campaigns').length).toBe(0);
    expect(postCallsTo('/adsets').length).toBe(1);
    expect(postCallsTo('/adcreatives').length).toBe(1);
    expect(postCallsTo('/ads').length).toBe(1);
    expect(externalIds('adset', created.adsetId)).toBe('ext_adset_1');
    expect(externalIds('ad', created.adId)).toBe('ext_ad_1');

    job = findBoostPushJob(created.adId);
    expect(job!.status).toBe('done');
    expect(job!.error).toBeNull();
  });

  it('rechaza el boost cuando la cuenta de Ads pertenece a otra página', async () => {
    const form = new FormData();
    form.set('objective', 'engagement');
    form.set('budget', '20');
    form.set('ad_account_id', String(accountWrongPageId));
    form.set('boost_mode', 'existing_post');
    form.set('instagram_account_id', String(instagramAccountId));
    form.set('instagram_publication_id', String(publicationAId));
    const res = await post(`/admin/ads/boost/${draftAId}`, sessionA, csrfA, form);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('misma página de Facebook/Instagram');
    expect(html).not.toContain('Campaña creada localmente');
  });

  it('un tenant no puede promocionar el post de Instagram de otro tenant', async () => {
    const form = new FormData();
    form.set('objective', 'engagement');
    form.set('budget', '20');
    form.set('ad_account_id', String(accountBId));
    form.set('boost_mode', 'existing_post');
    form.set('instagram_account_id', String(instagramAccountId));
    form.set('instagram_publication_id', String(publicationAId));
    const res = await post(`/admin/ads/boost/${draftBId}`, sessionB, csrfB, form);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('no existe o pertenece a otro tenant');
    expect(html).not.toContain('Campaña creada localmente');
  });
});
