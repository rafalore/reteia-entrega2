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
import { SignJWT, decodeJwt } from 'jose';
import speakeasy from 'speakeasy';
import { db } from './db';
import { createUser, createSession, generateTOTPSecret, verifySession, verifyAndConsumeTOTP } from './auth';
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

// --- Red-team 1013 regressions: session tenant fail-open, TOTP replay, JWT alg pin ---
const key = () => new TextEncoder().encode(config.sessionSecret);
let user1013: Awaited<ReturnType<typeof createUser>>;
let totpSecret = '';


beforeAll(async () => {
  if (!app) app = (await import('./index')).app;
  db.prepare("DELETE FROM users WHERE username LIKE 'sec1013-%'").run();
  user1013 = await createUser(`sec1013-${Date.now()}`, 'TestPass123!', 'editor');
  totpSecret = generateTOTPSecret(user1013.username).base32;
  db.prepare("UPDATE users SET tenant_id = 'default', totp_secret = ? WHERE id = ?").run(totpSecret, user1013.id);
});

afterAll(() => {
  db.prepare("DELETE FROM users WHERE username LIKE 'sec1013-%'").run();
});

describe('session tenant scope fails closed (1013 MED)', () => {
  it('token without tenant claim for a tenant user comes back scoped, never owner', async () => {
    const t = await new SignJWT({ sub: String(user1013.id), username: user1013.username, role: 'editor', csrf: 'x' })
      .setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(key());
    const s = await verifySession(t);
    expect(s?.tenantId).toBe('default');
  });

  it('forged tenant_id:null claim cannot override the users row', async () => {
    const t = await new SignJWT({ sub: String(user1013.id), username: user1013.username, role: 'editor', csrf: 'x', tenant_id: null })
      .setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(key());
    expect((await verifySession(t))?.tenantId).toBe('default');
  });

  it('CSRF rotation keeps tenant_id/partner_id in the re-signed session', async () => {
    const legacy = await new SignJWT({ sub: String(user1013.id), username: user1013.username, role: 'editor', tenant_id: 'default', partner_id: 'p-1' })
      .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('1h').sign(key());
    const res = await app.fetch(new Request('http://localhost/admin', { headers: { Cookie: `session=${legacy}` } }));
    const rotated = cookieFrom(res.headers.getSetCookie?.() ?? [], 'session');
    expect(rotated).toBeTruthy();
    const claims = decodeJwt(rotated!);
    expect(claims.tenant_id).toBe('default');
    expect(claims.partner_id).toBe('p-1');
    expect(String(claims.csrf || '')).toMatch(/^[a-f0-9]{64}$/);
    // Rotation must not extend the session lifetime.
    expect(claims.exp).toBe(decodeJwt(legacy).exp);
    expect((await verifySession(rotated!))?.tenantId).toBe('default');
  });

  it('rejects a session signed with a non-HS256 algorithm', async () => {
    const t = await new SignJWT({ sub: String(user1013.id), username: user1013.username, role: 'editor', csrf: 'x' })
      .setProtectedHeader({ alg: 'HS512' }).setExpirationTime('1h').sign(new TextEncoder().encode(config.sessionSecret.padEnd(64, 'x')));
    expect(await verifySession(t)).toBeNull();
  });
});

describe('TOTP single-use (1013 MED)', () => {
  it('accepts a code once and rejects its replay and older steps', () => {
    db.prepare('UPDATE users SET totp_last_step = NULL WHERE id = ?').run(user1013.id);
    const atMs = 1_900_000_000_000;
    const t = Math.floor(atMs / 1000);
    const code = speakeasy.totp({ secret: totpSecret, encoding: 'base32', time: t });
    const prev = speakeasy.totp({ secret: totpSecret, encoding: 'base32', time: t - 30 });
    expect(verifyAndConsumeTOTP(user1013.id, code, totpSecret, atMs)).toBe(true);
    expect(verifyAndConsumeTOTP(user1013.id, code, totpSecret, atMs)).toBe(false);
    expect(verifyAndConsumeTOTP(user1013.id, code, totpSecret, atMs + 5000)).toBe(false);
    expect(verifyAndConsumeTOTP(user1013.id, prev, totpSecret, atMs)).toBe(false);
    const next = speakeasy.totp({ secret: totpSecret, encoding: 'base32', time: t + 30 });
    expect(verifyAndConsumeTOTP(user1013.id, next, totpSecret, atMs + 30_000)).toBe(true);
  });

  it('window is ±1 step: a code 2 steps old is rejected', () => {
    db.prepare('UPDATE users SET totp_last_step = NULL WHERE id = ?').run(user1013.id);
    const atMs = 1_900_000_600_000;
    const old = speakeasy.totp({ secret: totpSecret, encoding: 'base32', time: Math.floor(atMs / 1000) - 60 });
    expect(verifyAndConsumeTOTP(user1013.id, old, totpSecret, atMs)).toBe(false);
  });
});


describe('kimi review: session of a deleted user', () => {
  it('verifySession rejects a valid token whose users row is gone', async () => {
    const u = await createUser('deleted-user-session', 'TestPass1234!!!', 'editor', undefined, true, 'default');
    const t = (await createSession(u)).session;
    expect(await verifySession(t)).not.toBeNull();
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
    expect(await verifySession(t)).toBeNull();
  });
});
