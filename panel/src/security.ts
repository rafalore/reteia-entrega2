/*
 * security.ts - Security middleware: headers, CSRF, rate limits, IP allowlist, SSRF and validators.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: config.ts, db.ts.
 * License: see the LICENSE file at the project root.
 */
import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { jwtVerify, SignJWT } from 'jose';
import { randomBytes, createHmac, createHash } from 'crypto';
import { lookup } from 'dns';
import { promisify } from 'util';
import { z } from 'zod';
import { config } from './config';
import { getCurrentTenantId } from './tenant';

const sessionSecret = new TextEncoder().encode(config.sessionSecret);

const dnsLookup = promisify(lookup);

// --------------------------------------------------------------------------
// Secure HTTP headers
// --------------------------------------------------------------------------

/**
 * @summary Generate a random Content-Security-Policy nonce.
 *
 * @returns Hex-encoded 128-bit nonce for inline script allowlisting.
 */
export function generateNonce(): string {
  return randomBytes(16).toString('hex');
}

/**
 * @summary Hono middleware that sets security headers and a CSP nonce.
 *
 * Applies X-Content-Type-Options, X-Frame-Options, Referrer-Policy,
 * Permissions-Policy, CORP, COOP, HSTS (production only) and a strict CSP.
 * The generated nonce is stored on the Hono context for use by templates.
 *
 * @returns Hono middleware function.
 */
export function securityHeadersMiddleware() {
  return async (c: Context, next: Next) => {
    const nonce = generateNonce();
    c.set('nonce', nonce);

    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header(
      'Permissions-Policy',
      'accelerometer=(), ambient-light-sensor=(), autoplay=(), battery=(), camera=(), display-capture=(), document-domain=(), encrypted-media=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), picture-in-picture=(), publickey-credentials-get=(), screen-wake-lock=(), sync-xhr=(), usb=(), web-share=(), xr-spatial-tracking=()'
    );
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('Cross-Origin-Opener-Policy', 'same-origin');

    if (config.nodeEnv === 'production') {
      c.header('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    }

    const csp = [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}' https://www.googletagmanager.com https://www.google-analytics.com`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      ...(config.panelUrl.startsWith('https://') ? ["upgrade-insecure-requests"] : []),
    ].join('; ');
    c.header('Content-Security-Policy', csp);

    await next();
  };
}

// --------------------------------------------------------------------------
// CSRF protection (session-bound random token + double-submit cookie)
// --------------------------------------------------------------------------

const CSRF_COOKIE = 'csrf_token';
const CSRF_HEADER = 'x-csrf-token';
const CSRF_FIELD = '_csrf';
const SESSION_COOKIE = 'session';
const MUTATING_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);

/**
 * @summary Generate a random CSRF token.
 *
 * @returns Hex-encoded 256-bit CSRF token.
 */
export function generateCsrfToken(): string {
  return randomBytes(32).toString('hex');
}

/**
 * @summary Extract the CSRF token stored inside a signed session JWT.
 *
 * @param sessionToken - Signed session cookie value.
 * @returns The stored CSRF token, or null if the session is invalid.
 */
async function getSessionCsrf(sessionToken: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(sessionToken, sessionSecret);
    return String(payload.csrf || '');
  } catch {
    return null;
  }
}

/**
 * @summary Rotate the CSRF token bound to an existing session.
 *
 * Used to transparently upgrade sessions created before CSRF double-submit was
 * enforced, without forcing users to log in again.
 *
 * @param sessionToken - Existing signed session cookie value.
 * @returns New session and CSRF token, or null if the old token is invalid.
 */
async function rotateSessionCsrf(sessionToken: string): Promise<{ session: string; csrf: string } | null> {
  try {
    const { payload } = await jwtVerify(sessionToken, sessionSecret);
    const csrf = randomBytes(32).toString('hex');
    const session = await new SignJWT({
      sub: String(payload.sub),
      username: String(payload.username),
      role: String(payload.role),
      csrf,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('8h')
      .sign(sessionSecret);
    return { session, csrf };
  } catch {
    return null;
  }
}

/**
 * @summary Set the CSRF double-submit cookie.
 *
 * The cookie is readable from JavaScript (httpOnly: false) so the frontend can
 * send it back as a header or form field on mutating requests.
 *
 * @param c - Hono request context.
 * @param csrfToken - CSRF token to store in the cookie.
 * @returns Nothing.
 */
export function setCsrfToken(c: Context, csrfToken: string) {
  setCookie(c, CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    secure: config.nodeEnv === 'production',
    sameSite: 'Lax',
    maxAge: 60 * 60 * 8,
    path: '/',
  });
}

/**
 * @summary Remove the CSRF double-submit cookie.
 *
 * @param c - Hono request context.
 * @returns Nothing.
 */
export function deleteCsrfToken(c: Context) {
  deleteCookie(c, CSRF_COOKIE, { path: '/' });
}

/**
 * @summary Default options for the session cookie.
 *
 * httpOnly and Strict same-site mitigate XSS and CSRF respectively. The cookie
 * is only marked secure in production so local development over HTTP works.
 */
export const sessionCookieOptions = {
  httpOnly: true,
  secure: config.nodeEnv === 'production',
  sameSite: 'Strict' as const,
  maxAge: 60 * 60 * 8,
  path: '/',
};

/**
 * @summary Hono middleware that validates CSRF tokens on mutating requests.
 *
 * Implements the double-submit cookie pattern: the token must be present in
 * both the session JWT and the CSRF cookie/header/form field. A few endpoints
 * (login, logout, health checks, public previews) are exempt.
 *
 * @returns Hono middleware function.
 */
export function csrfMiddleware() {
  return async (c: Context, next: Next) => {
    const method = c.req.method.toUpperCase();
    if (!MUTATING_METHODS.has(method)) {
      // Upgrade transparente de sesiones legacy (emitidas antes de que el JWT
      // incluyera claim CSRF): en métodos seguros rotamos el token y plantamos
      // la cookie, así el primer POST del usuario ya tiene cookie + token para
      // el double-submit en vez de morir con 403.
      const sessionToken = getCookie(c, SESSION_COOKIE);
      if (sessionToken && (await getSessionCsrf(sessionToken)) === '') {
        const rotated = await rotateSessionCsrf(sessionToken);
        if (rotated) {
          setCookie(c, SESSION_COOKIE, rotated.session, sessionCookieOptions);
          setCsrfToken(c, rotated.csrf);
        }
      }
      await next();
      return;
    }

    const path = c.req.path;
    if (path === '/admin/login' || path === '/admin/health-cooldown' || path === '/admin/logout' || path === '/health' || /^\/admin\/review\/\d+\/client-preview$/.test(path)) {
      await next();
      return;
    }

    const sessionToken = getCookie(c, SESSION_COOKIE);
    let storedCsrf = sessionToken ? await getSessionCsrf(sessionToken) : null;
    const cookieToken = getCookie(c, CSRF_COOKIE);
    let submittedToken = c.req.header(CSRF_HEADER);

    if (!submittedToken) {
      try {
        const body = await c.req.parseBody();
        submittedToken = String(body[CSRF_FIELD] || '');
      } catch {
        submittedToken = '';
      }
    }

    // Rotar CSRF para sesiones antiguas que no lo tienen (transición segura sin cerrar sesión).
    // Se rota siempre que la sesión sea válida y carezca del claim, aunque falte la
    // cookie/token enviados: la respuesta 403 planta la cookie rotada y el reintento
    // (con el token ya inyectado por el layout) pasa sin necesidad de re-login.
    if (sessionToken && storedCsrf === '') {
      const rotated = await rotateSessionCsrf(sessionToken);
      if (rotated) {
        setCookie(c, SESSION_COOKIE, rotated.session, sessionCookieOptions);
        setCsrfToken(c, rotated.csrf);
        storedCsrf = rotated.csrf;
      }
    }

    if (!storedCsrf || !cookieToken || !submittedToken || storedCsrf !== cookieToken || storedCsrf !== submittedToken) {
      const acceptsJson = c.req.header('accept')?.includes('application/json');
      if (acceptsJson) {
        return c.json({ error: 'Token CSRF inválido o ausente.' }, 403);
      }
      return c.html('<html><body><h1>403 - Acceso denegado</h1><p>Token CSRF inválido o ausente.</p><a href="/admin">Volver al dashboard</a></body></html>', 403);
    }

    await next();
  };
}

// --------------------------------------------------------------------------
// Rate limiting (in-memory)
// --------------------------------------------------------------------------

/**
 * @summary Result of a rate-limit check.
 */
export interface RateLimitResult {
  limited: boolean;
  limit: number;
  remaining: number;
  retryAfterMs: number;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

// In-memory store keyed by "prefix:client-ip".
const rateLimitStore = new Map<string, RateLimitEntry>();

function cleanExpiredEntries(now: number) {
  for (const [key, entry] of rateLimitStore.entries()) {
    if (now > entry.resetAt) {
      rateLimitStore.delete(key);
    }
  }
}

/**
 * @summary Check whether a key has exceeded a rate limit window.
 *
 * Maintains a per-key in-memory counter. Expired entries are cleaned lazily on
 * each call. The store is shared by all rate limiters in this process.
 *
 * @param key - Unique key to rate limit (usually "prefix:ip").
 * @param maxRequests - Maximum allowed requests in the window.
 * @param windowMs - Window duration in milliseconds.
 * @returns Rate limit result with remaining quota and retry-after information.
 * @example
 * const result = checkRateLimit(`login:${ip}`, 10, 60 * 1000);
 * if (result.limited) return sendRateLimitResponse(c, result);
 */
export function checkRateLimit(key: string, maxRequests: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  cleanExpiredEntries(now);

  const entry = rateLimitStore.get(key);
  if (!entry) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return { limited: false, limit: maxRequests, remaining: maxRequests - 1, retryAfterMs: 0 };
  }

  if (now > entry.resetAt) {
    entry.count = 1;
    entry.resetAt = now + windowMs;
    return { limited: false, limit: maxRequests, remaining: maxRequests - 1, retryAfterMs: 0 };
  }

  if (entry.count >= maxRequests) {
    return { limited: true, limit: maxRequests, remaining: 0, retryAfterMs: entry.resetAt - now };
  }

  entry.count++;
  return { limited: false, limit: maxRequests, remaining: Math.max(0, maxRequests - entry.count), retryAfterMs: 0 };
}

/**
 * @summary Clear all in-memory rate limit counters (useful in tests).

 * @returns Nothing.
 */
export function resetRateLimits() {
  rateLimitStore.clear();
}

/**
 * @summary Convert an IPv4 address to a 32-bit integer for CIDR comparisons.
 *
 * @param ip - IPv4 address string.
 * @returns Unsigned 32-bit integer, or NaN for invalid input.
 */
function ipToLong(ip: string): number {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return Number.NaN;
  }
  return ((parts[0] * 256 + parts[1]) * 256 + parts[2]) * 256 + parts[3];
}

