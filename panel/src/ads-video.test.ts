/**
 * ads-video.test.ts - CW-169: subida de video a Meta Ads + scoping multi-tenant del modulo ads.
 *
 * Cubre dos entregas:
 *  - B (video en ads Meta): uploadVideo resumible del MetaAdsConnector
 *    (start/transfer/finish) y la ruta POST /admin/ads/creatives/:id/push,
 *    que publica creativos tipo "video" con object_story_spec.video_data,
 *    valida tamano (PANEL_ADS_VIDEO_MAX_MB) y rechaza canales sin soporte.
 *  - A4 (scoping multi-tenant): las rutas de campanas listan, muestran y crean
 *    con tenantScope/tenantIdForInsert, de modo que un tenant no ve ni accede
 *    a recursos de otro tenant.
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

import { db, createAdAccount, createAdCampaign, createAdCreative, createMediaAsset, setFeatureOverride, clearFeatureOverrides, type AdAccount } from './db';
import { createUser, createSession } from './auth';
import { resetRateLimits } from './security';
import { getRoleByName, getPermissionByName, setUserRoles } from './rbac';
import { MetaAdsConnector } from './ads-connectors';
import { writeFileSync, rmSync, mkdirSync } from 'fs';
import { resolve } from 'path';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });


const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const TENANT_A = `cw169s-a-${RUN}`;
const TENANT_B = `cw169s-b-${RUN}`;
const USER_A = `cw169s-user-a-${RUN}`;
const USER_B = `cw169s-user-b-${RUN}`;
const CAMPAIGN_A = `Campaña CW169 A ${RUN}`;
const CAMPAIGN_B = `Campaña CW169 B ${RUN}`;
const VIDEO_FILENAME = `cw169-video-${RUN}.mp4`;

let app: any;
let sessionA = '', csrfA = '';
let sessionB = '', csrfB = '';
let sessionOwner = '';
let accountAId = 0, accountBId = 0;
let campaignAId = 0, campaignBId = 0;
let videoAssetId = 0;
let creativeVideoId = 0;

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
 * installMetaUploadMock - Mockea global.fetch para simular la subida resumible
 * de Meta (start/transfer/finish) y la creacion del creativo en /adcreatives.
 * La fase transfer avanza el offset segun el tamaño del chunk recibido.
 */
function installMetaUploadMock(opts: { transferStatus?: number } = {}): void {
  fetchCalls = [];
  (global.fetch as any) = async (input: any, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    fetchCalls.push({ url, init });
    const body = init?.body;
    if (body instanceof URLSearchParams) {
      const phase = body.get('upload_phase');
      if (phase === 'start') {
        return jsonResponse({ upload_session_id: 'sess1', video_id: 'meta_video_1', start_offset: 0 });
      }
      if (phase === 'finish') {
        return jsonResponse({ success: true, video_id: 'meta_video_1' });
      }
      // Cualquier otro POST form-encoded (p.ej. /adcreatives).
      return jsonResponse({ id: 'ext_creative_1' });
    }
    if (body instanceof FormData) {
      const offset = Number(body.get('start_offset'));
      const chunk = body.get('video_file_chunk');
      const chunkSize = chunk instanceof Blob ? chunk.size : 0;
      if (opts.transferStatus && opts.transferStatus >= 400) {
        return jsonResponse({ error: { message: 'upload failed' } }, opts.transferStatus);
      }
      return jsonResponse({ start_offset: offset + chunkSize });
    }
    return jsonResponse({});
  };
}

/**
 * mockMetaAccount - Cuenta Meta fake apta para el conector (token sin prefijo
 * "enc:", que decryptSecret devuelve tal cual).
 */
function mockMetaAccount(): AdAccount {
  return {
    id: 1,
    channel: 'meta_ads',
    ad_account_id: 'act_123',
    access_token: 'encrypted-token',
    status: 'active',
    metadata: '{}',
    last_error: null,
    created_by: 1,
    created_at: '',
    updated_at: '',
    network_account_id: null,
    tenant_id: TENANT_A,
  } as AdAccount;
}

function transferCalls(): FetchCall[] {
  return fetchCalls.filter((c) => c.init?.body instanceof FormData);
}

function searchParamCalls(): FetchCall[] {
  return fetchCalls.filter((c) => c.init?.body instanceof URLSearchParams);
}

