/**
 * security-smoke.test.ts - Integration smoke tests for admin security controls
 *
 * Exercises CSRF enforcement, honeypot bot detection, security headers,
 * login rate limiting, payload size limits and admin IP allowlisting
 * through the real Hono application. Creates a fresh admin user and
 * session before each test.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import speakeasy from 'speakeasy';
import { db } from './db';
import { createUser, createSession, generateTOTPSecret, getUserById } from './auth';
import { assignRoleToUser, getRoleByName } from './rbac';
import {
  resetRateLimits,
  HONEYPOT_FIELD_NAME,
} from './security';

// Hono app instance loaded once for all tests.
let app: any;

// Authenticated admin user created before each test.
let adminUser: Awaited<ReturnType<typeof createUser>>;

// Base32 TOTP secret bound to adminUser.
let adminTotpSecret: string;

// Session cookie issued to adminUser.
let sessionToken: string;

// CSRF token associated with sessionToken.
let csrfToken: string;

/**
 * cleanupTestData - Remove rows created by security smoke tests.
 *
 * Targets login attempts, security events and test users tied to the
 * local and documentation IP ranges used in this file.
 */
const cleanupTestData = () => {
  // app.fetch requests have no transport peer, so every request resolves to
  // the 'unknown' bucket — clean it too or brute-force rows leak across tests.
  db.prepare("DELETE FROM login_attempts WHERE ip_address LIKE '127.0.0.%' OR ip_address = '192.0.2.1' OR ip_address = '10.0.0.1' OR ip_address = 'unknown'").run();
  db.prepare("DELETE FROM security_events WHERE ip_address LIKE '127.0.0.%' OR ip_address = '192.0.2.1' OR ip_address = '10.0.0.1'").run();
  db.prepare("DELETE FROM users WHERE username LIKE 'smoke-test-%'").run();
};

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
  cleanupTestData();
  resetRateLimits();
  delete process.env.ADMIN_IP_ALLOWLIST;
  adminUser = await createUser(`smoke-test-${Date.now()}`, 'TestPass123!', 'admin');
  const secret = generateTOTPSecret(adminUser.username);
  adminTotpSecret = secret.base32;
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(adminTotpSecret, adminUser.id);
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
  cleanupTestData();
  resetRateLimits();
  delete process.env.ADMIN_IP_ALLOWLIST;
});

/**
 * authRequest - Perform an authenticated request against the test app.
 *
 * @param method - HTTP method.
 * @param path - URL path.
 * @param body - Optional request body.
 * @param extraHeaders - Additional headers to merge.
 * @param env - Optional Hono env override (e.g. to simulate a loopback peer).
 * @returns The Hono response promise.
 */
function authRequest(method: string, path: string, body?: BodyInit | null, extraHeaders: Record<string, string> = {}, env?: any) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
      ...extraHeaders,
    },
    body,
  }), env);
}

/**
 * currentTotp - Compute the current TOTP code for a base32 secret.
 *
 * @param secret - Base32-encoded TOTP secret.
 * @returns Six-digit TOTP token.
 */
function currentTotp(secret: string): string {
  return speakeasy.totp({ secret, encoding: 'base32' });
}

/**
 * loginRequest - Submit the admin login form with configurable fields and IP.
 *
 * @param username - Username to submit.
 * @param password - Password to submit.
 * @param token - TOTP token to submit.
 * @param extraBody - Extra form fields, e.g. honeypot values.
 * @param ip - Client IP header value.
 * @returns The Hono response promise.
 */
function loginRequest(username: string, password: string, token: string, extraBody: Record<string, string> = {}, ip = '192.0.2.1') {
  const form = new URLSearchParams();
  form.append('username', username);
  form.append('password', password);
  form.append('token', token);
  for (const [k, v] of Object.entries(extraBody)) {
    form.append(k, v);
  }
  return app.fetch(new Request('http://localhost/admin/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Real-IP': ip,
    },
    body: form.toString(),
  }));
}

/**
 * Security smoke tests - End-to-end security behavior through the app.
 */
describe('Security smoke tests', () => {
  // Verifies POST requests without a CSRF token are rejected with 403.
  it('rejects mutating admin request without CSRF token', async () => {
    const form = new URLSearchParams();
    form.append('username', `smoke-test-csrf-${Date.now()}`);
    form.append('password', 'TestPass123!');
    form.append('password_confirm', 'TestPass123!');
    form.append('role', 'editor');

    const res = await app.fetch(new Request('http://localhost/admin/users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `session=${sessionToken}`,
      },
      body: form.toString(),
    }));

    expect(res.status).toBe(403);
    const text = await res.text();
    expect(text.toLowerCase()).toContain('csrf');
  });

  // Verifies filling the honeypot field causes a silent login failure.
  it('blocks login when honeypot field is filled', async () => {
    const res = await loginRequest(adminUser.username, 'TestPass123!', currentTotp(adminTotpSecret), {
      [HONEYPOT_FIELD_NAME]: 'bot-value',
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Usuario o contraseña incorrectos');
  });

  // Verifies expected hardening headers are present on admin responses.
  it('includes security headers on admin routes', async () => {
    const res = await authRequest('GET', '/admin');
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('Content-Security-Policy')).toBeString();
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    expect(res.headers.get('Content-Security-Policy')).toContain('nonce-');
  });

  // Verifies repeated failed logins from the same IP trigger a 429 response.
  it('rate-limits login after repeated failed attempts', async () => {
    resetRateLimits();
    for (let i = 0; i < 10; i++) {
      const res = await loginRequest(adminUser.username, 'wrong-password', '000000', {}, '192.0.2.50');
      expect(res.status).toBe(200);
    }

    const blocked = await loginRequest(adminUser.username, 'wrong-password', '000000', {}, '192.0.2.50');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBeString();
    expect(blocked.headers.get('X-RateLimit-Limit')).toBe('10');
  });

  // Verifies the body size limiter rejects payloads above the default 10 MB.
  it('rejects oversized payloads with 413', async () => {
    const bigBody = 'x=' + 'a'.repeat(11 * 1024 * 1024); // > 10 MB default limit
    const res = await app.fetch(new Request('http://localhost/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': String(bigBody.length),
      },
      body: bigBody,
    }));
    expect(res.status).toBe(413);
  });

  // Verifies admin routes block requests from IPs not in the allowlist.
  it('blocks admin access from non-allowlisted IPs when allowlist is configured', async () => {
    process.env.ADMIN_IP_ALLOWLIST = '192.0.2.100';
    const res = await authRequest('GET', '/admin', null, { 'X-Real-IP': '192.0.2.99' });
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(text).toContain('Tu IP no está autorizada');
  });

  // Verifies admin routes allow requests from IPs in the allowlist. The header
  // is honored because the simulated direct peer is the same-host reverse
  // proxy (loopback = trusted); a remote peer sending x-real-ip is ignored.
  it('allows admin access from allowlisted IPs', async () => {
    process.env.ADMIN_IP_ALLOWLIST = '192.0.2.100';
    const loopbackEnv = { incoming: { socket: { remoteAddress: '127.0.0.1' } } };
    const res = await authRequest('GET', '/admin', null, { 'X-Real-IP': '192.0.2.100' }, loopbackEnv);
    expect(res.status).toBe(200);
  });
});
