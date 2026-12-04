/**
 * cw202-nav-slack-signing-secret.test.ts - CW-202 (nav): el campo
 * signing_secret_encrypted de slack_connections no tenia UI. El fix agrega el
 * campo "Signing Secret" al formulario del conector Slack
 * (/admin/integrations/slack) y lo persiste cifrado via create/updateSlackConnection.
 *
 * E2E con app.fetch: sesion real (JWT + CSRF), estado en DB verificado
 * (cifrado en reposo + roundtrip por el reader).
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
const { db, getSlackConnectionById } = await import('./db');
const { createUser, createSession, generateTOTPSecret } = await import('./auth');

const USER_TENANT = 'cw202-nav-e';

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

beforeEach(async () => {
  db.exec('DELETE FROM slack_connections');
  db.exec("DELETE FROM users WHERE username = 'cw202-nav-admin'");
  const admin = await createUser('cw202-nav-admin', 'TestPass123!', 'admin', undefined, undefined, USER_TENANT);
  const secret = generateTOTPSecret('cw202-nav-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, admin.id);
  const session = await createSession(admin);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterEach(() => {
  db.exec('DELETE FROM slack_connections');
  db.exec("DELETE FROM users WHERE username = 'cw202-nav-admin'");
});

describe('CW-202 nav: signing_secret en el conector Slack', () => {
  it('el formulario de alta expone el campo signing_secret', async () => {
    const res = await authRequest('GET', '/admin/integrations/slack/new');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('name="signing_secret"');
    expect(html).toContain('Signing Secret');
  });

  it('crear conexion persiste el signing_secret cifrado en reposo', async () => {
    const body = new URLSearchParams();
    body.append('name', 'Slack principal');
    body.append('client_id', '123.456');
    body.append('client_secret', 'shhh-client-secret');
    body.append('signing_secret', 'shhh-signing-secret');
    const res = await authRequest('POST', '/admin/integrations/slack', body.toString());
    expect(res.status).toBe(302);

    const conn = getSlackConnectionById(
      (db.prepare('SELECT id FROM slack_connections WHERE name = ?').get('Slack principal') as { id: number }).id,
    )!;
    // El reader devuelve el valor descifrado (roundtrip).
    expect(conn.signing_secret_encrypted).toBe('shhh-signing-secret');
    // En reposo va cifrado (prefijo enc:), nunca en claro.
    const raw = db.prepare('SELECT signing_secret_encrypted FROM slack_connections WHERE id = ?').get(conn.id) as { signing_secret_encrypted: string };
    expect(raw.signing_secret_encrypted.startsWith('enc:')).toBe(true);
    expect(raw.signing_secret_encrypted).not.toContain('shhh-signing-secret');
  });

  it('editar con signing_secret vacio conserva el valor previo', async () => {
    const body = new URLSearchParams();
    body.append('name', 'Slack edit');
    body.append('client_id', '123.456');
    body.append('client_secret', 'shhh-client-secret');
    body.append('signing_secret', 'signing-original');
    await authRequest('POST', '/admin/integrations/slack', body.toString());
    const id = (db.prepare('SELECT id FROM slack_connections WHERE name = ?').get('Slack edit') as { id: number }).id;

    const upd = new URLSearchParams();
    upd.append('name', 'Slack edit');
    upd.append('client_id', '123.456');
    upd.append('signing_secret', '');
    const res = await authRequest('POST', `/admin/integrations/slack/${id}`, upd.toString());
    expect(res.status).toBe(302);
    expect(getSlackConnectionById(id)!.signing_secret_encrypted).toBe('signing-original');
  });

  it('editar con signing_secret nuevo lo reemplaza (roundtrip por el reader)', async () => {
    const body = new URLSearchParams();
    body.append('name', 'Slack rot');
    body.append('client_id', '123.456');
    body.append('client_secret', 'shhh-client-secret');
    body.append('signing_secret', 'signing-viejo');
    await authRequest('POST', '/admin/integrations/slack', body.toString());
    const id = (db.prepare('SELECT id FROM slack_connections WHERE name = ?').get('Slack rot') as { id: number }).id;

    const upd = new URLSearchParams();
    upd.append('name', 'Slack rot');
    upd.append('client_id', '123.456');
    upd.append('signing_secret', 'signing-nuevo');
    await authRequest('POST', `/admin/integrations/slack/${id}`, upd.toString());
    expect(getSlackConnectionById(id)!.signing_secret_encrypted).toBe('signing-nuevo');
    const raw = db.prepare('SELECT signing_secret_encrypted FROM slack_connections WHERE id = ?').get(id) as { signing_secret_encrypted: string };
    expect(raw.signing_secret_encrypted.startsWith('enc:')).toBe(true);
  });
});
