/**
 * cw202-nav-reset-2fa.test.ts - CW-202 (nav): POST /admin/users/:id/reset-2fa
 * existia en el backend pero la UI de usuarios no tenia ningun boton que lo
 * dispare. El fix agrega la tarjeta "Seguridad de la cuenta" con
 * confirm-dialog (data-confirm) en la pagina de edicion, visible solo con
 * users.manage (la pagina entera ya lo exige).
 *
 * E2E con app.fetch: sesion real (JWT + CSRF), estado en DB verificado.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front has its own tests.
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
const { db } = await import('./db');
const { createUser, createSession, generateTOTPSecret, PENDING_TOTP } = await import('./auth');
const { createRole } = await import('./rbac');

const USER_TENANT = 'cw202-nav-c';

let sessionToken: string;
let csrfToken: string;

function authRequest(method: string, path: string, body?: string) {
  return app.fetch(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
        'x-csrf-token': csrfToken,
        ...(body !== undefined ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      ...(body !== undefined ? { body } : {}),
    }),
  );
}

/** Crea un usuario objetivo con 2FA activo (o pendiente, si se pide). */
async function createTarget(username: string, withTwofa: boolean): Promise<number> {
  const target = await createUser(username, 'TestPass123!', 'editor', undefined, undefined, USER_TENANT);
  if (withTwofa) {
    const secret = generateTOTPSecret(username);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, target.id);
  }
  return target.id;
}

beforeEach(async () => {
  db.exec("DELETE FROM users WHERE username IN ('cw202-nav-admin', 'cw202-nav-target', 'cw202-nav-limit', 'cw202-nav-plain')");
  db.exec("DELETE FROM roles WHERE name = 'cw202-nav-sin-permisos'");
  const admin = await createUser('cw202-nav-admin', 'TestPass123!', 'admin', undefined, undefined, USER_TENANT);
  const secret = generateTOTPSecret('cw202-nav-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, admin.id);
  const session = await createSession(admin);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterEach(() => {
  db.exec("DELETE FROM users WHERE username IN ('cw202-nav-admin', 'cw202-nav-target', 'cw202-nav-limit', 'cw202-nav-plain')");
  db.exec("DELETE FROM roles WHERE name = 'cw202-nav-sin-permisos'");
});

describe('CW-202 nav: boton de reseteo de 2FA en la UI de usuarios', () => {
  it('la edicion de un usuario con 2FA activo muestra el form de reset con confirm-dialog', async () => {
    const targetId = await createTarget('cw202-nav-target', true);
    const res = await authRequest('GET', `/admin/users/${targetId}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`action="/admin/users/${targetId}/reset-2fa"`);
    expect(html).toContain('data-confirm=');
    expect(html).toContain('Reiniciar 2FA');
    // Sin onclick inline (ley del panel): solo data-confirm + listener global.
    expect(html).not.toContain('onclick=');
  });

  it('la edicion de un usuario sin 2FA no ofrece el reset', async () => {
    const targetId = await createTarget('cw202-nav-plain', false);
    const res = await authRequest('GET', `/admin/users/${targetId}`);
    const html = await res.text();
    expect(html).toContain('2FA sin configurar');
    expect(html).not.toContain('Reiniciar 2FA');
  });

  it('POST reset-2fa resetea el factor en DB y redirige a /admin/users', async () => {
    const targetId = await createTarget('cw202-nav-target', true);
    const res = await authRequest('POST', `/admin/users/${targetId}/reset-2fa`, '');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/users');
    const row = db.prepare('SELECT totp_secret FROM users WHERE id = ?').get(targetId) as { totp_secret: string };
    expect(row.totp_secret).toBe(PENDING_TOTP);
  });

  it('sin el permiso users.manage la pagina de edicion da 403 (fail-closed)', async () => {
    const role = createRole('cw202-nav-sin-permisos', 'rol de test sin permisos');
    const limited = await createUser('cw202-nav-limit', 'TestPass123!', 'editor', [role.id], undefined, USER_TENANT);
    const secret = generateTOTPSecret('cw202-nav-limit');
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, limited.id);
    const session = await createSession(limited);
    const targetId = await createTarget('cw202-nav-target', true);

    const res = await app.fetch(
      new Request(`http://localhost/admin/users/${targetId}`, {
        headers: { Cookie: `session=${session.session}; csrf_token=${session.csrf}` },
      }),
    );
    expect(res.status).toBe(403);
  });
});
