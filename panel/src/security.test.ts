/**
 * security.test.ts - Unit tests for client IP parsing
 *
 * Ensures that parseClientIp selects the most trustworthy client address
 * from Cloudflare, proxy, and direct-connection headers while correctly
 * walking trusted proxy lists and CIDR ranges.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { parseClientIp, isUrlAllowed, assertUrlAllowed, isBlockedAddress, pinnedFetch, type UrlResolver } from './security';
import { pinRequest } from './ssrf-guard';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * parseClientIp - Validate client IP extraction and proxy handling.
 *
 * Exercises the header precedence (CF-Connecting-IP, True-Client-IP,
 * X-Forwarded-For, X-Real-IP, direct IP) and verifies that trusted
 * proxies configured as exact IPs or CIDR ranges are skipped.
 */
describe('parseClientIp', () => {
  it('prefiere CF-Connecting-IP sobre cualquier otro header (desde proxy loopback)', () => {
    // Cloudflare's connecting IP takes precedence over every other header
    // when the peer is a trusted same-host reverse proxy.
    const ip = parseClientIp(
      {
        'cf-connecting-ip': '1.2.3.4',
        'true-client-ip': '5.6.7.8',
        'x-forwarded-for': '9.10.11.12',
        'x-real-ip': '13.14.15.16',
      },
      [],
      '127.0.0.1'
    );
    expect(ip).toBe('1.2.3.4');
  });

  it('usa True-Client-IP cuando no hay CF-Connecting-IP', () => {
    // True-Client-IP is the second-most-trusted source when CF is absent.
    const ip = parseClientIp(
      {
        'true-client-ip': '5.6.7.8',
        'x-forwarded-for': '9.10.11.12',
        'x-real-ip': '13.14.15.16',
      },
      [],
      '127.0.0.1'
    );
    expect(ip).toBe('5.6.7.8');
  });

  it('ignora X-Forwarded-For si no hay proxies de confianza configurados', () => {
    // Without trusted proxies we cannot trust X-Forwarded-For; fall back to X-Real-IP.
    const ip = parseClientIp(
      {
        'x-forwarded-for': '9.10.11.12, 13.14.15.16',
        'x-real-ip': '17.18.19.20',
      },
      [],
      '127.0.0.1'
    );
    expect(ip).toBe('17.18.19.20');
  });

  it('parsea X-Forwarded-For de derecha a izquierda saltando proxies de confianza', () => {
    // Walk X-Forwarded-For from right to left, skipping trusted 10.0.0.0/8 addresses.
    const ip = parseClientIp(
      {
        'x-forwarded-for': '203.0.113.5, 198.51.100.10, 10.0.0.1',
      },
      ['10.0.0.0/8'],
      '127.0.0.1'
    );
    expect(ip).toBe('198.51.100.10');
  });

  it('usa X-Real-IP como fallback cuando hay proxies de confianza pero X-Forwarded-For no aporta un IP no confiable', () => {
    // If every X-Forwarded-For address is trusted, fall back to X-Real-IP.
    const ip = parseClientIp(
      {
        'x-forwarded-for': '10.0.0.1, 10.0.0.2',
        'x-real-ip': '192.0.2.1',
      },
      ['10.0.0.0/8'],
      '127.0.0.1'
    );
    expect(ip).toBe('192.0.2.1');
  });

  it('usa la IP directa si no hay headers útiles', () => {
    // Use the transport-level peer address when no useful headers are present.
    const ip = parseClientIp({}, [], '192.0.2.42');
    expect(ip).toBe('192.0.2.42');
  });

  it('devuelve unknown cuando no hay información', () => {
    // No headers and no direct IP means the client address is unknown.
    const ip = parseClientIp({}, []);
    expect(ip).toBe('unknown');
  });

  it('soporta proxies de confianza como IPs exactas', () => {
    // Exact trusted-proxy IPs are skipped just like CIDR ranges.
    const ip = parseClientIp(
      {
        'x-forwarded-for': '198.51.100.5, 203.0.113.1, 172.16.0.5',
      },
      ['172.16.0.5'],
      '172.16.0.5'
    );
    expect(ip).toBe('203.0.113.1');
  });

  it('funciona con CIDR /32', () => {
    // A /32 mask should match a single exact IP address.
    const ip = parseClientIp(
      {
        'x-forwarded-for': '198.51.100.5, 10.0.0.1',
      },
      ['10.0.0.1/32'],
      '10.0.0.1'
    );
    expect(ip).toBe('198.51.100.5');
  });

  it('ignora cf-connecting-ip spoofed por un peer remoto no confiable', () => {
    // A remote client speaking to the app directly cannot forge its IP via
    // proxy headers; the transport peer address wins.
    const ip = parseClientIp({ 'cf-connecting-ip': '1.2.3.4' }, [], '203.0.113.50');
    expect(ip).toBe('203.0.113.50');
  });

  it('ignora x-real-ip spoofed por un peer remoto no confiable', () => {
    const ip = parseClientIp({ 'x-real-ip': '1.2.3.4' }, [], '198.51.100.77');
    expect(ip).toBe('198.51.100.77');
  });

  it('ignora todos los headers cuando el peer es desconocido', () => {
    // Without a known peer there is no way to validate the headers (test
    // environment / app.fetch); fail closed instead of trusting spoofable data.
    const ip = parseClientIp({ 'x-real-ip': '1.2.3.4', 'cf-connecting-ip': '5.6.7.8' }, []);
    expect(ip).toBe('unknown');
  });

  it('confía los headers cuando el peer está en trustedProxies', () => {
    const ip = parseClientIp({ 'x-real-ip': '1.2.3.4' }, ['10.0.0.0/8'], '10.0.0.9');
    expect(ip).toBe('1.2.3.4');
  });
});

