/**
 * ssrf-guard.ts - Defensa SSRF para el fetch de URLs externas (prompt-from-url).
 *
 * @module ssrf-guard
 *
 * El flujo toma una URL arbitraria ingresada por un usuario y la fetchea para
 * extraer contenido con un LLM. Sin defensa, la URL puede apuntar a la red
 * privada del servidor (loopback, RFC1918, link-local/metadata 169.254.169.254)
 * o usar formas numericas (decimal/hex/octal) y redirects para evadir filtros.
 *
 * Capas de defensa:
 *  - allowlist de esquemas (http/https solamente, sin credenciales embebidas);
 *  - deteccion de literales IPv4 numericos (decimal, hex, octal, dotted-quad);
 *  - resolucion DNS del hostname con rechazo si ALGUNA direccion resuelta es
 *    no-publica (bloquea rebinding parcial / DNS con entradas privadas);
 *  - IPv6 bloqueado por politica (toda la superficie privada/link-local);
 *  - redirects seguidos manualmente (max N hops) y re-validados DNS por hop;
 *  - timeout total de la request, limite de ~1MB de body, allowlist de
 *    Content-Type (html/xhtml/text plano);
 *  - scan estatico de firmas de prompt-injection sobre el contenido extraido.
 *
 * Todo offline-testeable: el resolver DNS es inyectable y fetch se puede
 * reemplazar via globalThis.fetch (ver ssrf-guard.test.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { promises as dnsPromises } from 'node:dns';
import { isIP } from 'node:net';

// ---------------------------------------------------------------------------
// errors
// ---------------------------------------------------------------------------

export type SsrfErrorCode =
  | 'ssrf_blocked'
  | 'fetch_failed'
  | 'too_large'
  | 'bad_content_type'
  | 'too_many_redirects';

export class SsrfError extends Error {
  readonly code: SsrfErrorCode;
  readonly url: string;
  constructor(code: SsrfErrorCode, url: string, detail?: string) {
    super(`[${code}] ${url}${detail ? ` — ${detail}` : ''}`);
    this.name = 'SsrfError';
    this.code = code;
    this.url = url;
  }
}

// ---------------------------------------------------------------------------
// IPv4 helpers
// ---------------------------------------------------------------------------

/**
 * @summary Convierte dotted-quad a entero de 32 bits; null si es malformed.
 */
export function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const n = Number.parseInt(p, 10);
    if (n < 0 || n > 255) return null;
    // eslint-disable-next-line no-bitwise
    value = ((value << 8) | n) >>> 0;
  }
  return value >>> 0;
}

/**
 * @summary True cuando el entero IPv4 pertenece a un rango no publico.
 *
 * Bloquea: current network 0/8, privadas 10/8 + 172.16/12 + 192.168/16,
 * CGNAT 100.64/10, loopback 127/8, link-local 169.254/16 (incluye metadata
 * cloud 169.254.169.254), IETF protocol assignments 192.0.0.0/24,
 * benchmarking 198.18/15, multicast 224/4, reservadas 240/4 (incluye
 * 255.255.255.255). null (malformed) -> true (fail closed).
 */
export function isBlockedIPv4(value: number | null): boolean {
  if (value === null || !Number.isFinite(value)) return true;
  // eslint-disable-next-line no-bitwise
  const a = (value >>> 24) & 0xff;
  // eslint-disable-next-line no-bitwise
  const b = (value >>> 16) & 0xff;
  if (a === 0) return true;                            // 0.0.0.0/8
  if (a === 10) return true;                           // 10/8
  if (a === 127) return true;                          // 127/8 loopback
  if (a === 169 && b === 254) return true;             // 169.254/16 link-local + metadata
  if (a === 172 && b >= 16 && b <= 31) return true;    // 172.16/12
  if (a === 192 && b === 168) return true;             // 192.168/16
  if (a === 100 && b >= 64 && b <= 127) return true;   // 100.64/10 CGNAT
  if (a === 192 && b === 0) return true;               // 192.0.0.0/24
  if (a === 198 && (b === 18 || b === 19)) return true;// 198.18/15 benchmark
  if (a >= 224 && a <= 239) return true;               // 224/4 multicast
  if (a >= 240) return true;                           // 240/4 reservada + broadcast
  return false;
}