/**
 * @summary Check whether an IP is a trusted proxy (supports IPv4 CIDR).
 *
 * @param ip - IP address to evaluate.
 * @param trustedProxies - List of trusted proxy IPs or CIDR blocks.
 * @returns True when the IP matches a trusted proxy entry.
 */
function isTrustedIp(ip: string, trustedProxies: string[]): boolean {
  const normalizedIp = ip.trim().toLowerCase();
  for (const proxy of trustedProxies) {
    const normalizedProxy = proxy.trim().toLowerCase();
    if (!normalizedProxy) continue;

    if (normalizedProxy.includes('/')) {
      const [network, bitsStr] = normalizedProxy.split('/');
      const bits = parseInt(bitsStr, 10);
      const netLong = ipToLong(network);
      const ipLong = ipToLong(normalizedIp);
      if (!Number.isNaN(netLong) && !Number.isNaN(ipLong) && bits >= 0 && bits <= 32) {
        const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
        if (((ipLong & mask) >>> 0) === ((netLong & mask) >>> 0)) {
          return true;
        }
      }
    } else if (normalizedProxy === normalizedIp) {
      return true;
    }
  }
  return false;
}

/**
 * @summary True when the transport-level peer may add trustworthy proxy headers.
 *
 * Only loopback peers (same-host reverse proxy) or peers matching the
 * configured trustedProxies allowlist may vouch for the real client IP via
 * headers. A remote client speaking to the app directly can send any
 * cf-connecting-ip / x-real-ip value it wants, so those headers are ignored.
 */
function isTrustedProxyPeer(directIp: string | undefined, trustedProxies: string[]): boolean {
  if (!directIp) return false;
  const ip = directIp.trim();
  if (!ip) return false;
  // 127.0.0.0/8 loopback (same-host reverse proxy such as nginx).
  const m = ip.match(/^(\d{1,3})\./);
  if (m && Number(m[1]) === 127) return true;
  if (ip === '::1' || ip === 'localhost') return true;
  return isTrustedIp(ip, trustedProxies);
}

/**
 * @summary Parse the real client IP from proxy headers with allowlist support.
 *
 * Proxy headers (cf-connecting-ip, true-client-ip, x-forwarded-for, x-real-ip)
 * are only honored when the transport-level peer is trusted (loopback or in
 * trustedProxies). Otherwise the headers are ignored and the direct connection
 * IP is used — a remote client cannot spoof its IP by sending forged headers.
 *
 * Resolution order (peer trusted):
 * 1. Cloudflare / true-client-ip headers.
 * 2. Right-most non-trusted IP in X-Forwarded-For (only when trusted proxies are configured).
 * 3. X-Real-Ip header.
 * 4. Direct connection IP.
 * Falls back to 'unknown' when nothing can be determined.
 *
 * @param headers - Request headers that may contain proxy information.
 * @param trustedProxies - IPs/CIDR blocks considered trustworthy proxies.
 * @param directIp - Direct remote address, if known.
 * @returns Best-effort client IP address.
 */
export function parseClientIp(
  headers: Record<string, string | undefined>,
  trustedProxies: string[],
  directIp?: string
): string {
  if (!isTrustedProxyPeer(directIp, trustedProxies)) {
    // Peer is not a known proxy: every header is attacker-controlled.
    return directIp?.trim() || 'unknown';
  }

  // 1. Headers añadidos por el edge proxy de confianza (Cloudflare, etc.).
  const cfIp = headers['cf-connecting-ip'] || headers['true-client-ip'];
  if (cfIp) return cfIp.trim();

  // 2. X-Forwarded-For solo se parsea si hay proxies de confianza configurados.
  // Recorremos de derecha a izquierda y devolvemos el primer IP que no sea un proxy de confianza
  // (el más cercano al proxy de confianza, no el original del cliente).
  if (trustedProxies.length > 0) {
    const forwarded = headers['x-forwarded-for'];
    if (forwarded) {
      const ips = forwarded
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (let i = ips.length - 1; i >= 0; i--) {
        if (!isTrustedIp(ips[i], trustedProxies)) {
          return ips[i];
        }
      }
    }
  }

  // 3. Fallback cuando no hay proxies de confianza.
  const realIp = headers['x-real-ip'];
  if (realIp) return realIp.trim();

  // 4. Conexión directa.
  if (directIp) return directIp.trim();

  return 'unknown';
}