// Regression: 1013 HIGH "SSRF via isUrlAllowed bypass" (a) IPv6 literals,
// (d) DNS fail-open, (e) non-production no-op, plus all-records check.
describe('isUrlAllowed SSRF guard (1013 HIGH)', () => {
  const saved = { env: process.env.NODE_ENV, allow: process.env.ALLOW_PRIVATE_IPS };
  const publicDns: UrlResolver = async () => [{ address: '93.184.216.34', family: 4 }];
  const failDns: UrlResolver = async () => { throw new Error('ENOTFOUND'); };
  const noNet: UrlResolver = async (h) => { throw new Error(`unexpected DNS lookup: ${h}`); };

  beforeEach(() => {
    process.env.NODE_ENV = 'development';
    delete process.env.ALLOW_PRIVATE_IPS;
  });
  afterEach(() => {
    process.env.NODE_ENV = saved.env;
    if (saved.allow === undefined) delete process.env.ALLOW_PRIVATE_IPS;
    else process.env.ALLOW_PRIVATE_IPS = saved.allow;
  });

  it.each([
    'http://[::1]/',
    'http://[::]/',
    'http://[0:0:0:0:0:0:0:1]/',
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    'http://[::ffff:a9fe:a9fe]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:7f00:1]/',
    'http://[0:0:0:0:0:ffff:7f00:1]/',
    'http://[::ffff:10.0.0.1]/',
    'http://[::127.0.0.1]/',
    'http://[64:ff9b::a9fe:a9fe]/',
    'http://[2002:7f00:1::]/',
    'http://[fc00::1]/',
    'http://[fd12:3456::1]/',
    'http://[fe80::1]/',
    'http://[febf::1]/',
    'http://[ff02::1]/',
    'http://127.0.0.1:11434/',
    'http://169.254.169.254/',
    'http://10.1.2.3/',
    'http://192.168.0.1/',
    'http://172.16.0.1/',
    'http://0.0.0.0/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://0177.0.0.1/',
    'http://localhost:8080/v1',
    'http://foo.localhost/',
  ])('blocks private/reserved literal %s without DNS', async (url) => {
    expect(await isUrlAllowed(url, noNet)).toBe(false);
  });

  it('blocks non-http protocols and garbage', async () => {
    expect(await isUrlAllowed('file:///etc/passwd', noNet)).toBe(false);
    expect(await isUrlAllowed('gopher://example.com/', noNet)).toBe(false);
    expect(await isUrlAllowed('not a url', noNet)).toBe(false);
  });

  it('fails CLOSED when DNS cannot resolve (d)', async () => {
    expect(await isUrlAllowed('https://does-not-exist.invalid/', failDns)).toBe(false);
    expect(await isUrlAllowed('https://empty.example/', async () => [])).toBe(false);
  });

  it('checks ALL resolved addresses, v4 and v6', async () => {
    const mixed: UrlResolver = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '::ffff:169.254.169.254', family: 6 },
    ];
    expect(await isUrlAllowed('https://rebind.example/', mixed)).toBe(false);
    expect(await isUrlAllowed('https://v6.example/', async () => [{ address: 'fe80::1%eth0', family: 6 }])).toBe(false);
    expect(await isUrlAllowed('https://v4.example/', async () => [{ address: '127.0.0.1', family: 4 }])).toBe(false);
  });

  it('allows public hosts and public IP literals', async () => {
    expect(await isUrlAllowed('https://api.openai.com/v1/chat/completions', publicDns)).toBe(true);
    expect(await isUrlAllowed('https://8.8.8.8/', noNet)).toBe(true);
    expect(await isUrlAllowed('https://[2606:4700:4700::1111]/', noNet)).toBe(true);
    expect(await isUrlAllowed('https://[::ffff:8.8.8.8]/', noNet)).toBe(true);
  });

  it('is enforced outside production (e), production too', async () => {
    process.env.NODE_ENV = 'production';
    expect(await isUrlAllowed('http://[::ffff:169.254.169.254]/', noNet)).toBe(false);
    delete process.env.NODE_ENV;
    expect(await isUrlAllowed('http://127.0.0.1/', noNet)).toBe(false);
  });

  it('ALLOW_PRIVATE_IPS=true is the explicit opt-out for local providers, protocol still checked', async () => {
    process.env.ALLOW_PRIVATE_IPS = 'true';
    expect(await isUrlAllowed('http://127.0.0.1:11434/api/tags', noNet)).toBe(true);
    expect(await isUrlAllowed('file:///etc/passwd', noNet)).toBe(false);
  });

  it('assertUrlAllowed returns an error string when blocked', async () => {
    expect(await assertUrlAllowed('http://[fc00::1]/', noNet)).toContain('URL no permitida');
    expect(await assertUrlAllowed('https://api.example.com/', publicDns)).toBeUndefined();
  });

  it('isBlockedAddress fails closed on non-IP input', () => {
    expect(isBlockedAddress('not-an-ip')).toBe(true);
    expect(isBlockedAddress('[::1]')).toBe(true);
    expect(isBlockedAddress('1.1.1.1')).toBe(false);
  });
});