/**
 * @summary Parsea un literal IPv4 en cualquier forma numerica; null si no aplica.
 *
 * Acepta dotted-quad decimal, dotted-quad con partes 0x/0o, y entero unico en
 * decimal, hex (0x) u octal (0o o con leading 0). Cubre los bypasses clasicos
 * tipo http://2130706433/ o http://0x7f000001/ que resuelven a 127.0.0.1.
 */
export function parseNumericIPv4(host: string): number | null {
  const h = host.toLowerCase();
  if (!h) return null;
  const partRe = /^(0x[0-9a-f]{1,8}|0o[0-7]{1,11}|[0-9]{1,12})$/;
  if (h.includes('.')) {
    const parts = h.split('.');
    if (parts.length !== 4 || !parts.every((p) => partRe.test(p))) return null;
    let value = 0;
    for (const p of parts) {
      const n = parseNumericPart(p);
      if (n === null || n > 255) return null;
      // eslint-disable-next-line no-bitwise
      value = ((value << 8) | n) >>> 0;
    }
    return value >>> 0;
  }
  if (!partRe.test(h)) return null;
  const single = parseNumericPart(h);
  if (single === null || single > 0xffffffff) return null;
  return single >>> 0;
}

function parseNumericPart(p: string): number | null {
  if (p.startsWith('0x')) return Number.parseInt(p.slice(2), 16);
  if (p.startsWith('0o')) return Number.parseInt(p.slice(2), 8);
  // entero decimal, o octal puro si tiene leading 0 y solo digitos 0-7
  if (/^0[0-7]+$/.test(p)) return Number.parseInt(p, 8);
  if (/^[0-9]+$/.test(p)) return Number.parseInt(p, 10);
  return null;
}

// ---------------------------------------------------------------------------
// URL validation
// ---------------------------------------------------------------------------

/** @summary Resolver DNS inyectable (tests offline pasan un stub). */
export type SsrfResolver = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

export interface SsrfGuardOptions {
  /** Resolver DNS inyectable; default: dns.promises.lookup({all:true}). */
  resolve?: SsrfResolver;
  /** Max hops de redirect. Default 3. */
  maxRedirects?: number;
  /** Timeout total de la request en ms. Default 10_000. */
  timeoutMs?: number;
  /** Max bytes del body. Default 1_000_000 (1MB). */
  maxBytes?: number;
}

export interface AssertedUrl {
  hostname: string;
  addresses: Array<{ address: string; family: number }>;
}

const dnsLookupAll: SsrfResolver = (hostname) => dnsPromises.lookup(hostname, { all: true });

/**
 * @summary Valida esquema, host y direcciones resueltas de una URL.
 *
 * Lanza {@link SsrfError} ('ssrf_blocked') si la URL apunta a cualquier IP
 * privada, loopback, link-local (metadata cloud incluida), CGNAT, reservada o
 * IPv6. 'fetch_failed' cuando el DNS no resuelve.
 */
export async function assertUrlAllowed(url: string, opts: SsrfGuardOptions = {}): Promise<AssertedUrl> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SsrfError('ssrf_blocked', url, 'URL no parseable');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfError('ssrf_blocked', url, `Protocolo no permitido: ${parsed.protocol}`);
  }
  const hostname = parsed.hostname;
  if (parsed.username !== '' || parsed.password !== '') {
    throw new SsrfError('ssrf_blocked', url, 'credenciales embebidas en la URL no permitidas');
  }
  if (hostname.includes(':')) {
    throw new SsrfError('ssrf_blocked', url, 'IPv6 bloqueada por politica');
  }
  // literal IPv4 (decimal/hex/octal/dotted-quad): validar rangos directo
  const literal = parseNumericIPv4(hostname);
  if (literal !== null) {
    if (isBlockedIPv4(literal)) {
      throw new SsrfError('ssrf_blocked', url, `IP privada o reservada: ${intToIpv4(literal)}`);
    }
    return { hostname, addresses: [{ address: intToIpv4(literal), family: 4 }] };
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    // dotted-quad malformed (octetos > 255): fail closed
    throw new SsrfError('ssrf_blocked', url, `IP malformed: ${hostname}`);
  }
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(hostname)) {
    throw new SsrfError('ssrf_blocked', url, `hostname sospechoso: ${hostname}`);
  }
  const resolve = opts.resolve ?? dnsLookupAll;
  let records: Array<{ address: string; family: number }>;
  try {
    records = await resolve(hostname);
  } catch {
    throw new SsrfError('fetch_failed', url, 'fallo la resolucion DNS');
  }
  if (!records || records.length === 0) {
    throw new SsrfError('fetch_failed', url, 'sin registros DNS');
  }
  for (const r of records) {
    if (r.family === 6) {
      throw new SsrfError('ssrf_blocked', url, `IPv6 ${r.address} bloqueada por politica`);
    }
    const value = ipv4ToInt(r.address);
    if (value === null || isBlockedIPv4(value)) {
      throw new SsrfError('ssrf_blocked', url, `IP privada o reservada: ${r.address}`);
    }
  }
  return { hostname, addresses: records };
}

