/**
 * cw202-deploy-endpoint-cleanup.test.ts - CW-202 regression for the removal
 * of POST /admin/deploy/publish-build-deploy.
 *
 * The endpoint had no reference in any view: the deploy flow was redesigned
 * as a wizard whose page consumes the JSON routes /admin/deploy/api/* (see
 * views.ts deployPage). The orphan HTML endpoint was removed; these tests
 * pin the 404 and prove the wizard page and its JSON endpoints remain.
 *
 * Project: Reteia (comway-panel)
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db } from './db';
import { createUser, createSession, generateTOTPSecret, getUserById } from './auth';
import { assignRoleToUser, getRoleByName } from './rbac';

// Hono app instance loaded once for all tests.
let app: any;

// Authenticated admin user created before each test.
let adminUser: Awaited<ReturnType<typeof createUser>>;

// Session cookie issued to adminUser.
let sessionToken: string;

// CSRF token associated with sessionToken.
let csrfToken: string;

/**
 * authRequest - Perform an authenticated request against the test app.
 *
 * @param method - HTTP method.
 * @param path - URL path.
 * @param body - Optional request body.
 * @returns The Hono response promise.
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
    },
    body,
  }));
}

// Load the application once after setting required secrets.
beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

// Create a clean admin user with superadmin role and a valid session/CSRF pair.
beforeEach(async () => {
  adminUser = await createUser(`cw202-deploy-${Date.now()}`, 'TestPass123!', 'admin');
  const secret = generateTOTPSecret(adminUser.username);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const reloaded = getUserById(adminUser.id);
  if (reloaded) adminUser = reloaded;
  const superadminRole = getRoleByName('superadmin');
  if (superadminRole) {
    assignRoleToUser(adminUser.id, superadminRole.id);
  }
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterAll(() => {
  db.prepare("DELETE FROM users WHERE username LIKE 'cw202-deploy-%'").run();
});

describe('CW-202: publish-build-deploy endpoint cleanup', () => {
  // The orphan endpoint is gone (it answered 200 with the deploy page before).
  it('POST /admin/deploy/publish-build-deploy responds 404', async () => {
    const res = await authRequest('POST', '/admin/deploy/publish-build-deploy', '');
    expect(res.status).toBe(404);
  });

  // The current wizard keeps working: its page only consumes the JSON routes.
  it('deploy wizard page still serves the JSON endpoints it consumes', async () => {
    const res = await authRequest('GET', '/admin/deploy');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('/admin/deploy/api/build');
    expect(html).toContain('/admin/deploy/api/deploy');
    expect(html).toContain('/admin/deploy/api/publish');
    expect(html).not.toContain('publish-build-deploy');
  });
});
