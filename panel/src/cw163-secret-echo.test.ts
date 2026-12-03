/**
 * cw163-secret-echo.test.ts - CW-163 Fix 1: secret echo regression tests.
 *
 * Three admin edit forms used to re-render the stored secret into the HTML
 * input value (email config api_key, ollama_api_key app setting, website
 * deploy api_key). All three are now write-only fields (value="" + blank-means
 * keep placeholder), and the app setting / website key are stored encrypted.
 *
 * Expected result: the rendered page never contains the plaintext secret nor
 * the stored ciphertext for any of the three forms -> BLOCKED.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { db, createEmailConfig, deleteEmailConfig, createWebsite, deleteWebsite, setAppSetting, getAppSetting } from './db';
import { createUser, createSession } from './auth';
import { resetRateLimits } from './security';
import { encryptSecretSafe } from './crypto';
import { getRoleByName, getPermissionByName } from './rbac';

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const TENANT = `cw163e-${RUN}`;
const USER = `cw163e-user-${RUN}`;
const SECRET = 'cw163-ECHO-leak-7f3a9b-PLAINTEXT';

let app: any;
let session = '', csrf = '';
let emailConfigId = 0;
let websiteId = 0;
let prevOllamaKey: string | undefined;

async function get(path: string): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`, {
    headers: {
      Cookie: `session=${session}; csrf_token=${csrf}`,
      'x-csrf-token': csrf,
    },
  }));
}

describe('CW-163: admin forms do not echo stored secrets', () => {
  beforeAll(async () => {
    process.env.PORT = '0';
    resetRateLimits();
    // The dev DB may predate the email.* permissions: upsert + link to admin
    // role idempotently (same pattern as case-studies.test.ts).
    db.prepare(`
      INSERT INTO permissions (name, description, resource, action)
      VALUES ('email.manage', 'Gestionar configuraciones de email', 'email', 'manage')
      ON CONFLICT(name) DO NOTHING
    `).run();
    const adminRole = getRoleByName('admin');
    const emailPerm = getPermissionByName('email.manage');
    if (adminRole && emailPerm) {
      db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(adminRole.id, emailPerm.id);
    }
    db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT, TENANT, TENANT);
    const user = await createUser(USER, 'TestPass1234!!!', 'admin', undefined, true, TENANT);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP, user.id);
    const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = s.session; csrf = s.csrf;
    app = (await import('./index')).app;

    // Fixtures belong to the user's tenant (GNORM N35: by-id reads are tenant-scoped).
    const { runWithTenantScope } = await import('./tenant-scope');
    const cfg = runWithTenantScope(TENANT, () => createEmailConfig({
      name: 'CW163 Echo Config',
      provider: 'resend',
      apiKey: SECRET,
      fromName: 'CW163',
      fromEmail: 'cw163@example.com',
    }));
    emailConfigId = cfg.id;

    prevOllamaKey = getAppSetting('ollama_api_key');
    setAppSetting('ollama_api_key', encryptSecretSafe(SECRET));

    const site = runWithTenantScope(TENANT, () => createWebsite({
      name: 'CW163 Echo Site',
      slug: `cw163-echo-${RUN}`,
      deployMethod: 'webhook',
      apiKey: SECRET,
    }));
    websiteId = site.id;
  });

  afterAll(() => {
    deleteEmailConfig(emailConfigId);
    deleteWebsite(websiteId);
    // Restore previous ollama key (or blank it out).
    if (prevOllamaKey !== undefined) setAppSetting('ollama_api_key', prevOllamaKey);
    else setAppSetting('ollama_api_key', '');
    db.prepare('DELETE FROM users WHERE username = ?').run(USER);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(TENANT);
  });

  it('email config edit form does not echo the API key (plaintext or ciphertext)', async () => {
    const res = await get(`/admin/email-configs/${emailConfigId}/edit`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain(SECRET);
    const raw = db.prepare('SELECT api_key_encrypted FROM email_configs WHERE id = ?').get(emailConfigId) as any;
    expect(html).not.toContain(raw.api_key_encrypted);
  });

  it('app settings form (embebido en el hub) does not echo ollama_api_key (plaintext or ciphertext)', async () => {
    // GET /admin/app-settings ahora es un redirect al hub de configuración;
    // el formulario vive embebido en /admin/settings-panel#hub-app-settings.
    const redirect = await get('/admin/app-settings');
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get('location')).toContain('/admin/settings-panel');
    const res = await get('/admin/settings-panel');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain(SECRET);
    expect(html).not.toContain(encryptSecretSafe(SECRET));
  });

  it('website edit form does not echo the deploy API key (plaintext or ciphertext)', async () => {
    const res = await get(`/admin/websites/${websiteId}/edit`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain(SECRET);
    const raw = db.prepare('SELECT api_key FROM websites WHERE id = ?').get(websiteId) as any;
    expect(html).not.toContain(raw.api_key);
  });
});
