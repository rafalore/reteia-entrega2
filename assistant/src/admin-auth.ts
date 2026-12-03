/**
 * @file admin-auth.ts
 * @brief Browser session auth for the /admin/ai UI (F2).
 *
 * @description
 * The JSON admin API stays Bearer-token based (server.ts); the admin UI is
 * browser-based and authenticates with an httpOnly `cw_admin` cookie set by
 * POST /admin/login (form with the admin token). Cookie flags: HttpOnly,
 * SameSite=Strict, Path=/, Max-Age=12h, Secure whenever the request arrived
 * over HTTPS (`x-forwarded-proto` / URL scheme — nginx sets the header).
 *
 * CSRF: every admin form carries a hidden `csrf` field with a random nonce
 * from an in-memory Map (nonce → expiry, 12h). POST handlers verify the nonce
 * with a constant-time compare plus expiry check. Together with
 * SameSite=Strict this is sufficient; nonce rotation per response is NOT
 * required (single-tenant admin tool).
 *
 * House rule: when `config.adminToken` is empty the admin API is OFF — the
 * login page says so and no login is possible.
 *
 * Related files:
 *   - `admin-ui.ts`: every page/form route guards with `requireAdminPage()`.
 *   - `admin-html.ts`: page layout + esc().
 */

import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { Hono } from 'hono';
import { config } from './config';
import { logSecurityEvent } from './security-log';
import { esc, pageLayout } from './admin-html';
import { admitIp, clientIpFromRequest } from './iprate';

export const ADMIN_COOKIE = 'cw_admin';
const SESSION_MAX_AGE_SEC = 12 * 60 * 60; // 12h
const NONCE_TTL_MS = 12 * 60 * 60 * 1000;

/** nonce → expiry (epoch ms). In-memory, single-process single-tenant. */
const nonces = new Map<string, number>();

/** Constant-time string compare (Node crypto.timingSafeEqual). */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Issue a CSRF nonce valid for 12h. Sweeps expired entries when crowded. */
export function issueCsrfNonce(): string {
  if (nonces.size > 500) {
    const now = Date.now();
    for (const [nonce, expiry] of nonces) if (expiry < now) nonces.delete(nonce);
  }
  const nonce = randomUUID();
  nonces.set(nonce, Date.now() + NONCE_TTL_MS);
  return nonce;
}

/**
 * Verify a CSRF nonce: known and unexpired. Single-use by design — a valid
 * nonce is consumed on first successful verification, so a captured or
 * brute-forced nonce cannot be replayed. Map lookup is content-addressed
 * (no prefix leak), and the security-critical constant-time compare is the
 * admin token check in adminSessionOk/login.
 */
export function verifyCsrfNonce(nonce: unknown): boolean {
  if (typeof nonce !== 'string' || nonce === '') return false;
  const expiry = nonces.get(nonce);
  if (expiry === undefined) return false;
  nonces.delete(nonce); // single-use: consume before any further check
  if (expiry < Date.now()) {
    return false;
  }
  return true;
}

/**
 * True when the request arrived over HTTPS (nginx sets x-forwarded-proto).
 * CW-162: the header is honored ONLY when the socket peer is loopback (the
 * nginx gateway) or carries no socket info at all (tests) — same gate as
 * clientIpFromRequest in iprate.ts. A direct remote peer controls its own
 * headers, so its x-forwarded-proto is ignored and the URL scheme decides.
 */