beforeAll(async () => {
  process.env.PORT = '0';
  resetRateLimits();
  setFeatureOverride('ads', true);

  // Permisos del modulo ads para el rol admin (idempotente).
  const perms: Array<[string, string, string, string]> = [
    ['ads.view', 'Ver ads', 'ads', 'view'],
    ['ads.manage', 'Gestionar ads', 'ads', 'manage'],
    ['ads.metrics.sync', 'Sincronizar metricas de ads', 'ads', 'manage'],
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

  // Dueno: user id=1 sin tenant ve todos los tenants.
  // Owner fixture: other test files may have changed user #1's role or tenant.
  db.prepare("UPDATE users SET tenant_id = NULL, role = 'admin' WHERE id = 1").run();
  let owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
  if (!owner) {
    db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'cw169s-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run(TOTP);
    owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
  }
  if (owner) {
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = 1').run(TOTP);
    if (adminRole) setUserRoles(1, [adminRole.id]);
    sessionOwner = (await createSession(owner)).session;
  }

  app = (await import('./index')).app;

  // Seed de cuentas y campanas para los tests de scoping.
  const accountA = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_123', accessToken: 'token', createdBy: null, tenantId: TENANT_A });
  const accountB = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_456', accessToken: 'token', createdBy: null, tenantId: TENANT_B });
  accountAId = accountA.id;
  accountBId = accountB.id;
  campaignAId = createAdCampaign({ adAccountId: accountA.id, name: CAMPAIGN_A, tenantId: TENANT_A }).id;
  campaignBId = createAdCampaign({ adAccountId: accountB.id, name: CAMPAIGN_B, tenantId: TENANT_B }).id;

  // Asset de video con su archivo en disco (1 KB, un solo chunk).
  const asset = createMediaAsset({
    name: 'CW169 spot',
    type: 'video',
    filename: VIDEO_FILENAME,
    originalName: 'spot.mp4',
    mimeType: 'video/mp4',
    sizeBytes: 1024,
  });
  videoAssetId = asset.id;
  const videoDir = resolve(process.cwd(), 'public', 'generated');
  mkdirSync(videoDir, { recursive: true });
  writeFileSync(resolve(videoDir, VIDEO_FILENAME), Buffer.alloc(1024, 7));

  // Creativo de video del tenant A apuntando al asset.
  creativeVideoId = createAdCreative({
    adAccountId: accountA.id,
    name: `Creativo video CW169 ${RUN}`,
    creativeType: 'video',
    assetIdsJson: [videoAssetId],
    title: 'Titulo video',
    body: 'Mensaje del video',
    callToAction: 'LEARN_MORE',
    url: 'https://marca.example/landing',
    tenantId: TENANT_A,
  }).id;
});

afterAll(() => {
  global.fetch = originalFetch;
  clearFeatureOverrides();
  db.prepare('DELETE FROM ad_metrics WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM ads WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM ad_creatives WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM ad_sets WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM audience_segments WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM ad_campaigns WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM ad_accounts WHERE tenant_id IN (?, ?)').run(TENANT_A, TENANT_B);
  db.prepare('DELETE FROM media_assets WHERE id = ?').run(videoAssetId);
  db.prepare('DELETE FROM users WHERE username IN (?, ?)').run(USER_A, USER_B);
  db.prepare('DELETE FROM tenants WHERE id IN (?, ?)').run(TENANT_A, TENANT_B);
  try {
    rmSync(resolve(process.cwd(), 'public', 'generated', VIDEO_FILENAME));
  } catch {
    // El archivo ya puede haber sido eliminado.
  }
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

describe('MetaAdsConnector.uploadVideo (subida resumible)', () => {
  beforeEach(() => installMetaUploadMock());
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('sube un video de un chunk y devuelve el video_id', async () => {
    const connector = new MetaAdsConnector();
    const res = await connector.uploadVideo(
      mockMetaAccount(),
      { buffer: new Uint8Array(1024).fill(7) },
      { filename: 'spot.mp4' }
    );
    expect(res.ok).toBe(true);
    expect(res.videoId).toBe('meta_video_1');

    // Orden de fases: start (form-encoded) -> transfer (FormData) -> finish.
    const encoded = searchParamCalls();
    expect(encoded.length).toBe(2);
    const startBody = encoded[0].init?.body as URLSearchParams;
    expect(startBody.get('upload_phase')).toBe('start');
    expect(startBody.get('file_size')).toBe('1024');
    expect(startBody.get('file_name')).toBe('spot.mp4');
    const finishBody = encoded[1].init?.body as URLSearchParams;
    expect(finishBody.get('upload_phase')).toBe('finish');
    expect(finishBody.get('upload_session_id')).toBe('sess1');

    const transfers = transferCalls();
    expect(transfers.length).toBe(1);
    const form = transfers[0].init?.body as FormData;
    expect(form.get('upload_phase')).toBe('transfer');
    expect(form.get('upload_session_id')).toBe('sess1');
    expect(form.get('start_offset')).toBe('0');
    const chunk = form.get('video_file_chunk');
    expect(chunk).toBeInstanceOf(Blob);
    expect((chunk as Blob).size).toBe(1024);
    expect((chunk as Blob).type).toBe('video/mp4');
  });

  it('un video de 5 MB se envia en 2 chunks de 4 MB + resto', async () => {
    const connector = new MetaAdsConnector();
    const fiveMb = 5 * 1024 * 1024;
    const res = await connector.uploadVideo(mockMetaAccount(), { buffer: new Uint8Array(fiveMb).fill(1) });
    expect(res.ok).toBe(true);
    expect(res.videoId).toBe('meta_video_1');

    const transfers = transferCalls();
    expect(transfers.length).toBe(2);
    const first = transfers[0].init?.body as FormData;
    const second = transfers[1].init?.body as FormData;
    expect(first.get('start_offset')).toBe('0');
    expect((first.get('video_file_chunk') as Blob).size).toBe(4 * 1024 * 1024);
    expect(second.get('start_offset')).toBe(String(4 * 1024 * 1024));
    expect((second.get('video_file_chunk') as Blob).size).toBe(1024 * 1024);
  });

  it('falla si la fase transfer responde con error', async () => {
    installMetaUploadMock({ transferStatus: 400 });
    const connector = new MetaAdsConnector();
    const res = await connector.uploadVideo(mockMetaAccount(), { buffer: new Uint8Array(1024).fill(7) });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('Falló la subida del video');
  });

  it('falla si no recibe buffer ni path', async () => {
    const connector = new MetaAdsConnector();
    const res = await connector.uploadVideo(mockMetaAccount(), {});
    expect(res.ok).toBe(false);
    expect(res.error).toContain('No se recibió el contenido');
    expect(fetchCalls.length).toBe(0);
  });
});

describe('CW-169: push de creativo de video (e2e)', () => {
  beforeEach(() => installMetaUploadMock());
  afterEach(() => {
    global.fetch = originalFetch;
    // Restaurar el tamaño del asset entre tests (el de tamaño máximo lo modifica).
    db.prepare('UPDATE media_assets SET size_bytes = ? WHERE id = ?').run(1024, videoAssetId);
  });

  it('publica con object_story_spec.video_data y CTA solo cuando hay URL', async () => {
    const res = await post(`/admin/ads/creatives/${creativeVideoId}/push`, sessionA, csrfA);
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain(`/admin/ads/creatives/${creativeVideoId}`);
    expect(location).toContain('error=0');

    // Se hizo la subida resumible antes de publicar.
    expect(searchParamCalls().some((c) => (c.init?.body as URLSearchParams).get('upload_phase') === 'start')).toBe(true);
    expect(transferCalls().length).toBe(1);

    // El POST a /adcreatives lleva video_data con el video_id y sin link_data.
    const creativeCall = fetchCalls.find((c) => c.url.includes('/adcreatives'));
    expect(creativeCall).toBeDefined();
    const body = creativeCall!.init?.body as URLSearchParams;
    const spec = JSON.parse(body.get('object_story_spec') || '{}');
    expect(spec.video_data).toBeDefined();
    expect(spec.video_data.video_id).toBe('meta_video_1');
    expect(spec.video_data.message).toBe('Mensaje del video');
    expect(spec.video_data.call_to_action.type).toBe('LEARN_MORE');
    expect(spec.video_data.call_to_action.value.link).toBe('https://marca.example/landing');
    expect(spec.link_data).toBeUndefined();
    expect(spec.photo_data).toBeUndefined();
  });

  it('omite el CTA cuando el creativo no tiene URL', async () => {
    db.prepare('UPDATE ad_creatives SET url = NULL WHERE id = ?').run(creativeVideoId);
    const res = await post(`/admin/ads/creatives/${creativeVideoId}/push`, sessionA, csrfA);
    expect(res.status).toBe(302);
    const creativeCall = fetchCalls.find((c) => c.url.includes('/adcreatives'));
    expect(creativeCall).toBeDefined();
    const body = creativeCall!.init?.body as URLSearchParams;
    const spec = JSON.parse(body.get('object_story_spec') || '{}');
    expect(spec.video_data.video_id).toBe('meta_video_1');
    expect(spec.video_data.call_to_action).toBeUndefined();
    db.prepare('UPDATE ad_creatives SET url = ? WHERE id = ?').run('https://marca.example/landing', creativeVideoId);
  });

  it('rechaza un video que supera el tamaño máximo sin llamar a la red', async () => {
    db.prepare('UPDATE media_assets SET size_bytes = ? WHERE id = ?').run(999_999_999_999, videoAssetId);
    const res = await post(`/admin/ads/creatives/${creativeVideoId}/push`, sessionA, csrfA);
    expect(res.status).toBe(302);
    const location = decodeURIComponent(res.headers.get('location') || '');
    expect(location).toContain('error=1');
    expect(location).toContain('tamaño máximo');
    expect(fetchCalls.length).toBe(0);
  });

  it('rechaza el push de video en canales sin soporte (LinkedIn)', async () => {
    const liAccount = createAdAccount({ channel: 'linkedin_ads', adAccountId: 'urn:li:sponsoredAccount:1', accessToken: 'token', createdBy: null, tenantId: TENANT_A });
    const liAsset = createMediaAsset({
      name: 'CW169 spot LI',
      type: 'video',
      filename: VIDEO_FILENAME,
      mimeType: 'video/mp4',
      sizeBytes: 1024,
    });
    const liCreative = createAdCreative({
      adAccountId: liAccount.id,
      name: `Creativo video LI CW169 ${RUN}`,
      creativeType: 'video',
      assetIdsJson: [liAsset.id],
      tenantId: TENANT_A,
    });
    const res = await post(`/admin/ads/creatives/${liCreative.id}/push`, sessionA, csrfA);
    expect(res.status).toBe(302);
    const location = decodeURIComponent(res.headers.get('location') || '');
    expect(location).toContain('error=1');
    expect(location).toContain('no soporta la subida de videos');
    expect(fetchCalls.length).toBe(0);
    db.prepare('DELETE FROM ad_creatives WHERE id = ?').run(liCreative.id);
    db.prepare('DELETE FROM media_assets WHERE id = ?').run(liAsset.id);
    db.prepare('DELETE FROM ad_accounts WHERE id = ?').run(liAccount.id);
  });
});

describe('CW-169: scoping multi-tenant del módulo ads (A4)', () => {
  it('la lista solo muestra las campañas del tenant', async () => {
    const res = await get('/admin/ads/campaigns', sessionA);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(CAMPAIGN_A);
    expect(html).not.toContain(CAMPAIGN_B);
  });

  it('el detalle de una campaña de otro tenant devuelve 403', async () => {
    const res = await get(`/admin/ads/campaigns/${campaignBId}`, sessionA);
    expect(res.status).toBe(403);
  });

  it('la creación por formulario guarda con el tenant del usuario', async () => {
    const form = new FormData();
    form.append('ad_account_id', String(accountAId));
    form.append('name', `Campaña creada CW169 ${RUN}`);
    const res = await post('/admin/ads/campaigns/new', sessionA, csrfA, form);
    expect(res.status).toBe(302);
    const row = db.prepare('SELECT tenant_id FROM ad_campaigns WHERE name = ?').get(`Campaña creada CW169 ${RUN}`) as any;
    expect(row).toBeDefined();
    expect(row.tenant_id).toBe(TENANT_A);
    db.prepare('DELETE FROM ad_campaigns WHERE name = ?').run(`Campaña creada CW169 ${RUN}`);
  });

  it('el dueño (sin tenant) ve las campañas de ambos tenants', async () => {
    expect(sessionOwner).not.toBe('');
    const res = await get('/admin/ads/campaigns', sessionOwner);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(CAMPAIGN_A);
    expect(html).toContain(CAMPAIGN_B);
  });

  it('el tenant B no ve las campañas del tenant A', async () => {
    const res = await get('/admin/ads/campaigns', sessionB);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain(CAMPAIGN_A);
    expect(html).toContain(CAMPAIGN_B);
  });
});