/**
 * @summary Extract the real client IP from a Hono request context.
 *
 * Wraps {@link parseClientIp} with headers taken from the Hono request and the
 * configured trusted proxies list.
 *
 * @param c - Hono request context.
 * @returns Best-effort client IP address.
 */
export function getClientIp(c: Context): string {
  const headers: Record<string, string | undefined> = {
    'cf-connecting-ip': c.req.header('cf-connecting-ip'),
    'true-client-ip': c.req.header('true-client-ip'),
    'x-forwarded-for': c.req.header('x-forwarded-for'),
    'x-real-ip': c.req.header('x-real-ip'),
  };

  const directIp =
    (c.env as any)?.incoming?.socket?.remoteAddress ||
    (c.req.raw as any)?.cf?.connectingIp ||
    (c.req.raw as any)?.cf?.clientTcpIp ||
    undefined;

  return parseClientIp(headers, config.trustedProxies, directIp);
}

/**
 * @summary Send a 429 response with standard RateLimit headers.
 *
 * Returns JSON for API/AJAX clients and a minimal HTML page for browser
 * navigations.
 *
 * @param c - Hono request context.
 * @param result - Rate limit result from {@link checkRateLimit}.
 * @returns 429 response with Retry-After and X-RateLimit-* headers.
 */
export function sendRateLimitResponse(c: Context, result: RateLimitResult): Response {
  const retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
  c.header('Retry-After', String(retryAfterSeconds));
  c.header('X-RateLimit-Limit', String(result.limit));
  c.header('X-RateLimit-Remaining', String(result.remaining));
  const acceptsJson = c.req.header('accept')?.includes('application/json');
  if (acceptsJson) {
    return c.json({ error: 'Demasiadas solicitudes. Probá más tarde.' }, 429);
  }
  return c.html('<html><body><h1>429 - Too many requests</h1><p>Demasiadas solicitudes. Probá más tarde.</p></body></html>', 429);
}

/**
 * @summary Legacy admin rate limiter.
 *
 * Prefer {@link globalRateLimitMiddleware} for new routes. Kept for backwards
 * compatibility with handlers that rely on the previous per-IP behaviour.
 *
 * @returns Hono middleware function.
 */
export function adminRateLimitMiddleware() {
  return async (c: Context, next: Next) => {
    const path = c.req.path;
    const ip = getClientIp(c);

    if (path === '/admin/login') {
      const result = checkRateLimit(`login:${ip}`, 10, 60 * 1000);
      if (result.limited) {
        return sendRateLimitResponse(c, result);
      }
      c.header('X-RateLimit-Limit', String(result.limit));
      c.header('X-RateLimit-Remaining', String(result.remaining));
    }

    const result = checkRateLimit(`admin:${ip}`, 200, 15 * 60 * 1000);
    if (result.limited) {
      return sendRateLimitResponse(c, result);
    }
    c.header('X-RateLimit-Limit', String(result.limit));
    c.header('X-RateLimit-Remaining', String(result.remaining));

    await next();
  };
}

interface RouteRateLimit {
  pattern: RegExp;
  limit: number;
  windowMs: number;
  keyPrefix: string;
}

