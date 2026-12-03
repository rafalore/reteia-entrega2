/**
 * csrf-legacy-session.test.ts - CSRF upgrade path for pre-CSRF sessions
 *
 * Sessions issued before the CSRF claim existed have no `csrf` in their JWT
 * and no `csrf_token` cookie. Without an upgrade path every mutating request
 * from those sessions dies with 403 and the rotation branch can never fire
 * (it required both cookie and submitted token, a chicken-and-egg deadlock).
 *
 * These tests lock the self-healing contract:
 *  - Safe methods (GET) transparently rotate the session and plant the cookie.
 *  - A mutating request without tokens is rejected (403) BUT plants the
 *    rotated cookie, so the retry with the injected `_csrf` field passes.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { SignJWT } from 'jose';
import { db } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';
import { config } from './config';

let app: any;
let testUser: Awaited<ReturnType<typeof createUser>>;

const cleanupTestData = () => {
  db.prepare("DELETE FROM login_attempts WHERE ip_address = 'unknown'").run();
  db.prepare("DELETE FROM users WHERE username LIKE 'csrf-legacy-%'").run();
};

/** Sign a session JWT exactly like createSession but WITHOUT the csrf claim. */
async function signLegacySession(userId: number, username: string, role: string): Promise<string> {
  return new SignJWT({ sub: String(userId), username, role })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(new TextEncoder().encode(config.sessionSecret));
}

/** Extract a cookie value from a Set-Cookie header array. */
function cookieFrom(setCookie: string[] | string | undefined, name: string): string | null {
  if (!setCookie) return null;
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  for (const raw of list) {
    const m = raw.match(new RegExp(`(?:^|; )${name}=([^;]+)`));
    if (m) return m[1];
  }
  return null;
}

beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

beforeAll(async () => {
  cleanupTestData();
  testUser = await createUser(`csrf-legacy-${Date.now()}`, 'TestPass123!', 'admin');
  const secret = generateTOTPSecret(testUser.username);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, testUser.id);
});

afterAll(() => {
  cleanupTestData();
});

describe('CSRF legacy session upgrade', () => {
  it('GET rotates a legacy session and plants the csrf_token cookie', async () => {
    const legacy = await signLegacySession(testUser.id, testUser.username, testUser.role);
    const res = await app.fetch(new Request('http://localhost/admin', {
      headers: { Cookie: `session=${legacy}` },
    }));
    expect(res.status).toBe(200);
    const csrfCookie = cookieFrom(res.headers.getSetCookie?.() ?? res.headers.get('set-cookie'), 'csrf_token');
    expect(csrfCookie).toBeTruthy();
    const rotatedSession = cookieFrom(res.headers.getSetCookie?.() ?? res.headers.get('set-cookie'), 'session');
    expect(rotatedSession).toBeTruthy();

    // Retry a POST with the rotated session + planted cookie + injected field.
    const post = await app.fetch(new Request('http://localhost/admin/wizard/general', {
      method: 'POST',
      headers: {
        Cookie: `session=${rotatedSession}; csrf_token=${csrfCookie}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: `_action=next&_step=0&_csrf=${csrfCookie}`,
    }));
    // The wizard POST may fail validation downstream; it must NOT be a CSRF 403.
    expect(post.status).not.toBe(403);
  });

  it('POST without tokens is rejected but plants the rotated cookie for the retry', async () => {
    const legacy = await signLegacySession(testUser.id, testUser.username, testUser.role);
    const first = await app.fetch(new Request('http://localhost/admin/wizard/general', {
      method: 'POST',
      headers: { Cookie: `session=${legacy}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: '_action=next&_step=0',
    }));
    expect(first.status).toBe(403);
    const setCookies = first.headers.getSetCookie?.() ?? [];
    const csrfCookie = cookieFrom(setCookies, 'csrf_token');
    const rotatedSession = cookieFrom(setCookies, 'session');
    expect(csrfCookie).toBeTruthy();
    expect(rotatedSession).toBeTruthy();

    // Retry exactly like the layout script would: same cookie value in _csrf.
    const retry = await app.fetch(new Request('http://localhost/admin/wizard/general', {
      method: 'POST',
      headers: {
        Cookie: `session=${rotatedSession}; csrf_token=${csrfCookie}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: `_action=next&_step=0&_csrf=${csrfCookie}`,
    }));
    expect(retry.status).not.toBe(403);
  });
});
