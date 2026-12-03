/**
 * cw202-nav-llm-adapters-hub.test.ts - CW-202 (nav): /admin/settings/llm-adapters
 * (Adapters LoRA) era una pantalla huerfana: la ruta existia pero ninguna
 * entrada del panel la linkeaba. El fix agrega la tarjeta en configHubSections
 * (grupo "Inteligencia artificial" del hub de configuracion).
 *
 * E2E con app.fetch: sesion real (JWT + CSRF) y HTML del hub renderizado.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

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
const { createUser, createSession, generateTOTPSecret } = await import('./auth');

const USER_TENANT = 'cw202-nav-b';

let sessionToken: string;
let csrfToken: string;

function authGet(path: string) {
  return app.fetch(
    new Request(`http://localhost${path}`, {
      headers: { Cookie: `session=${sessionToken}; csrf_token=${csrfToken}` },
    }),
  );
}

beforeEach(async () => {
  db.exec("DELETE FROM users WHERE username = 'cw202-nav-admin'");
  const admin = await createUser('cw202-nav-admin', 'TestPass123!', 'admin', undefined, undefined, USER_TENANT);
  const secret = generateTOTPSecret('cw202-nav-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, admin.id);
  const session = await createSession(admin);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterEach(() => {
  db.exec("DELETE FROM users WHERE username = 'cw202-nav-admin'");
});

describe('CW-202 nav: entrada del hub a /admin/settings/llm-adapters', () => {
  it('el hub de configuracion tiene tarjeta a Adapters LoRA', async () => {
    const res = await authGet('/admin/settings-panel');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="/admin/settings/llm-adapters"');
    expect(html).toContain('Adapters LoRA');
  });

  it('la tarjeta vive en el grupo "Inteligencia artificial"', async () => {
    const res = await authGet('/admin/settings-panel');
    const html = await res.text();
    const iaIdx = html.indexOf('Inteligencia artificial');
    const cardIdx = html.indexOf('href="/admin/settings/llm-adapters"');
    expect(iaIdx).toBeGreaterThan(-1);
    expect(cardIdx).toBeGreaterThan(iaIdx);
  });
});
