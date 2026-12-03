/**
 * @file egress.ts
 * @brief SSRF / egress guard for every outbound fetch of the assistant (CW-162).
 *
 * @description
 * The crawler, the admin "add URL" document feeder and the scheduled source
 * reindex all fetch attacker-influenceable URLs (admin-supplied entry URLs,
 * followed links, redirects). Without a guard, http://169.254.169.254/ (cloud
 * metadata), http://127.0.0.1:11435/ (the local ollama router) or any
 * 192.168.x.x management interface would be reachable through the index
 * pipeline — a classic SSRF. Redirects must be re-validated too, otherwise a
 * public URL that 302s into the internal network bypasses the check
 * (open-redirect → SSRF).
 *
 * Controls:
 *   - `assertFetchableUrl()`: parses the URL (http/https only, no embedded
 *     credentials), classifies IP literals directly and resolves hostnames
 *     with `dns.lookup` (ALL answers — including multi-homed rebinding cases
 *     — must be public). Rejects loopback, unspecified, RFC1918, link-local
 *     (169.254/16 incl. the cloud metadata address, fe80::/10) and ULA
 *     (fc00::/7). Errors are generic: the internal address is never
 *     reflected back to the caller. 80/20 anti-DNS-rebinding: validation at
 *     fetch time, no socket-level IP pinning.
 *   - `fetchGuarded()`: assert + fetch with `redirect: 'manual'`; every 3xx
 *     Location is resolved and re-validated recursively (max 5 hops). 10s
 *     timeout via AbortSignal.timeout unless the caller passes its own
 *     signal.
 *
 * Test seams: `__setEgressForTest` swaps the fetch fn and/or the DNS lookup
 * (documents.ts wires its own fetch seam through this).
 *
 * Related files:
 *   - `crawler.ts`: defaultFetcher goes through fetchGuarded.
 *   - `documents.ts`: fetchWebPage (admin add-url) goes through fetchGuarded.
 */

import { isIP } from 'node:net';
import dns from 'node:dns';

/** Default per-request timeout when the caller does not pass a signal. */
const FETCH_TIMEOUT_MS = 10_000;
/** Maximum redirect hops before giving up (each hop is re-validated). */
const MAX_REDIRECT_HOPS = 5;

/** Generic, client-safe error for a blocked/invalid egress destination. */
export class EgressError extends Error {
  readonly status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.name = 'EgressError';
    this.status = status;
  }
}

/* ------------------------------------------------------------------ */
/* IP classification (pure, exported for tests)                        */
/* ------------------------------------------------------------------ */

/** True when the address is a routable public unicast address. */
export function isPublicIp(ip: string): boolean {
  const trimmed = ip.trim();
  const family = isIP(trimmed);
  if (family === 4) return isPublicIpv4(trimmed);
  if (family === 6) return isPublicIpv6(trimmed);
  return false;
}

function isPublicIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return false;
  const [a, b] = parts;
  if (a === 0) return false;      // 0.0.0.0/8 (unspecified + this-network)
  if (a === 10) return false;     // 10/8 private
  if (a === 127) return false;    // 127/8 loopback
  if (a === 169 && b === 254) return false; // 169.254/16 link-local (cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return false; // 172.16/12 private
  if (a === 192 && b === 168) return false; // 192.168/16 private
  return true;
}

function isPublicIpv6(ip: string): boolean {
  let s = ip.toLowerCase();
  // IPv4-mapped / IPv4-translated forms (::ffff:a.b.c.d, ::a.b.c.d):
  // classify the embedded IPv4 part.
  if (s.includes('.')) {
    const v4 = s.slice(s.lastIndexOf(':') + 1);
    return isPublicIpv4(v4);
  }
  // Expand '::' so the first group is directly readable.
  if (s.includes('::')) {
    const [leftRaw, rightRaw] = s.split('::');
    const left = leftRaw ? leftRaw.split(':') : [];
    const right = rightRaw ? rightRaw.split(':') : [];
    const missing = 8 - left.length - right.length;
    if (missing < 1) return false;
    s = [...left, ...new Array(missing).fill('0'), ...right].join(':');
  }
  const first = parseInt(s.split(':')[0] || '0', 16);
  if (Number.isNaN(first)) return false;
  if (first === 0) return false;                        // :: (unspecified), ::1 (loopback)
  if ((first & 0xffc0) === 0xfe80) return false;        // fe80::/10 link-local
  if ((first & 0xfe00) === 0xfc00) return false;        // fc00::/7 ULA
  return true;
}

/* ------------------------------------------------------------------ */
/* Test seams                                                          */
/* ------------------------------------------------------------------ */

type LookupFn = (hostname: string) => Promise<{ address: string; family: number }[]>;

let fetchFn: typeof fetch = fetch;
// dns.lookup with { all: true } — wrapped to a fixed signature for testability.
let lookupFn: LookupFn = async (hostname) => {
  const addresses = await dns.promises.lookup(hostname, { all: true });
  return addresses;
};

/** __setEgressForTest - Swap the fetch fn and/or DNS lookup (tests only). */
export function __setEgressForTest(opts?: { fetchFn?: typeof fetch; lookupFn?: LookupFn }): void {
  fetchFn = opts?.fetchFn || fetch;
  lookupFn =
    opts?.lookupFn ||
    (async (hostname) => dns.promises.lookup(hostname, { all: true }));
}

/* ------------------------------------------------------------------ */
/* URL validation + guarded fetch                                      */
/* ------------------------------------------------------------------ */

/**
 * assertFetchableUrl - Validate an outbound URL against the egress policy.
 * Async because hostnames are resolved (DNS-rebinding check at fetch time).
 * Returns the parsed URL when every resolved address is public.
 * Throws EgressError with a generic message (never reflects the address).
 */
export async function assertFetchableUrl(rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new EgressError('URL inválida.', 400);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new EgressError('Solo URLs http/https.', 400);
  }
  if (url.username || url.password) {
    throw new EgressError('La URL no puede incluir credenciales embebidas.', 400);
  }
  const host = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
  if (isIP(host)) {
    if (!isPublicIp(host)) throw new EgressError('La URL apunta a un destino no permitido.');
    return url;
  }
  let addresses: { address: string; family: number }[];
  try {
    addresses = await lookupFn(host);
  } catch {
    throw new EgressError('El destino de la URL no resuelve.');
  }
  if (!addresses.length || addresses.every((a) => !isPublicIp(a.address))) {
    throw new EgressError('La URL apunta a un destino no permitido.');
  }
  return url;
}

/**
 * fetchGuarded - fetch() through the egress guard. Redirects are followed
 * manually (max 5 hops) and every hop is re-validated before the next
 * request, so a public URL cannot redirect into the internal network.
 */
export async function fetchGuarded(url: string, init: RequestInit = {}, hop = 0): Promise<Response> {
  const target = await assertFetchableUrl(url);
  const response = await fetchFn(target.toString(), {
    ...init,
    redirect: 'manual',
    signal: init.signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (response.status >= 300 && response.status < 400) {
    if (hop >= MAX_REDIRECT_HOPS) {
      throw new EgressError('Demasiados redirects.', 400);
    }
    const location = response.headers.get('location');
    if (!location) return response;
    const next = new URL(location, target);
    return fetchGuarded(next.toString(), init, hop + 1);
  }
  return response;
}