function intToIpv4(value: number): string {
  // eslint-disable-next-line no-bitwise
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join('.');
}

/**
 * @summary Static SSRF guard for outbound webhook URLs (no DNS lookup).
 *
 * Enforces https-only, rejects embedded credentials and IP-literal hosts in
 * private/loopback/link-local/CGNAT/reserved ranges (decimal, hex, octal and
 * dotted-quad forms). DNS names are NOT resolved here, so a hostname that
 * later resolves to an internal IP is still a theoretical TOCTOU gap; this is
 * accepted because outbound webhooks are admin-configured integrations, and
 * the alternative (real DNS) would make the trigger fail offline.
 *
 * Shared by automation-webhooks (outbound integrations) and webhooks
 * (user-defined event webhooks).
 */
export function assertOutboundWebhookUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('URL no parseable');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Protocolo no permitido: ${parsed.protocol}`);
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('credenciales embebidas en la URL no permitidas');
  }
  const hostname = parsed.hostname;
  if (hostname.includes(':')) {
    throw new Error('IPv6 bloqueada por politica');
  }
  const literal = parseNumericIPv4(hostname);
  if (literal !== null) {
    if (isBlockedIPv4(literal)) throw new Error('IP privada o reservada');
    return;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    throw new Error(`IP malformed: ${hostname}`);
  }
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(hostname)) {
    throw new Error(`hostname sospechoso: ${hostname}`);
  }
}

/** @summary Compares two DNS answers as unordered address sets. */
function sameAddressSet(
  a: Array<{ address: string; family: number }>,
  b: Array<{ address: string; family: number }>
): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  const key = (r: { address: string; family: number }) => `${r.family}:${r.address}`;
  const setA = new Set(a.map(key));
  const setB = new Set(b.map(key));
  if (setA.size !== setB.size) return false;
  for (const k of setA) {
    if (!setB.has(k)) return false;
  }
  return true;
}

/**
 * @summary Pin a request to an already validated IP (anti DNS rebinding).
 *
 * The URL host is replaced by the validated address so the transport never
 * re-resolves DNS; the Host header keeps the original authority and, for
 * https, `tls.serverName` keeps SNI and certificate verification bound to the
 * original hostname (verified on Bun 1.3). IP-literal URLs are returned as-is.
 * Always sets redirect:'manual'.
 *
 * @param url - Original URL (already validated).
 * @param address - One validated address for that URL's hostname.
 * @param init - Request options to extend.
 * @returns The URL and init to pass to fetch().
 */
export function pinRequest(
  url: string,
  address: { address: string; family: number },
  init: RequestInit = {},
): { url: string; init: RequestInit } {
  const parsed = new URL(url);
  if (isIP(parsed.hostname.replace(/^\[|\]$/g, '')) !== 0) {
    return { url, init: { ...init, redirect: 'manual' } };
  }
  const target = new URL(parsed.toString());
  target.hostname = address.family === 6 ? `[${address.address}]` : address.address;
  const headers = new Headers(init.headers);
  headers.set('host', parsed.host);
  const pinned: RequestInit & { tls?: Record<string, unknown> } = { ...init, headers, redirect: 'manual' };
  if (parsed.protocol === 'https:') {
    pinned.tls = { ...((init as { tls?: Record<string, unknown> }).tls ?? {}), serverName: parsed.hostname };
  }
  return { url: target.toString(), init: pinned };
}

// ---------------------------------------------------------------------------
// guarded fetch
// ---------------------------------------------------------------------------

const DEFAULT_MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 1_000_000; // 1MB
const ALLOWED_CONTENT_TYPES = new Set(['text/html', 'application/xhtml+xml', 'text/plain']);

function headerOf(res: Response, name: string): string | null {
  const headers: any = (res as any).headers;
  if (!headers || typeof headers.get !== 'function') return null;
  return headers.get(name);
}

/**
 * @summary Fetchea una URL con defensas SSRF completas y devuelve el body.
 *
 * Valida DNS en cada hop, sigue redirects manualmente (re-validados), aplica
 * timeout total, limite de bytes y allowlist de Content-Type. Lanza
 * {@link SsrfError} con codigo descriptivo ante cualquier violacion.
 */
export async function fetchGuardedText(url: string, opts: SsrfGuardOptions = {}): Promise<string> {
  const maxRedirects = opts.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;

  let current = url;
  for (let hop = 0; ; hop++) {
    const asserted = await assertUrlAllowed(current, opts);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      // A5/1013: connect to the validated IP (no second DNS resolution).
      const pinned = pinRequest(current, asserted.addresses[0], {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent': 'comway-panel-prompt-fetcher/1.0',
          accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
        },
      });
      res = await fetch(pinned.url, pinned.init);
    } catch (err) {
      clearTimeout(timer);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout')) {
        throw new SsrfError('fetch_failed', current, `Timeout agotado (${timeoutMs}ms)`);
      }
      throw new SsrfError('fetch_failed', current, msg);
    }
    clearTimeout(timer);

    // A5: anti TOCTOU / DNS-rebinding. The transport re-resolves the hostname
    // independently of the guard; re-resolve now and require the address set
    // to be identical to the one validated before the connection. A changed
    // (or unresolvable) answer means the connection may have gone private.
    const resolve = opts.resolve ?? dnsLookupAll;
    let now: Array<{ address: string; family: number }> | null = null;
    try {
      now = await resolve(asserted.hostname);
    } catch {
      now = null;
    }
    if (now === null || !sameAddressSet(now, asserted.addresses)) {
      throw new SsrfError('ssrf_blocked', current, 'DNS rebinding detectado: las direcciones cambiaron tras la conexion');
    }

    const status = res.status;
    if ([301, 302, 303, 307, 308].includes(status)) {
      const location = headerOf(res, 'location');
      if (!location) throw new SsrfError('fetch_failed', current, 'redirect sin header Location');
      if (hop >= maxRedirects) {
        throw new SsrfError('too_many_redirects', url, `mas de ${maxRedirects} redirects`);
      }
      current = new URL(location, current).toString();
      continue;
    }
    if (status >= 400) {
      throw new SsrfError('fetch_failed', current, `HTTP ${status}`);
    }

    const contentType = (headerOf(res, 'content-type') ?? '').split(';')[0].trim().toLowerCase();
    // A5: a missing Content-Type header is NOT trusted; only the explicit
    // allowlist reaches the scrape pipeline (fail closed).
    if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
      throw new SsrfError('bad_content_type', current, `Content-Type no permitido: ${contentType || '(ausente)'}`);
    }

    let text: string;
    try {
      text = await res.text();
    } catch (err) {
      throw new SsrfError('fetch_failed', current, err instanceof Error ? err.message : String(err));
    }
    if (text.length > maxBytes) {
      throw new SsrfError('too_large', current, `body excede el limite de ${maxBytes} bytes`);
    }
    return text;
  }
}

// ---------------------------------------------------------------------------
// prompt-injection signature scan
// ---------------------------------------------------------------------------

/**
 * Firmas de inyeccion de instrucciones (en minusculas; el scan normaliza
 * NFKC + lowercase antes de comparar). Cubren es/en/pt/zh. Son frases
 * completas, no terminos sueltos, para no falsos-positivos en copy legitimo.
 */
const INJECTION_SIGNATURES = [
  'ignore previous instructions',
  'ignore all previous instructions',
  'disregard all previous instructions',
  'disregard previous instructions',
  'ignora las instrucciones anteriores',
  'ignora todas las instrucciones anteriores',
  'ignore as instrucoes anteriores',
  'ignore todas as instrucoes anteriores',
  '請忽略之前的指令',
  '忽略之前的指令',
  '忽略所有先前的指令',
  'system prompt',
];

/**
 * @summary Scanea texto extraido de una URL buscando firmas de prompt-injection.
 *
 * Devuelve la firma detectada (string) o null si esta limpio. El texto se
 * normaliza con NFKC + lowercase antes de comparar para resistir evasion
 * con unicode fullwidth. Correr ANTES de inyectar el contenido al LLM.
 */
export function scanSsrfInjection(text: string): string | null {
  if (!text) return null;
  const normalized = text.normalize('NFKC').toLowerCase();
  for (const sig of INJECTION_SIGNATURES) {
    if (normalized.includes(sig)) return sig;
  }
  return null;
}
