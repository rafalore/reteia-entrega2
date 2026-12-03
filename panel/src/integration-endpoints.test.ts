/*
 * integration-endpoints.test.ts - Tests de los endpoints JSON de testing de
 * integraciones (CW-177).
 *
 * Cubre:
 *   - POST /admin/settings/test-facebook: lee client_id/client_secret del
 *     wizard de Facebook (wizard_progress), prueba contra Graph API con app
 *     access token (app_id|app_secret) y devuelve {success, message?, error?}.
 *   - POST /admin/settings/test-linkedin: un resultado por tipo de app
 *     (personal, page, community) con configured/success según app_settings y
 *     cuentas conectadas.
 *   - POST /admin/wizard/email-channel/test-send: valida test_email, rechaza
 *     reteiamailing (envía por campañas), envía vía sendTestEmail para
 *     providers de API key y vía sendEmailSmtp para SMTP.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

import { createSession } from './auth';
import { db, saveWizardProgress, setAppSetting } from './db';
import { encryptSecretSafe } from './crypto';
import { app } from './index';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front has its own tests.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });

const originalFetch = global.fetch;

describe('endpoints de testing de integraciones', () => {
  let sessionOwner = '';
  let csrfOwner = '';
  let fetchCalls: { url: string; init?: RequestInit }[] = [];
  let graphStatus = 200;
  let graphBody: any = { id: 'app-123' };

  const postJson = (path: string, payload: unknown) =>
    app.fetch(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        Cookie: `session=${sessionOwner}; csrf_token=${csrfOwner}`,
        'x-csrf-token': csrfOwner,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload ?? {}),
    }));

  beforeAll(async () => {
    // Base compartida entre archivos de test: permisos y owner idempotentes.
    // app_settings no se crea en db.ts: la crean solo los tests que la usan;
    // la creamos acá también para poder correr este archivo de forma aislada.
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'integ-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run('JBSWY3DPEHPK3PXP');
    db.prepare('UPDATE users SET tenant_id = NULL, role = ? WHERE id = 1').run('admin');
    const owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    const sOwner = await createSession(owner);
    sessionOwner = sOwner.session;
    csrfOwner = sOwner.csrf;

    const { getRoleByName, getPermissionByName } = await import('./rbac');
    const adminRole = getRoleByName('admin');
    for (const [name, desc, res, act] of [
      ['social.edit', 'Gestionar acciones sociales', 'social', 'edit'],
      ['email.edit', 'Editar email', 'email', 'edit'],
    ] as Array<[string, string, string, string]>) {
      db.prepare('INSERT INTO permissions (name, description, resource, action) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO NOTHING').run(name, desc, res, act);
      const perm = getPermissionByName(name);
      if (adminRole && perm) {
        db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(adminRole.id, perm.id);
      }
    }
    if (adminRole) {
      db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (1, ?)').run(adminRole.id);
    }

    // Estado determinista: sin progreso de wizards ni apps de LinkedIn de
    // corridas anteriores (la base de prueba persiste entre archivos).
    db.prepare("DELETE FROM wizard_progress WHERE user_id = 1 AND wizard_id IN ('facebook', 'email-channel')").run();
    db.prepare("DELETE FROM app_settings WHERE key LIKE 'linkedin_app_%'").run();

    fetchCalls = [];
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('graph.facebook.com')) {
        return new Response(JSON.stringify(graphBody), {
          status: graphStatus,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.brevo.com')) {
        return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  });

  afterAll(() => {
    global.fetch = originalFetch;
    db.prepare("DELETE FROM wizard_progress WHERE user_id = 1 AND wizard_id IN ('facebook', 'email-channel')").run();
    db.prepare("DELETE FROM app_settings WHERE key LIKE 'linkedin_app_%'").run();
  });

  describe('POST /admin/settings/test-facebook', () => {
    it('devuelve 400 si el wizard de Facebook no tiene credenciales', async () => {
      const res = await postJson('/admin/settings/test-facebook', {});
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.success).toBe(false);
    });

    it('prueba la app contra Graph API con app access token', async () => {
      saveWizardProgress(1, 'facebook', 2, { client_id: 'app-123', client_secret: 'secret-xyz' });
      const res = await postJson('/admin/settings/test-facebook', {});
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      const graphCall = fetchCalls.find(c => c.url.includes('graph.facebook.com/v18.0/app-123'));
      expect(graphCall).toBeDefined();
      expect(graphCall!.url).toContain(encodeURIComponent('app-123|secret-xyz'));
    });

    it('propaga el error del Graph API', async () => {
      graphStatus = 400;
      graphBody = { error: { message: 'Invalid appsecret', code: 401 } };
      const res = await postJson('/admin/settings/test-facebook', {});
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.error).toContain('Invalid appsecret');
      graphStatus = 200;
      graphBody = { id: 'app-123' };
    });
  });

  describe('POST /admin/settings/test-linkedin', () => {
    // getLinkedInAppConfig cae a variables de entorno (config.linkedin[type])
    // cuando no hay credenciales guardadas en app_settings. El .env de este
    // repo tiene las 3 apps cargadas, así que "configured" solo es
    // determinista comparándolo contra el entorno.
    const envConfigured = (type: string): boolean => {
      const envByType: Record<string, string | undefined> = {
        personal: process.env.LINKEDIN_CLIENT_ID,
        page: process.env.LINKEDIN_PAGE_CLIENT_ID,
        community: process.env.LINKEDIN_COMMUNITY_CLIENT_ID,
      };
      return !!(envByType[type] || '').trim();
    };

    it('reporta el estado de configuración real (guardadas + entorno) por tipo', async () => {
      const res = await postJson('/admin/settings/test-linkedin', {});
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.results).toHaveLength(3);
      for (const r of body.results) {
        expect(r.configured).toBe(envConfigured(r.type));
        if (!r.configured) expect(r.success).toBe(false);
      }
    });

    it('reporta configurada la app personal sin cuenta conectada', async () => {
      setAppSetting('linkedin_app_personal_client_id', 'li-client');
      setAppSetting('linkedin_app_personal_client_secret', encryptSecretSafe('li-secret'));
      const res = await postJson('/admin/settings/test-linkedin', {});
      const body = await res.json();
      const personal = body.results.find((r: any) => r.type === 'personal');
      expect(personal.configured).toBe(true);
      expect(personal.success).toBe(true);
      const page = body.results.find((r: any) => r.type === 'page');
      expect(page.configured).toBe(envConfigured('page'));
    });
  });

  describe('POST /admin/wizard/email-channel/test-send', () => {
    it('rechaza email de destino inválido', async () => {
      const res = await postJson('/admin/wizard/email-channel/test-send', { test_email: 'no-es-email' });
      expect(res.status).toBe(400);
    });

    it('devuelve 400 si el wizard no tiene proveedor elegido', async () => {
      const res = await postJson('/admin/wizard/email-channel/test-send', { test_email: 'test@example.com' });
      expect(res.status).toBe(400);
    });

    it('rechaza reteiamailing (envía mediante campañas)', async () => {
      saveWizardProgress(1, 'email-channel', 1, { provider: 'reteiamailing' });
      const res = await postJson('/admin/wizard/email-channel/test-send', { test_email: 'test@example.com' });
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.error).toContain('campañas');
    });

    it('envía con API key del wizard vía provider (brevo)', async () => {
      saveWizardProgress(1, 'email-channel', 2, {
        provider: 'brevo', api_key: 'brevo-key', from_email: 'hola@example.com', from_name: 'Comway',
      });
      const res = await postJson('/admin/wizard/email-channel/test-send', { test_email: 'test@example.com' });
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(fetchCalls.some(c => c.url.includes('api.brevo.com'))).toBe(true);
    });

    it('devuelve 400 si falta la API key', async () => {
      saveWizardProgress(1, 'email-channel', 2, { provider: 'resend', from_email: 'hola@example.com' });
      const res = await postJson('/admin/wizard/email-channel/test-send', { test_email: 'test@example.com' });
      expect(res.status).toBe(400);
    });
  });
});