// Regression (b): guarded fetches in llm.ts must not follow redirects.
describe('llm.ts guarded fetch does not follow redirects (1013 HIGH b)', () => {
  it('passes redirect:manual and rejects a 302 to metadata', async () => {
    const { listOpenAiCompatibleModels } = await import('./llm');
    const realFetch = globalThis.fetch;
    let seen: RequestInit | undefined;
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      seen = init;
      return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/latest/meta-data/' } });
    }) as unknown as typeof fetch;
    try {
      const res = await listOpenAiCompatibleModels('https://api.example.com/v1', 'sk-test');
      expect(seen?.redirect).toBe('manual');
      expect(res.success).toBe(false);
      expect(res.error).toContain('302');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

// Regression (c): DNS rebinding. pinnedFetch connects to the IP it validated.
describe('pinnedFetch pins the validated IP (1013 HIGH c)', () => {
  const saved = process.env.NODE_ENV;
  const realFetch = globalThis.fetch;
  beforeEach(() => { process.env.NODE_ENV = 'development'; });
  afterEach(() => { process.env.NODE_ENV = saved; globalThis.fetch = realFetch; });

  it('rebind public->private between check and use is rejected, never fetched', async () => {
    let n = 0;
    const flip: UrlResolver = async () => (++n === 1 ? [{ address: '8.8.8.8', family: 4 }] : [{ address: '127.0.0.1', family: 4 }]);
    let fetched = false;
    globalThis.fetch = (async () => { fetched = true; return new Response('x'); }) as unknown as typeof fetch;
    expect(await assertUrlAllowed('https://rebind.example/v1', flip)).toBeUndefined();
    await expect(pinnedFetch('https://rebind.example/v1', {}, flip)).rejects.toThrow('URL no permitida');
    expect(fetched).toBe(false);
  });

  it('connects to the validated IP with Host + TLS serverName of the original host', async () => {
    let n = 0;
    // Second answer would be private: the transport must not resolve again.
    const flip: UrlResolver = async () => (++n === 1 ? [{ address: '8.8.8.8', family: 4 }] : [{ address: '169.254.169.254', family: 4 }]);
    let seenUrl = '';
    let seenInit: (RequestInit & { tls?: { serverName?: string } }) | undefined;
    globalThis.fetch = (async (u: string, i: RequestInit) => { seenUrl = String(u); seenInit = i; return new Response('ok'); }) as unknown as typeof fetch;
    await pinnedFetch('https://api.example.com:8443/v1/models?x=1', { headers: { Authorization: 'Bearer k' } }, flip);
    expect(n).toBe(1);
    expect(seenUrl).toBe('https://8.8.8.8:8443/v1/models?x=1');
    expect(new Headers(seenInit?.headers).get('host')).toBe('api.example.com:8443');
    expect(new Headers(seenInit?.headers).get('authorization')).toBe('Bearer k');
    expect(seenInit?.tls?.serverName).toBe('api.example.com');
    expect(seenInit?.redirect).toBe('manual');
  });

  it('pins IPv6 answers with brackets and blocks bracketed private literals', async () => {
    let seenUrl = '';
    globalThis.fetch = (async (u: string) => { seenUrl = String(u); return new Response('ok'); }) as unknown as typeof fetch;
    await pinnedFetch('http://v6.example/', {}, async () => [{ address: '2606:4700:4700::1111', family: 6 }]);
    expect(seenUrl).toBe('http://[2606:4700:4700::1111]/');
    await expect(pinnedFetch('http://[::ffff:169.254.169.254]/', {})).rejects.toThrow('URL no permitida');
  });

  it('unresolvable host fails closed', async () => {
    await expect(pinnedFetch('https://nx.invalid/', {}, async () => { throw new Error('ENOTFOUND'); })).rejects.toThrow('URL no permitida');
  });
});

// Proof against a real local server (Bun 1.3): pinned URL + Host header + TLS serverName.
describe('pinRequest transport proof (local servers)', () => {
  it('http: Host header carries the original authority', async () => {
    const srv = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (r) => new Response(`host=${r.headers.get('host')}`) });
    try {
      const p = pinRequest(`http://pinned.test:${srv.port}/x`, { address: '127.0.0.1', family: 4 });
      expect(p.url).toBe(`http://127.0.0.1:${srv.port}/x`);
      expect(await (await fetch(p.url, p.init)).text()).toBe(`host=pinned.test:${srv.port}`);
    } finally {
      srv.stop(true);
    }
  });

  const dir = mkdtempSync(join(tmpdir(), 'pin-tls-'));
  const gen = Bun.spawnSync(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'),
    '-days', '1', '-subj', '/CN=pinned.test', '-addext', 'subjectAltName=DNS:pinned.test'], { stderr: 'ignore', stdout: 'ignore' });
  const haveCert = gen.exitCode === 0;

  it.skipIf(!haveCert)('https: cert verified against the ORIGINAL hostname via serverName', async () => {
    const key = readFileSync(join(dir, 'k.pem'), 'utf8');
    const cert = readFileSync(join(dir, 'c.pem'), 'utf8');
    rmSync(dir, { recursive: true, force: true });
    const srv = Bun.serve({ port: 0, hostname: '127.0.0.1', tls: { key, cert }, fetch: (r) => new Response(`host=${r.headers.get('host')}`) });
    try {
      const ok = pinRequest(`https://pinned.test:${srv.port}/x`, { address: '127.0.0.1', family: 4 }, { tls: { ca: cert } } as RequestInit);
      expect(await (await fetch(ok.url, ok.init)).text()).toBe(`host=pinned.test:${srv.port}`);
      // A host the cert does not cover must fail TLS verification (no silent downgrade).
      const bad = pinRequest(`https://evil.test:${srv.port}/x`, { address: '127.0.0.1', family: 4 }, { tls: { ca: cert } } as RequestInit);
      await expect(fetch(bad.url, bad.init)).rejects.toThrow();
    } finally {
      srv.stop(true);
    }
  });
});