// Per-route rate limits. Keys are composite "prefix:client-ip:tenant".
const ROUTE_LIMITS: RouteRateLimit[] = [
  { pattern: /^\/admin\/login$/, limit: 10, windowMs: 60 * 1000, keyPrefix: 'login' },
  { pattern: /^\/admin(\/.*)?$/, limit: 120, windowMs: 60 * 1000, keyPrefix: 'admin' },
  { pattern: /^\/api\//, limit: 300, windowMs: 60 * 1000, keyPrefix: 'api' },
  { pattern: /^\/mcp(\/.*)?$/, limit: 120, windowMs: 60 * 1000, keyPrefix: 'mcp' },
  { pattern: /^\/webhooks\//, limit: 60, windowMs: 60 * 1000, keyPrefix: 'webhooks' },
];

/**
 * @summary Global per-IP rate limiter with route-specific limits.
 *
 * Iterates ROUTE_LIMITS in order and applies the first matching limit. Adds
 * X-RateLimit-* headers to every response and returns 429 when the limit is
 * exceeded.
 *
 * CW-163: the counter key is composite "prefix:ip:tenant". The tenant
 * component isolates quotas when several tenants share one egress IP (NAT,
 * shared office, partner gateway) so one tenant cannot burn another's quota.
 * The middleware runs before auth, so requests without a resolved tenant
 * scope (login, webhooks, unauthenticated probes) share the 'anon' bucket.
 * A short 5s burst window sized to the route's full quota (floor of 10 so
 * low-limit routes like login keep their documented allowance) hard-caps the
 * instantaneous rate at the same total the minute window allows, blocking
 * fixed-window edge bursts without throttling interactive traffic (a strict
 * limit/10 burst trips on normal rapid admin browsing and the e2e suite).
 *
 * @returns Hono middleware function.
 */
export function globalRateLimitMiddleware() {
  return async (c: Context, next: Next) => {
    const path = c.req.path;
    const ip = getClientIp(c);
    const tenantId = getCurrentTenantId() || 'anon';

    for (const route of ROUTE_LIMITS) {
      if (route.pattern.test(path)) {
        const key = `${route.keyPrefix}:${ip}:${tenantId}`;
        const result = checkRateLimit(key, route.limit, route.windowMs);
        const burstLimit = Math.max(10, route.limit);
        const burst = checkRateLimit(`${key}:burst`, burstLimit, 5000);
        // Report headers for the window that actually throttled; when nothing
        // throttled yet, report the primary window's quota.
        const effective = result.limited ? result : burst.limited ? burst : result;
        c.header('X-RateLimit-Limit', String(effective.limit));
        c.header('X-RateLimit-Remaining', String(effective.remaining));
        if (effective.limited) {
          return sendRateLimitResponse(c, effective);
        }
        break;
      }
    }

    await next();
  };
}

// --------------------------------------------------------------------------
// Brute-force protection
// --------------------------------------------------------------------------

/**
 * @summary Lookback window for counting failed login attempts.
 */
export const BRUTE_FORCE_WINDOW_MINUTES = 15;
/**
 * @summary Failed login attempts within the window that trigger a block.
 */
export const BRUTE_FORCE_MAX_FAILURES = 5;
/**
 * @summary Duration of the brute-force block once the threshold is reached.
 */
export const BRUTE_FORCE_BLOCK_MINUTES = 15;

/**
 * @summary Block status for the login brute-force protection.
 */
export interface BruteForceBlockStatus {
  blocked: boolean;
  /** Whole minutes left until the block lifts (0 when not blocked). */
  remainingMinutes: number;
  /** Exact epoch ms when the sliding window lets the client back in. */
  unblockAtMs: number | null;
}

/**
 * @summary Resolve block status from the newest-first failure timestamps.
 *
 * The block is sliding-window based: it lifts when the oldest failure among
 * the currently counted ones (the MAX-th most recent) ages out of the
 * window. Computing that instant gives users the exact unblock time instead
 * of a fixed-duration guess that may over- or under-estimate the wait.
 *
 * @param timesDesc - Failed attempt timestamps, newest first (UTC strings).
 * @param atMs - Current time in epoch ms.
 * @returns Block status with the exact unblock instant when blocked.
 */
function resolveBruteForceStatus(timesDesc: string[], atMs = Date.now()): BruteForceBlockStatus {
  const notBlocked: BruteForceBlockStatus = { blocked: false, remainingMinutes: 0, unblockAtMs: null };
  if (timesDesc.length < BRUTE_FORCE_MAX_FAILURES) return notBlocked;
  // attempted_at is a SQLite UTC datetime string ("YYYY-MM-DD HH:MM:SS").
  const oldest = new Date(timesDesc[BRUTE_FORCE_MAX_FAILURES - 1].replace(' ', 'T') + 'Z').getTime();
  const unblockAtMs = oldest + BRUTE_FORCE_WINDOW_MINUTES * 60000;
  const remainingMs = unblockAtMs - atMs;
  if (remainingMs <= 0) return notBlocked;
  return { blocked: true, remainingMinutes: Math.ceil(remainingMs / 60000), unblockAtMs };
}

/**
 * @summary Check whether an IP is currently blocked by brute-force protection.
 *
 * @param ip - Client IP address.
 * @returns Block status with the exact unblock instant if blocked.
 */
export function isLoginBruteForced(ip: string): BruteForceBlockStatus {
  const { getRecentFailedLoginAttemptTimes } = require('./db');
  return resolveBruteForceStatus(getRecentFailedLoginAttemptTimes(ip, BRUTE_FORCE_WINDOW_MINUTES));
}

/**
 * @summary Check whether an account is currently blocked by brute-force protection.
 *
 * Complements the per-IP check: an attacker rotating spoofed IPs against a
 * single account still accumulates failures per username and gets blocked.
 *
 * @param username - Username that attempted to log in.
 * @returns Block status with the exact unblock instant if blocked.
 */
export function isAccountBruteForced(username: string): BruteForceBlockStatus {
  const { getRecentFailedLoginAttemptTimesByUsername } = require('./db');
  return resolveBruteForceStatus(getRecentFailedLoginAttemptTimesByUsername(username, BRUTE_FORCE_WINDOW_MINUTES));
}

/**
 * @summary Human message for a brute-force block (timezone-agnostic part).
 *
 * The exact unblock clock time is NOT rendered here on purpose: the server
 * cannot know the user's timezone, so loginPage renders it in a
 * `data-cw-unblock-at` element that the browser rewrites with the viewer's
 * local time. This text only carries the remaining minutes, which are valid
 * in any timezone. Users were left guessing because the old message only
 * said "try again in 15 minutes" (a fixed constant, not the real wait).
 *
 * @param status - Block status from isLoginBruteForced/isAccountBruteForced.
 * @returns Spanish rioplatense message ready for the login page.
 */
export function bruteForceBlockMessage(status: BruteForceBlockStatus): string {
  const mins = Math.max(1, status.remainingMinutes);
  if (status.unblockAtMs) {
    return `Demasiados intentos fallidos. El acceso está bloqueado (te quedan ~${mins} min).`;
  }
  return `Demasiados intentos fallidos. Probá de nuevo en ${mins} minutos.`;
}

/**
 * @summary Record a login attempt and notify on repeated failures.
 *
 * Failed attempts are counted per IP. When the brute-force threshold is
 * reached, a Slack security notification is fired asynchronously; errors from
 * the notification are ignored so login handling remains robust.
 *
 * @param ip - Client IP address.
 * @param username - Username that attempted to log in.
 * @param success - Whether the attempt succeeded.
 * @returns Nothing.
 */
export function recordLoginAttempt(ip: string, username: string, success: boolean) {
  const { createLoginAttempt, countFailedLoginAttempts } = require('./db');
  createLoginAttempt(ip, username, success);

  if (!success) {
    try {
      const failures = countFailedLoginAttempts(ip, BRUTE_FORCE_WINDOW_MINUTES);
      if (failures >= BRUTE_FORCE_MAX_FAILURES) {
        import('./slack-notify')
          .then((m) =>
            m.notifySlackSecurityEvent(
              'repeated_login_failure',
              'medium',
              ip,
              `${failures} failed login attempts for ${username} in the last ${BRUTE_FORCE_WINDOW_MINUTES} minutes`,
            )
          )
          .catch(() => {});
      }
    } catch {
      // ignore slack errors
    }
  }
}

/**
 * @summary Delete expired login attempt records.
 *
 * Cleans up entries older than the brute-force window plus block duration.
 *
 * @returns Nothing.
 */
export function cleanupOldLoginAttempts() {
  const { deleteOldLoginAttempts } = require('./db');
  deleteOldLoginAttempts(BRUTE_FORCE_WINDOW_MINUTES + BRUTE_FORCE_BLOCK_MINUTES);
}

// --------------------------------------------------------------------------
// Anti-bot honeypot
// --------------------------------------------------------------------------

/**
 * @summary Name of the hidden honeypot form field.
 *
 * Bots often fill every visible input; legitimate browsers (and screen readers
 * via aria-hidden) ignore this field.
 */
export const HONEYPOT_FIELD_NAME = 'website';

/**
 * @summary Detect whether a hidden honeypot field was filled by a bot.
 *
 * @param body - Parsed form body.
 * @returns True when the honeypot field has any non-empty value.
 */
export function isHoneypotFilled(body: Record<string, unknown>): boolean {
  const value = body[HONEYPOT_FIELD_NAME];
  if (value === undefined || value === null || value === '') return false;
  return true;
}

/**
 * @summary Return HTML for a hidden honeypot form field.
 *
 * The field is positioned off-screen and marked aria-hidden so humans do not
 * accidentally fill it.
 *
 * @returns Honeypot field HTML snippet.
 */
export function honeypotFieldHtml(): string {
  return `<div style="position:absolute;left:-9999px;top:-9999px;" aria-hidden="true">
    <label for="${HONEYPOT_FIELD_NAME}">No completar este campo</label>
    <input type="text" id="${HONEYPOT_FIELD_NAME}" name="${HONEYPOT_FIELD_NAME}" tabindex="-1" autocomplete="off">
  </div>`;
}

// --------------------------------------------------------------------------
// IP allowlist
// --------------------------------------------------------------------------

/**
 * @summary Parse the ADMIN_IP_ALLOWLIST environment variable.
 *
 * Expects a comma-separated list of IPv4 addresses or CIDR blocks. An empty
 * list means the allowlist is disabled and all IPs are allowed.
 *
 * @returns Array of allowlist entries.
 */
export function getAdminIpAllowlist(): string[] {
  const raw = process.env.ADMIN_IP_ALLOWLIST || '';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * @summary Check whether an IP matches an allowlist (supports CIDR).
 *
 * @param ip - IPv4 address to check.
 * @param allowlist - IPs or CIDR blocks to match against.
 * @returns True when the IP is allowed, or when the allowlist is empty.
 */
export function isIpInAllowlist(ip: string, allowlist: string[]): boolean {
  if (allowlist.length === 0) return true;
  for (const entry of allowlist) {
    if (entry === ip) return true;
    if (entry.includes('/')) {
      const [network, bitsStr] = entry.split('/');
      const bits = parseInt(bitsStr, 10);
      const netLong = ipToLong(network);
      const ipLong = ipToLong(ip);
      if (!Number.isNaN(netLong) && !Number.isNaN(ipLong) && bits >= 0 && bits <= 32) {
        const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
        if (((ipLong & mask) >>> 0) === ((netLong & mask) >>> 0)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * @summary Hono middleware that enforces the admin IP allowlist.
 *
 * If ADMIN_IP_ALLOWLIST is empty the middleware is a no-op. Otherwise requests
 * from non-allowlisted IPs receive a 403.
 *
 * @returns Hono middleware function.
 */
export function adminIpAllowlistMiddleware() {
  return async (c: Context, next: Next) => {
    const allowlist = getAdminIpAllowlist();
    if (allowlist.length === 0) {
      await next();
      return;
    }
    const ip = getClientIp(c);
    if (!isIpInAllowlist(ip, allowlist)) {
      const acceptsJson = c.req.header('accept')?.includes('application/json');
      if (acceptsJson) {
        return c.json({ error: 'Acceso denegado: tu IP no está autorizada para el panel de administración.' }, 403);
      }
      return c.html('<html><body><h1>403 - Acceso denegado</h1><p>Tu IP no está autorizada para acceder al panel de administración.</p><p>Contactá al administrador del sistema.</p></body></html>', 403);
    }
    await next();
  };
}

// --------------------------------------------------------------------------
// Body size limit
// --------------------------------------------------------------------------

/**
 * @summary Default maximum request body size (10 MiB).
 */
export const DEFAULT_MAX_BODY_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * @summary Hono middleware that rejects oversized request bodies.
 *
 * Uses the Content-Length header for a cheap size check before the body is
 * parsed. Returns 413 for requests that exceed the limit.
 *
 * @param maxBytes - Maximum allowed body size in bytes (default 10 MiB).
 * @returns Hono middleware function.
 */
export function bodySizeLimitMiddleware(maxBytes = DEFAULT_MAX_BODY_SIZE_BYTES) {
  return async (c: Context, next: Next) => {
    const contentLength = c.req.header('content-length');
    if (contentLength) {
      const size = parseInt(contentLength, 10);
      if (!Number.isNaN(size) && size > maxBytes) {
        const acceptsJson = c.req.header('accept')?.includes('application/json');
        if (acceptsJson) {
          return c.json({ error: 'Payload demasiado grande.' }, 413);
        }
        return c.html('<html><body><h1>413 - Payload demasiado grande</h1><p>El cuerpo de la solicitud excede el tamaño máximo permitido.</p></body></html>', 413);
      }
    }
    await next();
  };
}

// --------------------------------------------------------------------------
// Input validation helpers (Zod)
// --------------------------------------------------------------------------

/**
 * @summary Password policy schema.
 *
 * Requires at least 12 characters and one uppercase, lowercase, digit and
 * symbol character.
 */
export const passwordSchema = z
  .string()
  .min(12, 'La contraseña debe tener al menos 12 caracteres')
  .regex(/[A-Z]/, 'La contraseña debe incluir al menos una mayúscula')
  .regex(/[a-z]/, 'La contraseña debe incluir al menos una minúscula')
  .regex(/[0-9]/, 'La contraseña debe incluir al menos un número')
  .regex(/[^A-Za-z0-9]/, 'La contraseña debe incluir al menos un símbolo');

/**
 * @summary Login form schema.
 */
export const loginSchema = z.object({
  username: z.string().min(1, 'El usuario es obligatorio').max(120, 'El usuario es demasiado largo'),
  password: z.string().min(1, 'La contraseña es obligatoria').max(255, 'La contraseña es demasiado larga'),
  token: z.string().trim().max(10, 'El código 2FA es demasiado largo').optional(),
});

/**
 * @summary New-user form schema.
 *
 * Validates that password and confirmation match and coerces role_ids to an
 * array of positive integers.
 */
export const createUserSchema = z.object({
  username: z.union([
    z.string().email('El usuario debe ser un email válido'),
    z.string().min(3, 'El usuario debe tener al menos 3 caracteres').max(120, 'El usuario es demasiado largo'),
  ]),
  password: passwordSchema,
  password_confirm: z.string().min(1, 'La confirmación de contraseña es obligatoria'),
  role_ids: z.union([z.array(z.string()), z.string()])
    .transform((v) => (Array.isArray(v) ? v : v ? [v] : []))
    .pipe(z.array(z.string().regex(/^\d+$/, 'ID de rol inválido').transform((v) => parseInt(v, 10)).pipe(z.number().int().positive())))
    .default([]),
}).refine((data) => data.password === data.password_confirm, {
  message: 'Las contraseñas no coinciden',
  path: ['password_confirm'],
});

/**
 * @summary User update form schema.
 */
export const updateUserSchema = z.object({
  password: z.union([z.string().min(1), z.literal('')]).optional().default(''),
  password_confirm: z.string().optional().default(''),
  role_ids: z.union([z.array(z.string()), z.string()])
    .transform((v) => (Array.isArray(v) ? v : v ? [v] : []))
    .pipe(z.array(z.string().regex(/^\d+$/, 'ID de rol inválido').transform((v) => parseInt(v, 10)).pipe(z.number().int().positive())))
    .default([]),
}).refine((data) => {
  if (data.password && data.password !== data.password_confirm) return false;
  return true;
}, {
  message: 'Las contraseñas no coinciden',
  path: ['password_confirm'],
});

/**
 * @summary Change-password form schema.
 */
export const changePasswordSchema = z.object({
  current_password: z.string().min(1, 'La contraseña actual es obligatoria'),
  new_password: passwordSchema,
  new_password_confirm: z.string().min(1, 'La confirmación es obligatoria'),
}).refine((data) => data.new_password === data.new_password_confirm, {
  message: 'Las contraseñas nuevas no coinciden',
  path: ['new_password_confirm'],
});

/**
 * @summary Content generation request schema.
 */
export const generateSchema = z.object({
  topic: z.string().min(1, 'El tema es obligatorio').max(500, 'El tema es demasiado largo'),
  format: z.enum(['post', 'article', 'pack']),
  tone: z.enum(['profesional', 'tecnico', 'ventas', 'cercano']),
  keywords: z.string().max(500, 'Las keywords son demasiado largas').optional().default(''),
  target: z.string().max(500, 'El público objetivo es demasiado largo').optional().default(''),
});

/**
 * @summary Publish/schedule form schema.
 */
export const publishSchema = z.object({
  include_image: z.union([z.boolean(), z.string()]).optional().transform((v) => String(v) === 'true' || String(v) === 'on' || v === true),
  publish_when: z.enum(['now', 'schedule']),
  scheduled_date: z.string().max(50, 'Fecha inválida').optional().default(''),
  scheduled_time: z.string().max(20, 'Hora inválida').optional().default(''),
});

/**
 * @summary LLM provider configuration schema.
 */
export const llmConfigSchema = z.object({
  id: z.union([z.string(), z.number()]).optional().transform((v) => (v ? Number(v) : undefined)),
  provider: z.enum(['ollama', 'openrouter', 'openai', 'openai_compatible', 'generic', 'anthropic', 'google', 'groq', 'cerebras', 'deepseek', 'qwen', 'localai', 'huggingface']),
  name: z.string().min(1, 'El nombre es obligatorio').max(100, 'El nombre es demasiado largo'),
  endpoint: z.string().max(500, 'El endpoint es demasiado largo').optional().default(''),
  api_key: z.string().optional().default(''),
  model: z.string().min(1, 'El modelo es obligatorio').max(200, 'El modelo es demasiado largo'),
  temperature: z.union([z.string(), z.number()]).transform((v) => {
    const n = typeof v === 'string' ? parseFloat(v) : v;
    return Number.isFinite(n) ? n : 0.7;
  }).pipe(z.number().min(0, 'Temperatura mínima 0').max(2, 'Temperatura máxima 2')),
  max_tokens: z.union([z.string(), z.number()]).transform((v) => {
    const n = typeof v === 'string' ? parseInt(v, 10) : v;
    return Number.isFinite(n) ? n : 2000;
  }).pipe(z.number().int().min(1, 'max_tokens mínimo 1').max(100000, 'max_tokens máximo 100000')),
  is_local: z.union([z.boolean(), z.string()]).optional().transform((v) =>
    v === true || v === 'true' || v === 'on'
  ),
  cost_cap_usd: z.union([z.string(), z.number()]).optional().transform((v) => {
    if (v === undefined || v === '') return undefined;
    const n = typeof v === 'string' ? parseFloat(v) : (v as number);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  }),
  timeout_ms: z.union([z.string(), z.number()]).optional().transform((v) => {
    if (v === undefined || v === '') return 30000;
    const n = typeof v === 'string' ? parseInt(v, 10) : (v as number);
    return Number.isFinite(n) && n > 0 ? n : 30000;
  }),
  retries: z.union([z.string(), z.number()]).optional().transform((v) => {
    if (v === undefined || v === '') return 1;
    const n = typeof v === 'string' ? parseInt(v, 10) : (v as number);
    return Number.isFinite(n) && n >= 0 ? n : 1;
  }),
  cooldown_ms: z.union([z.string(), z.number()]).optional().transform((v) => {
    if (v === undefined || v === '') return 300000;
    const n = typeof v === 'string' ? parseInt(v, 10) : (v as number);
    return Number.isFinite(n) && n >= 0 ? n : 300000;
  }),
  // CAG / contexto estable (fase 3): prefijo de marca (máx. 8000 caracteres).
  // Vacío o ausente = no usar prefijo estable.
  stable_prefix: z.string().max(8000, 'El contexto estable es demasiado largo (máximo 8000 caracteres)').optional().transform((v) => {
    if (v === undefined) return undefined;
    const t = v.trim();
    return t.length ? t : undefined;
  }),
  // Ollama: segundos que el modelo queda en memoria (-1 = permanente). Vacío =
  // no enviar keep_alive. Rechaza valores < -1 (riesgo de RAM mal configurado).
  keep_alive: z.union([z.string(), z.number()]).optional().transform((v) => {
    if (v === undefined || v === '') return undefined;
    const n = typeof v === 'string' ? parseInt(v, 10) : (v as number);
    return Number.isFinite(n) ? n : undefined;
  }).pipe(z.number().int('keep_alive debe ser un número entero').min(-1, 'keep_alive mínimo -1 (o vacío para no mantener el modelo)').optional()),
});

/**
 * @summary Image generation provider configuration schema.
 */
export const imageConfigSchema = z.object({
  id: z.union([z.string(), z.number()]).optional().transform((v) => (v ? Number(v) : undefined)),
  provider: z.enum(['pollinations', 'openai', 'stability', 'flux', 'local']),
  name: z.string().min(1, 'El nombre es obligatorio').max(100, 'El nombre es demasiado largo'),
  endpoint: z.string().max(500, 'El endpoint es demasiado largo').optional().default(''),
  api_key: z.string().optional().default(''),
  model: z.string().max(200, 'El modelo es demasiado largo').optional().default(''),
  size: z.string().regex(/^\d+x\d+$/, 'El tamaño debe tener formato WIDTHxHEIGHT'),
  steps: z.union([z.string(), z.number()]).transform((v) => {
    const n = typeof v === 'string' ? parseInt(v, 10) : v;
    return Number.isFinite(n) ? n : 30;
  }).pipe(z.number().int().min(1, 'steps mínimo 1').max(100, 'steps máximo 100')),
});

/**
 * @summary Video generation provider configuration schema.
 */
export const videoConfigSchema = z.object({
  id: z.union([z.string(), z.number()]).optional().transform((v) => (v ? Number(v) : undefined)),
  provider: z.enum(['replicate', 'comfyui', 'fal', 'runway']),
  name: z.string().min(1, 'El nombre es obligatorio').max(100, 'El nombre es demasiado largo'),
  endpoint: z.string().max(500, 'El endpoint es demasiado largo').optional().default(''),
  api_key: z.string().optional().default(''),
  model: z.string().max(200, 'El modelo es demasiado largo').optional().default(''),
});

/**
 * @summary Audio generation provider configuration schema.
 */
export const audioConfigSchema = z.object({
  id: z.union([z.string(), z.number()]).optional().transform((v) => (v ? Number(v) : undefined)),
  provider: z.string().max(100, 'El proveedor es demasiado largo').optional().default(''),
  name: z.string().min(1, 'El nombre es obligatorio').max(100, 'El nombre es demasiado largo'),
  endpoint: z.string().max(500, 'El endpoint es demasiado largo').optional().default(''),
  api_key: z.string().optional().default(''),
  model: z.string().max(200, 'El modelo es demasiado largo').optional().default(''),
});

/**
 * @summary RSS feed configuration schema.
 */
export const rssFeedSchema = z.object({
  id: z.union([z.string(), z.number()]).optional().transform((v) => (v ? Number(v) : undefined)),
  name: z.string().min(1, 'El nombre es obligatorio').max(120, 'El nombre es demasiado largo'),
  url: z.string().url('La URL del feed no es válida').min(1, 'La URL es obligatoria'),
  category: z.string().max(80, 'La categoría es demasiado larga').optional().default('general'),
  keywords_filter: z.string().max(1000, 'El filtro de keywords es demasiado largo').optional().default(''),
  is_active: z.union([z.boolean(), z.string(), z.number()]).optional().transform((v) => !(v === 'false' || v === false || v === '0' || v === 0)),
  check_interval_minutes: z.union([z.string(), z.number()]).transform((v) => {
    const n = typeof v === 'string' ? parseInt(v, 10) : v;
    return Number.isFinite(n) && n > 0 ? n : 60;
  }).pipe(z.number().int().min(5, 'El intervalo mínimo es 5 minutos').max(1440, 'El intervalo máximo es 1440 minutos')),
  default_channel: z.string().min(1, 'El canal por defecto es obligatorio').max(60).default('blog'),
  default_tone: z.string().max(80, 'El tono es demasiado largo').optional().default('professional'),
});

/**
 * @summary Editable application settings schema.
 *
 * Covers values that can be overridden from the UI and reloaded at runtime via
 * {@link reloadConfigFromDb}.
 */
export const appSettingsSchema = z.object({
  panel_url: z.string().url('panel_url debe ser una URL válida').optional().or(z.literal('')),
  site_root: z.string().max(200, 'site_root es demasiado largo').optional().or(z.literal('')),
  notification_email_to: z.union([z.string().email('Email inválido'), z.literal('')]).optional(),
  notification_email_from: z.union([z.string().email('Email inválido'), z.literal('')]).optional(),
  slack_webhook_url: z.string().url('slack_webhook_url debe ser una URL válida').optional().or(z.literal('')),
  ollama_url: z.string().url('ollama_url debe ser una URL válida').optional().or(z.literal('')),
  ollama_api_key: z.string().optional(),
  ollama_model: z.string().optional(),
  ollama_embed_model: z.string().optional(),
});

/**
 * @summary Server-side settings schema (release/update server).
 *
 * Covers values reloaded at runtime via {@link reloadServerSettingsFromDb}.
 */
export const serverSettingsSchema = z.object({
  release_server_url: z.string().url('La URL del release server no es válida').optional().or(z.literal('')),
  update_public_key: z.string().optional(),
  update_channel: z.enum(['stable', 'beta', 'edge']).optional().default('stable'),
});

/**
 * @summary SMTP email settings schema.
 */
export const emailSettingsSchema = z.object({
  smtp_host: z.string().max(200, 'Host SMTP demasiado largo').optional().or(z.literal('')),
  smtp_port: z.union([z.string(), z.number()]).transform((v) => (typeof v === 'string' ? parseInt(v, 10) || 587 : v)).optional(),
  smtp_user: z.string().max(200, 'Usuario SMTP demasiado largo').optional().or(z.literal('')),
  smtp_pass: z.string().optional(),
  smtp_secure: z.union([z.boolean(), z.string()]).transform((v) => String(v) === 'true' || v === true).optional(),
  from_address: z.union([z.string().email('Email remitente inválido'), z.literal('')]).optional(),
  from_name: z.string().max(100, 'Nombre remitente demasiado largo').optional().or(z.literal('')),
  enabled: z.union([z.boolean(), z.string()]).transform((v) => String(v) === 'on' || String(v) === 'true' || v === true).optional(),
});

/**
 * @summary Email provider (transactional) configuration schema.
 */
export const emailProviderSchema = z.object({
  id: z.union([z.string(), z.number()]).optional().transform((v) => (v ? Number(v) : undefined)),
  provider: z.enum(['sendgrid', 'resend', 'brevo', 'mailchimp', 'postmark', 'amazon_ses', 'mailerlite', 'elastic_email', 'mailjet', 'smtp_fallback']),
  name: z.string().min(1, 'El nombre es obligatorio').max(100, 'El nombre es demasiado largo'),
  endpoint: z.string().max(500, 'El endpoint es demasiado largo').optional().default(''),
  region: z.string().max(50, 'La región es demasiado larga').optional().default(''),
  api_key: z.string().optional().default(''),
  from_address: z.union([z.string().email('Email remitente inválido'), z.literal('')]).optional().default(''),
  from_name: z.string().max(100, 'Nombre remitente demasiado largo').optional().default(''),
});

const slackWebhookUrlSchema = z.string().url('La webhook URL de Slack no es válida').optional().or(z.literal(''));

/**
 * @summary Slack notification settings schema.
 */
export const slackSettingsSchema = z.object({
  slack_enabled: z.union([z.boolean(), z.string()]).transform((v) =>
    v === true || v === 'true' || v === 'on'
  ).optional(),
  slack_webhook_url: slackWebhookUrlSchema,
  slack_channel: z.string().max(120, 'El canal es demasiado largo').optional().or(z.literal('')),
  slack_emoji: z.string().max(80, 'El emoji es demasiado largo').optional().or(z.literal('')),
  slack_username: z.string().max(120, 'El nombre de usuario es demasiado largo').optional().or(z.literal('')),
  slack_alert_errors: z.union([z.boolean(), z.string()]).transform((v) =>
    !(v === 'false' || v === false || v === '0')
  ).optional(),
  slack_alert_publishes: z.union([z.boolean(), z.string()]).transform((v) =>
    !(v === 'false' || v === false || v === '0')
  ).optional(),
  slack_alert_security: z.union([z.boolean(), z.string()]).transform((v) =>
    !(v === 'false' || v === false || v === '0')
  ).optional(),
  slack_alert_watchdog: z.union([z.boolean(), z.string()]).transform((v) =>
    !(v === 'false' || v === false || v === '0')
  ).optional(),
  slack_alert_scheduled_reports: z.union([z.boolean(), z.string()]).transform((v) =>
    !(v === 'false' || v === false || v === '0')
  ).optional(),
});

/**
 * @summary EnvialoSimple (esmsv) settings schema.
 *
 * The API key is write-only: an empty value means "keep the stored key".
 */
export const envialoSimpleSettingsSchema = z.object({
  envialosimple_enabled: z.union([z.boolean(), z.string()]).transform((v) =>
    v === true || v === 'true' || v === 'on'
  ).optional(),
  envialosimple_api_key: z.string().max(200, 'La API key es demasiado larga').optional().or(z.literal('')),
  mailing_webhook_secret: z.string().max(200, 'El token del webhook es demasiado largo').optional().or(z.literal('')),
});

/**
 * @summary Create a contact list (Reteia Mailing).
 */
export const envialoSimpleListCreateSchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la lista es obligatorio').max(100, 'El nombre de la lista es demasiado largo'),
});

/**
 * @summary Create a contact (Reteia Mailing). listId is optional: when
 * present the contact is subscribed to that list after creation.
 */
export const envialoSimpleContactCreateSchema = z.object({
  email: z.string().trim().email('El email del contacto no es válido'),
  listId: z.string().trim().optional().or(z.literal('')),
});

/**
 * @summary Create a campaign (Reteia Mailing). mailListsIds arrives as a
 * single value or an array from repeated checkbox fields. Optional sender
 * fields mirror the flat provider form: fromAlias requires fromEmail.
 */
export const envialoSimpleCampaignCreateSchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la campaña es obligatorio').max(120, 'El nombre de la campaña es demasiado largo'),
  subject: z.string().trim().min(1, 'El asunto del email es obligatorio').max(150, 'El asunto del email es demasiado largo'),
  previewText: z.string().trim().max(200, 'El texto de vista previa es demasiado largo').optional().or(z.literal('')),
  fromAlias: z.string().trim().max(100, 'El alias del remitente es demasiado largo').optional().or(z.literal('')),
  fromEmail: z.string().trim().email('El email remitente no es válido').optional().or(z.literal('')),
  replyEmail: z.string().trim().email('El email de respuesta no es válido').optional().or(z.literal('')),
  mailListsIds: z.union([z.string(), z.array(z.string())]).optional()
    .transform((v) => {
      const arr = Array.isArray(v) ? v : (v ? [v] : []);
      return arr.map((s) => String(s).trim()).filter(Boolean);
    })
    .refine((arr) => arr.length >= 1, 'Seleccioná al menos una lista de destinatarios'),
  content: z.string().min(1, 'El contenido HTML de la campaña es obligatorio'),
  trackLinkClicks: z.union([z.boolean(), z.string()]).transform((v) =>
    v === true || v === 'true' || v === 'on'
  ).optional().default(true),
}).superRefine((data, ctx) => {
  if (data.fromAlias && !data.fromEmail) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fromEmail'], message: 'Si indicás un alias de remitente, tenés que indicar el email remitente' });
  }
});

/**
 * @summary Send a campaign (Reteia Mailing): immediately or scheduled.
 */
export const envialoSimpleCampaignSendSchema = z.object({
  id: z.string().trim().min(1, 'Falta el identificador de la campaña'),
  mode: z.enum(['now', 'scheduled'], { error: () => 'El modo de envío no es válido' }),
  sendDate: z.string().trim().optional().or(z.literal('')),
}).superRefine((data, ctx) => {
  if (data.mode === 'scheduled' && !data.sendDate) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sendDate'], message: 'Indicá la fecha y hora de envío para el modo programado' });
  }
});

/**
 * @summary Check the send status of a campaign (Reteia Mailing).
 */
export const envialoSimpleCampaignStatusSchema = z.object({
  id: z.string().trim().min(1, 'Falta el identificador de la campaña'),
});

/**
 * @summary Generic "ids[]" batch schema (Reteia Mailing): repeated checkbox
 * fields arrive as an array with parseBody({all:true}) or as a single string.
 */
const idsArrayField = z.union([z.string(), z.array(z.string())]).transform((v) => {
  const arr = Array.isArray(v) ? v : (v ? [v] : []);
  return arr.map((s) => String(s).trim()).filter(Boolean);
});

export const envialoSimpleIdsSchema = z.object({
  ids: idsArrayField
    .refine((arr) => arr.length >= 1, 'Seleccioná al menos un elemento')
    .refine((arr) => arr.length <= 100, 'Se pueden procesar hasta 100 elementos por vez'),
});

/**
 * @summary Rename a contact list (Reteia Mailing). The provider rejects names
 * with special characters.
 */
export const envialoSimpleListEditSchema = z.object({
  id: z.string().trim().min(1, 'Falta el identificador de la lista'),
  name: z.string().trim().min(1, 'El nombre de la lista es obligatorio')
    .max(100, 'El nombre de la lista es demasiado largo')
    .regex(/^[^<>"'/\\]+$/, 'El nombre de la lista no admite caracteres especiales (<>"\'/\\)'),
});

/**
 * @summary Edit a contact (Reteia Mailing): id plus at least one optional field.
 */
export const envialoSimpleContactEditSchema = z.object({
  id: z.string().trim().min(1, 'Falta el identificador del contacto'),
  email: z.string().trim().email('El email del contacto no es válido').optional().or(z.literal('')),
  name: z.string().trim().max(100, 'El nombre del contacto es demasiado largo').optional().or(z.literal('')),
  lastName: z.string().trim().max(100, 'El apellido del contacto es demasiado largo').optional().or(z.literal('')),
}).superRefine((data, ctx) => {
  if (!data.email && !data.name && !data.lastName) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['email'], message: 'Indicá al menos un campo para actualizar' });
  }
});

