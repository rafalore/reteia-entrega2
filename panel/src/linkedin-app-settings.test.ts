/**
 * linkedin-app-settings.test.ts - LinkedIn app credentials persistence tests.
 *
 * Covers the wizard "Conectar LinkedIn" credentials step rewrite: the POST
 * /admin/settings/linkedin/app route (per-type Client ID / encrypted secret,
 * blank secret means "keep"), getLinkedInAppConfig settings-over-env priority
 * with env fallback intact, getLinkedInRedirectUri priority, and the three
 * independent forms rendered by the wizard step.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { execFileSync } from 'child_process';
import { resolve } from 'path';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

// Env must be set BEFORE importing any module that reads config/db at load time.
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = process.env.DATABASE_PATH || resolve(import.meta.dir, '../database/panel-test.db');
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-32chars-long!!';
process.env.PANEL_ENCRYPTION_KEY = process.env.PANEL_ENCRYPTION_KEY || 'test-encryption-key-32chars-long!!';
process.env.PANEL_URL = 'https://reteia.comway.com.ar:27443';

const { db, getAppSetting, deleteAppSetting, setAppSetting } = await import('./db');
const { decryptSecret } = await import('./crypto');
const { getLinkedInAppConfig, getLinkedInRedirectUri } = await import('./linkedin');
const { config } = await import('./config');
const { linkedinWizard } = await import('./wizards/linkedin');

const TYPES = ['personal', 'page', 'community'] as const;
const RUN = Date.now();
const TENANT = `liapp-${RUN}`;
const USER = `liapp-user-${RUN}`;

let app: any;
let session = '', csrf = '';

function cleanSettings() {
  for (const t of TYPES) {
    deleteAppSetting(`linkedin_app_${t}_client_id`);
    deleteAppSetting(`linkedin_app_${t}_client_secret`);
  }
}

async function post(path: string, form: Record<string, string>): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: `session=${session}; csrf_token=${csrf}`,
      'x-csrf-token': csrf,
    },
    body: new URLSearchParams(form).toString(),
  }));
}

describe('LinkedIn app credentials (wizard + settings)', () => {
  beforeAll(async () => {
    // Ensure the full schema exists even when the seeded test DB is missing
    // (same standalone-run pattern as docs-chat.test.ts).
    execFileSync('bun', ['run', 'scripts/migrate.ts'], {
      cwd: resolve(import.meta.dir, '..'),
      env: { ...process.env },
    });
    const { resetRateLimits } = await import('./security');
    resetRateLimits();
    const { createUser, createSession } = await import('./auth');
    db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT, TENANT, TENANT);
    const user = await createUser(USER, 'TestPass1234!!!', 'admin', undefined, true, TENANT);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', user.id);
    const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = s.session; csrf = s.csrf;
    app = (await import('./index')).app;
    cleanSettings();
  });

  afterAll(() => {
    cleanSettings();
    db.prepare('DELETE FROM users WHERE username = ?').run(USER);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(TENANT);
  });

  it('POST /admin/settings/linkedin/app guarda client_id y secret encriptado por tipo', async () => {
    const res = await post('/admin/settings/linkedin/app', {
      type: 'community',
      client_id: '77kyq3yaxbi0u5',
      client_secret: 'community-secret-123',
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/wizard/linkedin?step=2');

    expect(getAppSetting('linkedin_app_community_client_id')).toBe('77kyq3yaxbi0u5');
    const stored = getAppSetting('linkedin_app_community_client_secret')!;
    expect(stored).not.toBe('community-secret-123');
    expect(decryptSecret(stored)).toBe('community-secret-123');

    const cfg = getLinkedInAppConfig('community');
    expect(cfg.clientId).toBe('77kyq3yaxbi0u5');
    expect(cfg.clientSecret).toBe('community-secret-123');
  });

  it('secret vacío no pisa el guardado; al menos un campo es requerido', async () => {
    await post('/admin/settings/linkedin/app', { type: 'community', client_id: '77kyq3yaxbi0u5', client_secret: '' });
    expect(decryptSecret(getAppSetting('linkedin_app_community_client_secret')!)).toBe('community-secret-123');

    const res = await post('/admin/settings/linkedin/app', { type: 'page', client_id: '', client_secret: '  ' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=');
    expect(getAppSetting('linkedin_app_page_client_id')).toBeUndefined();
  });

  it('tipo inválido es rechazado', async () => {
    const res = await post('/admin/settings/linkedin/app', { type: 'botnet', client_id: 'x', client_secret: 'y' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=');
    expect(getAppSetting('linkedin_app_botnet_client_id')).toBeUndefined();
  });

  it('getLinkedInAppConfig prioriza settings sobre env y vuelve a env al borrarlos', async () => {
    const { encryptSecretSafe } = await import('./crypto');
    setAppSetting('linkedin_app_personal_client_id', '775p880g7w0nr0');
    setAppSetting('linkedin_app_personal_client_secret', encryptSecretSafe('settings-secret'));
    let cfg = getLinkedInAppConfig('personal');
    expect(cfg.clientId).toBe('775p880g7w0nr0');
    expect(cfg.clientSecret).toBe('settings-secret');

    deleteAppSetting('linkedin_app_personal_client_id');
    deleteAppSetting('linkedin_app_personal_client_secret');
    cfg = getLinkedInAppConfig('personal');
    expect(cfg.clientId).toBe(config.linkedin.personal.clientId);
    expect(cfg.clientSecret).toBe(config.linkedin.personal.clientSecret);
  });

  it('getLinkedInRedirectUri: env explícito gana; si no, la derivada de panelUrl por tipo', () => {
    const base = config.panelUrl.replace(/\/+$/, '');
    expect(getLinkedInRedirectUri('personal')).toBe(`${base}/admin/linkedin/callback`);
    expect(getLinkedInRedirectUri('page')).toBe(`${base}/admin/linkedin/page-callback`);
    expect(getLinkedInRedirectUri('community')).toBe(`${base}/admin/linkedin/community-callback`);

    process.env.LINKEDIN_COMMUNITY_REDIRECT_URI = 'https://example.com/custom-community';
    expect(getLinkedInRedirectUri('community')).toBe('https://example.com/custom-community');
    delete process.env.LINKEDIN_COMMUNITY_REDIRECT_URI;
    expect(getLinkedInRedirectUri('community')).toBe(`${base}/admin/linkedin/community-callback`);
  });

  it('el paso credentials renderiza tres formularios independientes', () => {
    const step = linkedinWizard.steps.find(s => s.id === 'credentials')!;
    const html = step.render!({
      wizardId: 'linkedin',
      stepIndex: 2,
      totalSteps: linkedinWizard.steps.length,
      data: {},
      panelUrl: config.panelUrl,
    } as any);

    expect(html.match(/action="\/admin\/settings\/linkedin\/app"/g)?.length).toBe(3);
    expect(html).toContain('name="type" value="personal"');
    expect(html).toContain('name="type" value="page"');
    expect(html).toContain('name="type" value="community"');
    expect(html).toContain('/admin/linkedin/connect/personal');
    expect(html).toContain('/admin/linkedin/connect/page');
    expect(html).toContain('/admin/linkedin/connect/community');
    // El formulario nunca re-renderiza el secret guardado (CW-163 parity).
    expect(html).not.toContain('settings-secret');
  });
});
