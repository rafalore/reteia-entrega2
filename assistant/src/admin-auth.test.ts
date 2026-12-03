/**
 * admin-auth.test.ts - Login cookie flow, CSRF nonce, requireAdminPage, admin-OFF rule.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { config } from './config';
import { __resetIpBucketsForTest } from './iprate';
import {
  ADMIN_COOKIE,
  adminCookieValue,
  adminSessionOk,
  constantTimeEqual,
  isSecureRequest,
  issueCsrfNonce,
  registerAdminAuthRoutes,
  requireAdminPage,
  verifyCsrfNonce,
} from './admin-auth';

const TOKEN = 'auth-test-token';
const USER = 'admin@test.local';
const PASSWORD = 's3cret-pass';

let app: Hono;

beforeEach(() => {
  (config as any).adminToken = TOKEN;
  (config as any).adminUser = USER;
  (config as any).adminPassword = PASSWORD;
  app = new Hono();
  registerAdminAuthRoutes(app);
});

afterEach(() => {
  (config as any).adminToken = '';
  (config as any).adminPassword = '';
});

async function getLoginPage(): Promise<{ nonce: string; html: string; res: Response }> {
  const res = await app.fetch(new Request('http://assistant/admin/login'));
  const html = await res.text();
  const nonce = html.match(/name="csrf" value="([^"]+)"/)?.[1] ?? '';
  return { nonce, html, res };
}

describe('CSRF nonce helpers', () => {
  test('issued nonce verifies, unknown nonce fails', () => {
    const nonce = issueCsrfNonce();
    expect(verifyCsrfNonce(nonce)).toBe(true);
    expect(verifyCsrfNonce('not-a-nonce')).toBe(false);
    expect(verifyCsrfNonce('')).toBe(false);
    expect(verifyCsrfNonce(undefined)).toBe(false);
  });

  test('constantTimeEqual compares exactly', () => {
    expect(constantTimeEqual('abc', 'abc')).toBe(true);
    expect(constantTimeEqual('abc', 'abd')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
  });
});

describe('secure-cookie detection', () => {
  const mk = (headers: Record<string, string>, url = 'http://assistant/x') =>
    ({ req: { header: (n: string) => headers[n.toLowerCase()], url } }) as any;

  test('x-forwarded-proto https → secure', () => {
    expect(isSecureRequest(mk({ 'x-forwarded-proto': 'https' }))).toBe(true);
    expect(isSecureRequest(mk({ 'x-forwarded-proto': 'http' }))).toBe(false);
  });

  test('falls back to the URL scheme', () => {
    expect(isSecureRequest(mk({}, 'https://assistant/x'))).toBe(true);
    expect(isSecureRequest(mk({}, 'http://assistant/x'))).toBe(false);
  });

  test('CW-162: remote peer cannot self-declare https via x-forwarded-proto', () => {
    const remote = (headers: Record<string, string>, url = 'http://assistant/x') =>
      ({
        req: { header: (n: string) => headers[n.toLowerCase()], url },
        env: { incoming: { socket: { remoteAddress: '203.0.113.9' } } },
      }) as any;
    expect(isSecureRequest(remote({ 'x-forwarded-proto': 'https' }))).toBe(false);
    // https in the actual URL scheme still counts.
    expect(isSecureRequest(remote({ 'x-forwarded-proto': 'https' }, 'https://assistant/x'))).toBe(true);
    // loopback peer (the nginx gateway) keeps honoring the header.
    const loopback = {
      req: { header: (n: string) => (n.toLowerCase() === 'x-forwarded-proto' ? 'https' : undefined), url: 'http://assistant/x' },
      env: { incoming: { socket: { remoteAddress: '::ffff:127.0.0.1' } } },
    } as any;
    expect(isSecureRequest(loopback)).toBe(true);
  });

  test('cookie value carries Secure only when requested', () => {
    expect(adminCookieValue('tok', true)).toContain('Secure');
    expect(adminCookieValue('tok', false)).not.toContain('Secure');
    expect(adminCookieValue('tok', true)).toContain(`${ADMIN_COOKIE}=tok`);
    expect(adminCookieValue('tok', true)).toContain('HttpOnly');
    expect(adminCookieValue('tok', true)).toContain('SameSite=Strict');
    expect(adminCookieValue('tok', true)).toContain('Max-Age=43200');
  });
});

describe('GET /admin/login', () => {
  test('renders the form with a fresh csrf nonce', async () => {
    const { nonce, html, res } = await getLoginPage();
    expect(res.status).toBe(200);
    expect(html).toContain('name="csrf"');
    expect(html).toContain('type="password"');
    expect(nonce.length).toBeGreaterThan(10);
  });

  test('empty adminToken → Admin OFF, no form', async () => {
    (config as any).adminToken = '';
    const res = await app.fetch(new Request('http://assistant/admin/login'));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Admin OFF');
    expect(html).not.toContain('name="csrf"');
  });
});

describe('POST /admin/login', () => {
  async function postLogin(fields: Record<string, string>, headers: Record<string, string> = {}) {
    const form = new URLSearchParams(fields);
    return app.fetch(
      new Request('http://assistant/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
        body: form.toString(),
      })
    );
  }

  test('valid user+password + nonce → 302 to /admin/ai with httpOnly cookie', async () => {
    const { nonce } = await getLoginPage();
    const res = await postLogin({ csrf: nonce, user: USER, password: PASSWORD });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/admin/ai');
    const cookie = res.headers.get('Set-Cookie') || '';
    expect(cookie).toContain(`${ADMIN_COOKIE}=${TOKEN}`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
  });

  test('Secure flag set when proxied over https', async () => {
    const { nonce } = await getLoginPage();
    const res = await postLogin({ csrf: nonce, user: USER, password: PASSWORD }, { 'x-forwarded-proto': 'https' });
    expect(res.headers.get('Set-Cookie') || '').toContain('Secure');
  });

  test('bad password → 401 error page, no cookie', async () => {
    const { nonce } = await getLoginPage();
    const res = await postLogin({ csrf: nonce, user: USER, password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.headers.get('Set-Cookie')).toBeNull();
    expect(await res.text()).toContain('Usuario o contraseña inválidos');
  });

  test('bad user → 401 same error page (no enumeration)', async () => {
    const { nonce } = await getLoginPage();
    const res = await postLogin({ csrf: nonce, user: 'nobody@test.local', password: PASSWORD });
    expect(res.status).toBe(401);
    expect(await res.text()).toContain('Usuario o contraseña inválidos');
  });

  test('unknown csrf nonce → 401, same error page (no enumeration)', async () => {
    const res = await postLogin({ csrf: '00000000-0000-0000-0000-000000000000', user: USER, password: PASSWORD });
    expect(res.status).toBe(401);
    expect(await res.text()).toContain('Usuario o contraseña inválidos');
  });

  test('empty adminToken → 403, no login possible', async () => {
    (config as any).adminToken = '';
    const res = await postLogin({ csrf: 'x', user: USER, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.headers.get('Set-Cookie')).toBeNull();
  });

  test('empty adminPassword → 403, no login possible', async () => {
    (config as any).adminPassword = '';
    const res = await postLogin({ csrf: 'x', user: USER, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.headers.get('Set-Cookie')).toBeNull();
  });

  test('CW-162: 10 failed logins in 10 min → the 11th is throttled with 429 + Retry-After', async () => {
    (config as any).ipRateLimitCount = 10;
    (config as any).ipRateLimitWindowMs = 10 * 60 * 1000;
    __resetIpBucketsForTest();
    try {
      let last: Response | null = null;
      for (let i = 0; i < 11; i++) {
        const { nonce } = await getLoginPage();
        last = await postLogin({ csrf: nonce, user: USER, password: 'wrong' });
      }
      expect(last!.status).toBe(429);
      expect(Number(last!.headers.get('Retry-After'))).toBeGreaterThan(0);
      expect(await last!.text()).toContain('Demasiados intentos');
      // Legitimate login is not blocked once the window/bucket is reset.
      __resetIpBucketsForTest();
      const { nonce } = await getLoginPage();
      const ok = await postLogin({ csrf: nonce, user: USER, password: PASSWORD });
      expect(ok.status).toBe(302);
    } finally {
      __resetIpBucketsForTest();
      (config as any).ipRateLimitCount = 30;
      (config as any).ipRateLimitWindowMs = 60_000;
    }
  });
});

describe('requireAdminPage / adminSessionOk', () => {
  const mkCtx = (cookie: string) =>
    ({
      req: { header: (n: string) => (n.toLowerCase() === 'cookie' ? cookie : undefined), url: 'http://assistant/admin/ai' },
      redirect: (location: string, status = 302) => new Response(null, { status, headers: { Location: location } }),
    }) as any;

  test('valid cookie → null (proceed)', () => {
    expect(adminSessionOk(mkCtx(`${ADMIN_COOKIE}=${TOKEN}`))).toBe(true);
    expect(requireAdminPage(mkCtx(`${ADMIN_COOKIE}=${TOKEN}`))).toBeNull();
  });

  test('missing or wrong cookie → 302 to /admin/login', async () => {
    for (const cookie of ['', `${ADMIN_COOKIE}=nope`, `other=${TOKEN}`]) {
      const res = requireAdminPage(mkCtx(cookie))!;
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toBe('/admin/login');
      expect(adminSessionOk(mkCtx(cookie))).toBe(false);
    }
  });

  test('empty adminToken → never authorized even with a cookie', () => {
    (config as any).adminToken = '';
    const res = requireAdminPage(mkCtx(`${ADMIN_COOKIE}=${TOKEN}`))!;
    expect(res.status).toBe(302);
  });
});