export function isSecureRequest(c: {
  req: { header: (n: string) => string | undefined; url: string };
  env?: unknown;
}): boolean {
  const socketIp =
    (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress || '';
  const trustedPeer = !socketIp || socketIp === '127.0.0.1' || socketIp === '::1' || socketIp === '::ffff:127.0.0.1';
  const proto = trustedPeer ? c.req.header('x-forwarded-proto') : undefined;
  if (proto) return proto.split(',')[0].trim().toLowerCase() === 'https';
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Read the admin cookie value (empty string when absent). */
export function readAdminCookie(c: { req: { header: (n: string) => string | undefined } }): string {
  const raw = c.req.header('cookie') || '';
  for (const part of raw.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === ADMIN_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return '';
}

/** Session check: cookie value equals the configured (non-empty) token. */
export function adminSessionOk(c: { req: { header: (n: string) => string | undefined } }): boolean {
  if (!config.adminToken) return false;
  const cookie = readAdminCookie(c);
  return cookie.length > 0 && constantTimeEqual(cookie, config.adminToken);
}

/**
 * requireAdminPage - Guard for page routes. Returns a 302 to /admin/login
 * when the session is missing/invalid; returns null when the request may
 * proceed. When the admin token is empty there is nothing to log into.
 */
export function requireAdminPage(c: {
  req: { header: (n: string) => string | undefined; url: string };
  redirect: (location: string, status?: number) => Response;
}): Response | null {
  if (adminSessionOk(c)) return null;
  return c.redirect('/admin/login', 302);
}

/** Build the Set-Cookie header value for an authenticated session. */
export function adminCookieValue(token: string, secure: boolean): string {
  const flags = [`${ADMIN_COOKIE}=${encodeURIComponent(token)}`, 'HttpOnly', 'Path=/', `Max-Age=${SESSION_MAX_AGE_SEC}`, 'SameSite=Strict'];
  if (secure) flags.push('Secure');
  return flags.join('; ');
}

function loginPage(notice = ''): string {
  if (!config.adminToken || !config.adminPassword) {
    return pageLayout(
      'Admin OFF',
      `<h1>Administración del asistente</h1><div class="flash error"><strong>Admin OFF</strong> — set <code>ASSISTANT_ADMIN_TOKEN</code>, <code>ASSISTANT_ADMIN_USER</code> y <code>ASSISTANT_ADMIN_PASSWORD</code> en <code>assistant/.env</code> y reiniciá el servicio para habilitar la administración.</div>`,
    );
  }
  const nonce = issueCsrfNonce();
  const noticeHtml = notice ? `<div class="flash error">${esc(notice)}</div>` : '';
  return pageLayout(
    'Login',
    `<h1>Administración del asistente IA</h1>${noticeHtml}` +
      `<form method="post" action="/admin/login" class="card" style="max-width:26rem">` +
      `<input type="hidden" name="csrf" value="${esc(nonce)}">` +
      `<label for="user">Usuario</label>` +
      `<input type="email" id="user" name="user" autocomplete="username" required>` +
      `<label for="password">Contraseña</label>` +
      `<input type="password" id="password" name="password" autocomplete="current-password" required>` +
      `<div class="actions"><button type="submit">Ingresar</button></div>` +
      `</form>`,
  );
}

/** Register GET/POST /admin/login on the app. */
export function registerAdminAuthRoutes(app: Hono): void {
  app.get('/admin/login', (c) => c.html(loginPage()));

  app.post('/admin/login', async (c) => {
    // House rule: empty token or password = admin OFF, no login possible.
    if (!config.adminToken || !config.adminPassword) return c.html(loginPage(), 403);
    let body: Record<string, unknown>;
    try {
      body = await c.req.parseBody();
    } catch {
      return c.html(loginPage('Pedido inválido.'), 400);
    }
    const nonceOk = verifyCsrfNonce(body.csrf);
    const userOk = typeof body.user === 'string' && body.user.length > 0 && constantTimeEqual(body.user, config.adminUser);
    const passOk = typeof body.password === 'string' && body.password.length > 0 && constantTimeEqual(body.password, config.adminPassword);
    // Same error for bad nonce/user/password: no user enumeration.
    if (!nonceOk || !userOk || !passOk) {
      const ip = clientIpFromRequest({
        xRealIp: c.req.header('x-real-ip'),
        xForwardedFor: c.req.header('x-forwarded-for'),
        socketIp: (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket
          ?.remoteAddress,
      });
      void logSecurityEvent({
        type: 'admin_auth_failure',
        ip,
        snippet: 'POST /admin/login',
      });
      // CW-162: throttle failed logins per IP — the `admin-login:` bucket only
      // counts unauthorized attempts (same pattern as adminGate in server.ts),
      // so legitimate admin traffic is never limited. Limits follow
      // ASSISTANT_IP_RATE_LIMIT_* (default 30 fails / 60s → 429 with
      // Retry-After).
      const gate = admitIp(`admin-login:${ip}`);
      if (!gate.ok) {
        void logSecurityEvent({ type: 'rate_limited', ip, snippet: 'POST /admin/login' });
        return new Response(loginPage('Demasiados intentos fallidos. Esperá unos minutos y reintentá.'), {
          status: 429,
          headers: { 'Content-Type': 'text/html; charset=UTF-8', 'Retry-After': String(gate.retryAfterSec ?? 1) },
        });
      }
      return c.html(loginPage('Usuario o contraseña inválidos. Reintentá.'), 401);
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: '/admin/ai',
        'Set-Cookie': adminCookieValue(config.adminToken, isSecureRequest(c)),
      },
    });
  });
}
