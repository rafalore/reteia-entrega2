/**
 * cw163-ratelimit.test.ts - CW-163 Fix 3: composite rate-limit keys + burst.
 *
 * The global rate limiter now counts requests per "prefix:ip:tenant" (the
 * tenant component falls back to 'anon' pre-auth) and adds a 5s burst window
 * sized to the route's full quota (floor of 10), hard-capping the
 * instantaneous rate at the same total the minute window allows and blocking
 * fixed-window edge bursts.
 *
 * Expected result:
 *  - burst: 60 rapid requests to /webhooks/* are allowed, the 61st is 429;
 *  - low-limit routes keep their documented 10-request allowance (login);
 *  - composite keys keep per-tenant quotas independent (unit-level).
 */

import { describe, it, expect, beforeAll } from 'bun:test';
import { checkRateLimit, resetRateLimits } from './security';

let app: any;

beforeAll(async () => {
  process.env.PORT = '0';
  app = (await import('./index')).app;
});

describe('CW-163: global rate limiter burst window', () => {
  it('allows 60 rapid /webhooks requests and throttles the 61st within 5s', async () => {
    resetRateLimits();
    const url = 'http://localhost/webhooks/__cw163_rl_probe__';
    let blocked: Response | null = null;
    for (let i = 0; i < 61; i++) {
      const res = await app.fetch(new Request(url));
      if (res.status === 429) { blocked = res; break; }
      expect(res.status).not.toBe(429);
    }
    expect(blocked).not.toBeNull();
    expect(blocked!.headers.get('X-RateLimit-Limit')).toBe('60');
    expect(blocked!.headers.get('Retry-After')).toBeString();
    resetRateLimits();
  });

  it('login keeps its documented 10-request allowance before any 429', async () => {
    resetRateLimits();
    for (let i = 0; i < 10; i++) {
      const res = await app.fetch(new Request('http://localhost/admin/login'));
      expect(res.status).not.toBe(429);
    }
    const blocked = await app.fetch(new Request('http://localhost/admin/login'));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('X-RateLimit-Limit')).toBe('10');
    resetRateLimits();
  });
});

describe('CW-163: composite key isolates per-tenant quotas', () => {
  it('distinct tenant buckets on the same IP do not share counters', () => {
    resetRateLimits();
    for (let i = 0; i < 300; i++) {
      checkRateLimit('api:192.0.2.77:tenant-a', 300, 60 * 1000);
    }
    const exhausted = checkRateLimit('api:192.0.2.77:tenant-a', 300, 60 * 1000);
    expect(exhausted.limited).toBe(true);
    // Same IP, different tenant: independent quota.
    const other = checkRateLimit('api:192.0.2.77:tenant-b', 300, 60 * 1000);
    expect(other.limited).toBe(false);
    // Pre-auth bucket is independent too.
    const anon = checkRateLimit('api:192.0.2.77:anon', 300, 60 * 1000);
    expect(anon.limited).toBe(false);
    resetRateLimits();
  });

  it('burst counter is tracked separately from the main window', () => {
    resetRateLimits();
    const key = 'webhooks:192.0.2.88:anon';
    for (let i = 0; i < 60; i++) {
      const b = checkRateLimit(`${key}:burst`, Math.max(10, 60), 5000);
      expect(b.limited).toBe(false);
    }
    const blocked = checkRateLimit(`${key}:burst`, 60, 5000);
    expect(blocked.limited).toBe(true);
    // Main window untouched by burst traffic.
    const main = checkRateLimit(key, 60, 60 * 1000);
    expect(main.limited).toBe(false);
    expect(main.remaining).toBe(59);
    resetRateLimits();
  });
});
