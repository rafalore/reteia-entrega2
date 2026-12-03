/**
 * redteam2-classic-ratelimit.test.ts - RED TEAM audit, INVERTED after remediation.
 *
 * Client-IP spoofing no longer defeats the per-IP controls:
 *  - parseClientIp() only honors cf-connecting-ip / true-client-ip /
 *    x-real-ip when the DIRECT peer is a trusted proxy (loopback or listed in
 *    TRUSTED_PROXIES). A remote client sending those headers is identified by
 *    its real peer address, so rotating spoofed headers cannot rotate the
 *    effective IP.
 *  - Login brute-force protection is per-IP (5 fails / 15 min) AND
 *    per-account (isAccountBruteForced: 5 fails on the same username / 15
 *    min), so rotating the effective IP still leaves the account lockout.
 *
 * Expected result: control IP blocked on the 6th try; rotating
 * cf-connecting-ip and x-real-ip from a remote peer STILL get blocked ->
 * BLOCKED.
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db } from './db';
import { resetRateLimits } from './security';

const RUN = Date.now();
const USERNAME_CONTROL = `rt2-nonexistent-${RUN}`;
const USERNAME_CF = `rt2-nonexistent-cf-${RUN}`;
const USERNAME_XREAL = `rt2-nonexistent-xr-${RUN}`;

let app: any;

async function tryLogin(username: string, headers: Record<string, string>): Promise<string> {
  const fd = new URLSearchParams({ username, password: 'wrong-password-123' });
  const res = await app.fetch(new Request('http://localhost/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: fd.toString(),
  }));
  return res.text();
}

describe('RED TEAM: per-IP rate limits bypassed by IP header spoofing (remediated)', () => {
  beforeAll(async () => {
    process.env.PORT = '0';
    resetRateLimits();
    app = (await import('./index')).app;
  });

  beforeEach(() => {
    resetRateLimits();
    // The per-IP brute-force counter is DB-backed (login_attempts), not the
    // in-memory store, and every test request shares the 'unknown' peer IP —
    // clear it so each scenario starts from a clean slate.
    db.prepare("DELETE FROM login_attempts WHERE ip_address = 'unknown'").run();
  });

  afterAll(() => {
    db.prepare('DELETE FROM login_attempts WHERE username LIKE ?').run(`rt2-nonexistent%-${RUN}`);
    db.prepare("DELETE FROM login_attempts WHERE ip_address = 'unknown'").run();
  });

  it('control: same (spoofed) IP is brute-force blocked after 5 failures', async () => {
    const bodies: string[] = [];
    for (let i = 0; i < 6; i++) {
      bodies.push(await tryLogin(USERNAME_CONTROL, { 'cf-connecting-ip': '198.51.100.1' }));
    }
    for (let i = 0; i < 5; i++) {
      expect(bodies[i]).toContain('Usuario o contraseña incorrectos');
    }
    expect(bodies[5]).toContain('Demasiados intentos');
    // The block notice states the exact unblock instant (rendered in the
    // viewer's local time by the login page).
    expect(bodies[5]).toContain('Se habilita a las');
    expect(bodies[5]).toMatch(/data-cw-unblock-at="\d+"/);
  });

  it('BLOCKED: rotating cf-connecting-ip still triggers the brute-force block', async () => {
    const bodies: string[] = [];
    for (let i = 0; i < 8; i++) {
      bodies.push(await tryLogin(USERNAME_CF, { 'cf-connecting-ip': `198.51.100.${10 + i}` }));
    }
    // Spoofed headers are ignored (peer is not a trusted proxy): every
    // attempt counts against the same effective IP AND the same account.
    for (let i = 0; i < 5; i++) {
      expect(bodies[i]).toContain('Usuario o contraseña incorrectos');
      expect(bodies[i]).not.toContain('Demasiados intentos');
    }
    for (let i = 5; i < 8; i++) {
      expect(bodies[i]).toContain('Demasiados intentos');
    }
  });

  it('BLOCKED: rotating x-real-ip (no trusted proxies configured) also blocked', async () => {
    const bodies: string[] = [];
    for (let i = 0; i < 8; i++) {
      bodies.push(await tryLogin(USERNAME_XREAL, { 'x-real-ip': `203.0.113.${10 + i}` }));
    }
    for (let i = 0; i < 5; i++) {
      expect(bodies[i]).toContain('Usuario o contraseña incorrectos');
      expect(bodies[i]).not.toContain('Demasiados intentos');
    }
    for (let i = 5; i < 8; i++) {
      expect(bodies[i]).toContain('Demasiados intentos');
    }
  });
});