/**
 * @summary Unsubscribe contacts from a list (Reteia Mailing): contactsIds[]
 * plus the list they belong to.
 */
export const envialoSimpleContactUnsubscribeSchema = z.object({
  contactsIds: idsArrayField.refine((arr) => arr.length >= 1, 'Seleccioná al menos un contacto'),
  listId: z.string().trim().min(1, 'Falta el identificador de la lista'),
});

/**
 * @summary Edit a campaign (Reteia Mailing): same fields as create plus id.
 * Only Draft or Stopped campaigns can be edited (a Stopped one goes back to
 * Draft after the edit).
 */
export const envialoSimpleCampaignEditSchema = z.intersection(
  z.object({ id: z.string().trim().min(1, 'Falta el identificador de la campaña') }),
  envialoSimpleCampaignCreateSchema,
);

/**
 * @summary Documented mailing webhook event types (Reteia Mailing inbound).
 */
export const MAILING_WEBHOOK_TYPES = ['campaign_read', 'campaign_sent', 'campaign_click', 'member_subscribe', 'member_unsubscribe'] as const;

/**
 * @summary Documented unsubscribe reasons (Reteia Mailing inbound).
 */
export const MAILING_WEBHOOK_REASONS = ['delete', 'alreadyUnsubscribed', 'irrelevant', 'neverSignUp', 'other', 'spam', 'tooOften'] as const;

