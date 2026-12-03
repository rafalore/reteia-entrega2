/**
 * cw202-nav-notifier-settings.test.ts - CW-202 (nav): el backend del notifier
 * (email + Slack) no tenia pantalla de configuracion. El fix agrega
 * GET /admin/settings/notifications con canales (estado + links), destinatarios
 * por evento (CRUD sobre email_subscriptions), email de respaldo
 * (app_settings) y boton de prueba.
 *
 * E2E con app.fetch: sesion real (JWT + CSRF), estado en DB verificado.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front of it has its own
// tests (src/cowork/legacy-gate.test.ts). COWORK_STRICT=0 lets the request reach the handler directly.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });

beforeAll(() => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
});

const { app } = await import('./index');
const { db, getAppSetting, setAppSetting, getAllEmailSubscriptions, getEmailSubscriptionById } = await import('./db');
const { config, reloadConfigFromDb } = await import('./config');
const { createUser, createSession, generateTOTPSecret } = await import('./auth');
const { createRole } = await import('./rbac');

const USER_TENANT = 'cw202-nav-d';

let sessionToken: string;
let csrfToken: string;

function authRequest(method: string, path: string, body?: string, token?: string) {
  const csrf = token ?? csrfToken;
  return app.fetch(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${sessionToken}; csrf_token=${csrf}`,
        ...(csrf ? { 'x-csrf-token': csrf } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      ...(body !== undefined ? { body } : {}),
    }),
  );
}

function cleanup(): void {
  db.exec('DELETE FROM email_subscriptions');
  setAppSetting('notification_email_to', '');
  reloadConfigFromDb();
}

beforeEach(async () => {
  cleanup();
  db.exec("DELETE FROM users WHERE username IN ('cw202-nav-admin', 'cw202-nav-limit')");
  db.exec("DELETE FROM roles WHERE name = 'cw202-nav-sin-permisos'");
  const admin = await createUser('cw202-nav-admin', 'TestPass123!', 'admin', undefined, undefined, USER_TENANT);
  const secret = generateTOTPSecret('cw202-nav-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, admin.id);
  const session = await createSession(admin);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterEach(() => {
  cleanup();
  db.exec("DELETE FROM users WHERE username IN ('cw202-nav-admin', 'cw202-nav-limit')");
  db.exec("DELETE FROM roles WHERE name = 'cw202-nav-sin-permisos'");
});

describe('CW-202 nav: pantalla de configuracion del notifier', () => {
  it('GET /admin/settings/notifications renderiza canales, destinatarios, respaldo y prueba', async () => {
    const res = await authRequest('GET', '/admin/settings/notifications');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Canal: Email');
    expect(html).toContain('Canal: Slack');
    expect(html).toContain('Destinatarios por evento');
    expect(html).toContain('Email de respaldo');
    expect(html).toContain('/admin/settings/notifications/test');
    // Los forms POST se inyectan con _csrf via el script global del layout.
    expect(html).toContain('/admin/settings/notifications/recipients');
  });

  it('agregar destinatario persiste en email_subscriptions con sus eventos', async () => {
    const body = new URLSearchParams();
    body.append('email', 'avisos@example.com');
    body.append('name', 'Avisos');
    body.append('events', 'generation_failed');
    body.append('events', 'scheduled_publish_failed');
    const res = await authRequest('POST', '/admin/settings/notifications/recipients', body.toString());
    expect(res.status).toBe(302);
    const sub = getAllEmailSubscriptions().find(s => s.email === 'avisos@example.com');
    expect(sub).toBeDefined();
    expect(sub!.name).toBe('Avisos');
    const events = JSON.parse(sub!.events) as string[];
    expect(events).toContain('generation_failed');
    expect(events).toContain('scheduled_publish_failed');
  });

  it('editar destinatario actualiza email, eventos y estado en DB', async () => {
    const body = new URLSearchParams();
    body.append('email', 'original@example.com');
    body.append('events', 'daily_digest');
    await authRequest('POST', '/admin/settings/notifications/recipients', body.toString());
    const sub = getAllEmailSubscriptions().find(s => s.email === 'original@example.com')!;

    const upd = new URLSearchParams();
    upd.append('email', 'nuevo@example.com');
    upd.append('name', 'Renombrado');
    upd.append('events', 'weekly_report');
    upd.append('enabled', 'on');
    const res = await authRequest('POST', `/admin/settings/notifications/recipients/${sub.id}`, upd.toString());
    expect(res.status).toBe(302);
    const row = getEmailSubscriptionById(sub.id)!;
    expect(row.email).toBe('nuevo@example.com');
    expect(row.name).toBe('Renombrado');
    expect(JSON.parse(row.events)).toContain('weekly_report');
    expect(row.enabled).toBe(1);
  });

  it('toggle y delete modifican el estado y eliminan el destinatario', async () => {
    const body = new URLSearchParams();
    body.append('email', 'toggle@example.com');
    await authRequest('POST', '/admin/settings/notifications/recipients', body.toString());
    const sub = getAllEmailSubscriptions().find(s => s.email === 'toggle@example.com')!;
    expect(sub.enabled).toBe(1);

    const res1 = await authRequest('POST', `/admin/settings/notifications/recipients/${sub.id}/toggle`, '');
    expect(res1.status).toBe(302);
    expect(getEmailSubscriptionById(sub.id)!.enabled).toBe(0);

    const res2 = await authRequest('POST', `/admin/settings/notifications/recipients/${sub.id}/delete`, '');
    expect(res2.status).toBe(302);
    // bun:sqlite devuelve null (no undefined) para fila ausente.
    expect(getEmailSubscriptionById(sub.id) ?? null).toBeNull();
  });

  it('el email de respaldo se guarda en app_settings y aplica en caliente', async () => {
    const body = new URLSearchParams();
    body.append('notification_email_to', 'respaldo@example.com');
    const res = await authRequest('POST', '/admin/settings/notifications/fallback', body.toString());
    expect(res.status).toBe(302);
    expect(getAppSetting('notification_email_to')).toBe('respaldo@example.com');
    expect(config.notifications.emailTo).toBe('respaldo@example.com');
  });

  it('el boton de prueba sin destinatarios da 400 con aviso (fail-closed, sin SMTP)', async () => {
    const res = await authRequest('POST', '/admin/settings/notifications/test', '');
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('No hay destinatario de prueba');
  });

  it('POST sin token CSRF es rechazado (403)', async () => {
    const res = await authRequest('POST', '/admin/settings/notifications/recipients', 'email=x%40example.com', '');
    expect(res.status).toBe(403);
  });

  it('sin settings.view da 403; con settings.view pero sin settings.edit el POST da 403', async () => {
    const role = createRole('cw202-nav-sin-permisos', 'rol de test sin permisos');
    const limited = await createUser('cw202-nav-limit', 'TestPass123!', 'editor', [role.id], undefined, USER_TENANT);
    const secret = generateTOTPSecret('cw202-nav-limit');
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, limited.id);
    const session = await createSession(limited);

    const resGet = await app.fetch(
      new Request('http://localhost/admin/settings/notifications', {
        headers: { Cookie: `session=${session.session}; csrf_token=${session.csrf}` },
      }),
    );
    expect(resGet.status).toBe(403);

    const resPost = await app.fetch(
      new Request('http://localhost/admin/settings/notifications/recipients', {
        method: 'POST',
        headers: {
          Cookie: `session=${session.session}; csrf_token=${session.csrf}`,
          'x-csrf-token': session.csrf,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'email=x%40example.com',
      }),
    );
    expect(resPost.status).toBe(403);
  });
});
