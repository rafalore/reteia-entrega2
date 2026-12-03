/**
 * @file iprate.ts
 * @brief Per-IP sliding-window rate limit for the public endpoints (CW-147).
 *
 * @description
 * The per-session limit (sessions.ts) is bypassable: the session id arrives
 * in the `x-session-id` header, so an attacker can rotate ids freely. This
 * module is the backstop: a sliding-window counter per client IP, applied
 * to `/api/chat` and `/api/leads` before any expensive work.
 *
 * The client IP is resolved from `X-Real-IP` first, then the first
 * `X-Forwarded-For` entry, then the socket address. This is safe only
 * because the deployed topology routes every request through the nginx
 * gateway, which OVERWRITES both headers with the real client address
 * (`proxy_set_header X-Real-IP $remote_addr`). Do not expose the service
 * directly to clients without such a proxy (see
 * panel/docs/man-pages/assistant-deploy.md).
 *
 * Related files:
 *   - `server.ts`: wires admitIp() into the public routes.
 *   - `config.ts`: `ASSISTANT_IP_RATE_LIMIT_*` settings.
 */

import { config } from './config';

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

/**
 * Resolve the client IP from proxy headers (trusted — set by the gateway)
 * with the socket address as fallback. The headers are honored ONLY when the
 * request arrived over a loopback socket (the nginx gateway) or carries no
 * socket info at all (tests): a direct non-loopback peer controls its own
 * headers, so its socket address is the real client IP and header-supplied
 * "IPs" are ignored (anti-spoofing). Never returns an empty string so a
 * request without any identity still lands in a single shared bucket.
 */
export function clientIpFromRequest(headers: {
  xRealIp?: string | undefined;
  xForwardedFor?: string | undefined;
  socketIp?: string | undefined;
}): string {
  const socketIp = (headers.socketIp || '').trim();
  if (!socketIp || socketIp === '127.0.0.1' || socketIp === '::1' || socketIp === '::ffff:127.0.0.1') {
    const xRealIp = (headers.xRealIp || '').trim();
    if (xRealIp) return xRealIp;
    const firstForwarded = (headers.xForwardedFor || '').split(',')[0]?.trim() || '';
    if (firstForwarded) return firstForwarded;
  }
  return socketIp || 'unknown';
}

export interface IpAdmitResult {
  ok: boolean;
  retryAfterSec?: number;
  error?: string;
}

/** Sliding-window per-IP rate limit over config.ipRateLimitWindowMs. */
export function admitIp(bucketKey: string, now = Date.now()): IpAdmitResult {
  const count = config.ipRateLimitCount;
  const windowMs = config.ipRateLimitWindowMs;
  let bucket = buckets.get(bucketKey);
  if (!bucket) {
    bucket = { timestamps: [] };
    buckets.set(bucketKey, bucket);
  }
  const cutoff = now - windowMs;
  while (bucket.timestamps.length > 0 && bucket.timestamps[0] <= cutoff) {
    bucket.timestamps.shift();
  }
  if (bucket.timestamps.length >= count) {
    const oldest = bucket.timestamps[0];
    const retry = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return {
      ok: false,
      error: `rate_limited: max ${count} requests por ${Math.round(windowMs / 1000)}s desde una misma IP`,
      retryAfterSec: retry,
    };
  }
  bucket.timestamps.push(now);
  return { ok: true };
}

/** Exposed for tests only. */
export function __resetIpBucketsForTest(): void {
  buckets.clear();
}