/**
 * @summary Inbound mailing webhook payload (Reteia Mailing). Validated with
 * safeParse on the raw JSON body of POST /webhooks/mailing.
 */
export const mailingWebhookSchema = z.object({
  id: z.string().min(1),
  type: z.enum(MAILING_WEBHOOK_TYPES),
  email: z.string().email().optional(),
  ts_event: z.coerce.number(),
  campaign_id: z.union([z.string(), z.number()]).optional(),
  campaign_name: z.string().max(300).optional(),
  campaign_url: z.string().max(500).optional(),
  list_ids: z.array(z.union([z.string(), z.number()])).optional(),
  reason: z.enum(MAILING_WEBHOOK_REASONS).optional(),
});

/**
 * @summary Parse and validate a raw form body against a Zod schema.
 *
 * @param body - Object parsed from form data.
 * @param schema - Zod schema to validate against.
 * @returns Object with either parsed data or a list of field-level errors.
 * @example
 * const result = parseFormBody(body, loginSchema);
 * if (!result.success) return c.json({ errors: result.errors }, 400);
 */
export function parseFormBody<T extends z.ZodTypeAny>(body: Record<string, unknown>, schema: T): { success: true; data: z.infer<T> } | { success: false; errors: string[] } {
  const result = schema.safeParse(body);
  if (!result.success) {
    return { success: false, errors: result.error.issues.map((e) => `${e.path.join('.')}: ${e.message}`) };
  }
  return { success: true, data: result.data };
}

