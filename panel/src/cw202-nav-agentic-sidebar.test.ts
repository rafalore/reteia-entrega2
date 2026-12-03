/**
 * cw202-nav-agentic-sidebar.test.ts - CW-202 (nav): /admin/agentic (goals
 * autonomos) no tenia item propio en el sidebar; el grupo "Agentes" solo
 * linkeaba a approvals/monitor/audit.
 *
 * E2E con app.fetch: sesion real (JWT + CSRF) y HTML renderizado por layout().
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

const USER_TENANT = 'cw202-nav-a';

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

describe('CW-202 nav: item de sidebar para /admin/agentic', () => {
  it('el grupo Agentes linkea a /admin/agentic con label "Goals autónomos"', async () => {
    const res = await authGet('/admin/agentic');
    expect(res.status).toBe(200);
    const html = await res.text();
    // El anchor completo del item nuevo (fail sin el fix: no existia).
    expect(html).toContain('<a href="/admin/agentic" class="nav-item');
    expect(html).toContain('data-label="Goals autónomos"');
  });

  it('el item queda activo cuando la pagina de goals esta abierta', async () => {
    const res = await authGet('/admin/agentic');
    const html = await res.text();
    expect(html).toContain('<a href="/admin/agentic" class="nav-item active" data-label="Goals autónomos"');
  });

  it('el item tambien aparece en cualquier otra pagina del panel', async () => {
    const res = await authGet('/admin');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="/admin/agentic"');
  });
});