// --------------------------------------------------------------------------
// SSRF prevention
// --------------------------------------------------------------------------

// IPv4 ranges that should never be reachable from server-side HTTP requests.
const PRIVATE_IPV4_PATTERNS = [
  /^127\./,
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[01])\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
];

// IPv6 ranges that should never be reachable from server-side HTTP requests.
const PRIVATE_IPV6_PATTERNS = [
  /^::1$/i,
  /^fc00:/i,
  /^fe80:/i,
];

/**
 * @summary Check whether a hostname or IP belongs to a private/reserved range.
 *
 * @param ip - Hostname or IP string.
 * @returns True when the address is localhost or a private network range.
 */
function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === 'localhost' || lower === '0.0.0.0' || lower === '[::1]' || lower === '[::]') return true;
  if (PRIVATE_IPV4_PATTERNS.some((p) => p.test(lower))) return true;
  if (PRIVATE_IPV6_PATTERNS.some((p) => p.test(lower))) return true;
  return false;
}

/**
 * @summary Check whether a URL is safe to request (SSRF prevention).
 *
 * Only enforces private-IP blocking in production unless ALLOW_PRIVATE_IPS is
 * set. Validates the protocol, rejects literal private IPs and resolves hostnames
 * to confirm the resulting IP is not private.
 *
 * @param url - URL to validate.
 * @returns Promise resolving to true when the URL is allowed.
 * @example
 * if (!(await isUrlAllowed(untrustedUrl))) return c.json({ error: 'URL not allowed' }, 400);
 */
export async function isUrlAllowed(url: string): Promise<boolean> {
  // Only block private IPs in production unless explicitly allowed.
  if (process.env.NODE_ENV !== 'production') return true;
  if (process.env.ALLOW_PRIVATE_IPS === 'true') return true;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isPrivateIp(hostname)) return false;

  // Literal IP: validate directly.
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || /^[0-9a-f:]+$/i.test(hostname)) {
    return !isPrivateIp(hostname);
  }

  // Hostname: resolve and validate the resulting IP.
  try {
    const { address } = await dnsLookup(hostname);
    if (isPrivateIp(address)) return false;
  } catch {
    // Unresolvable hosts are allowed; they may be internal non-DNS services.
    return true;
  }

  return true;
}

/**
 * @summary Return an error message if a URL is not allowed, else undefined.
 *
 * @param url - URL to validate.
 * @returns Error message string, or undefined when the URL is allowed.
 */
export async function assertUrlAllowed(url: string): Promise<string | undefined> {
  const allowed = await isUrlAllowed(url);
  if (!allowed) return 'URL no permitida: dirección privada, localhost o protocolo inválido.';
  return undefined;
}

// --------------------------------------------------------------------------
// Common password list
// --------------------------------------------------------------------------

// Small in-memory denylist of trivial passwords; used as a lightweight guard
// before accepting a new password.
const COMMON_PASSWORDS = new Set([
  'password',
  'password123!',
  'password123',
  '123456',
  '123456789',
  'qwerty',
  'qwerty123',
  'admin',
  'admin123',
  'admin123!',
  'letmein',
  'welcome',
  'welcome123!',
  'monkey',
  'dragon',
  'master',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'iloveyou',
  'trustno1',
  'abc123',
  '111111',
  '12345678',
  '1234567890',
  '123123',
  '000000',
  'empresa',
  'empresa2024',
  'empresa2025',
  'empresa2026',
]);

/**
 * @summary Check whether a password appears in a common-password list.
 *
 * Comparison is case-insensitive and also checks the password with symbols
 * stripped, catching trivial variants such as 'Password123!'.
 *
 * @param password - Plaintext password to evaluate.
 * @returns True when the password is too common to be safe.
 */
export function isCommonPassword(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return true;
  if (COMMON_PASSWORDS.has(lower.replace(/[^a-z0-9]/g, ''))) return true;
  return false;
}
