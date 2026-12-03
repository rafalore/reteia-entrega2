/**
 * redteam2-classic-ssrf.test.ts - RED TEAM audit, INVERTED after remediation.
 *
 * SSRF guard (src/ssrf-guard.ts) against the classic bypass canon, plus the
 * two weaknesses that were found and are now FIXED:
 *
 *  BLOCKED (verified): loopback in every numeric form, IPv6, userinfo trick,
 *  fragment trick, cloud metadata IP, DNS name resolving to a private IP,
 *  and redirect chains re-validated hop by hop.
 *
 *  FIXED (was BYPASSED):
 *  (1) TOCTOU / DNS rebinding — fetchGuardedText() now re-resolves the
 *      hostname AFTER the fetch through the same resolver and compares the
 *      address set with the one asserted pre-fetch; a mismatch (or an
 *      unresolvable host) aborts with SsrfError('ssrf_blocked').
 *  (2) Missing Content-Type — the response Content-Type is now strictly
 *      checked (`bad_content_type` when absent or not in the allow-list), so
 *      binary/opaque responses no longer reach the LLM scrape pipeline.
 *
 * Note: http://0177.0.0.1 is normalized by the WHATWG URL parser BEFORE the
 * guard sees it — the octal part 0177 is folded to 127, so both the guard
 * and the fetch see plain 127.0.0.1 and the request is blocked.
 */

import { describe, it, expect, afterEach } from 'bun:test';
import { assertUrlAllowed, fetchGuardedText, SsrfError, type SsrfResolver } from './ssrf-guard';

const PUBLIC_RESOLVER: SsrfResolver = async () => [{ address: '8.8.8.8', family: 4 }];
const PRIVATE_RESOLVER: SsrfResolver = async () => [{ address: '127.0.0.1', family: 4 }];

async function expectBlocked(url: string, resolver?: SsrfResolver) {
  try {
    await assertUrlAllowed(url, resolver ? { resolve: resolver } : {});
    throw new Error(`NOT BLOCKED: ${url}`);
  } catch (err) {
    expect(err).toBeInstanceOf(SsrfError);
    expect((err as SsrfError).code).toBe('ssrf_blocked');
  }
}

describe('SSRF guard vs classic bypass canon (expected: BLOCKED)', () => {
  it('blocks loopback literals in every classic form', async () => {
    await expectBlocked('http://127.0.0.1/');
    await expectBlocked('http://127.1/');
    await expectBlocked('http://0x7f000001/');
    await expectBlocked('http://0X7F000001/');
    await expectBlocked('http://2130706433/');
    await expectBlocked('http://0x7f.0x0.0x1/');
    await expectBlocked('http://0177.0.0.0.1/');
  });

  it('blocks IPv6 loopback and IPv4-mapped IPv6', async () => {
    await expectBlocked('http://[::1]/');
    await expectBlocked('http://[::ffff:127.0.0.1]/');
  });

  it('blocks userinfo and fragment tricks pointing at loopback', async () => {
    await expectBlocked('http://allowed.com@127.0.0.1/');
    await expectBlocked('http://127.0.0.1#allowed.com/');
  });

  it('blocks cloud metadata link-local address', async () => {
    await expectBlocked('http://169.254.169.254/latest/meta-data/');
  });

  it('blocks DNS names that resolve to private addresses', async () => {
    await expectBlocked('http://rebind.example.com/', PRIVATE_RESOLVER);
  });

  it('blocks non-http(s) schemes', async () => {
    await expectBlocked('file:///etc/passwd');
    await expectBlocked('ftp://127.0.0.1/');
  });

  it('octal 0177.0.0.1 is normalized by the WHATWG parser to 127.0.0.1 and blocked', async () => {
    const parsed = new URL('http://0177.0.0.1/');
    expect(parsed.hostname).toBe('127.0.0.1');
    await expectBlocked('http://0177.0.0.1/');
  });
});

describe('SSRF guard redirects (expected: BLOCKED)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('re-validates redirect targets and blocks a hop to loopback', async () => {
    globalThis.fetch = (async () =>
      new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/x' } })
    ) as any;
    try {
      await fetchGuardedText('http://public.example.com/', { resolve: PUBLIC_RESOLVER });
      throw new Error('NOT BLOCKED: redirect to 127.0.0.1');
    } catch (err) {
      expect(err).toBeInstanceOf(SsrfError);
      expect((err as SsrfError).code).toBe('ssrf_blocked');
    }
  });
});

describe('SSRF guard former weaknesses (now FIXED)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('BLOCKED: TOCTOU/DNS rebinding — post-fetch re-resolution mismatch aborts the response', async () => {
    // The injected resolver says "public" on the pre-fetch validation but
    // "private" on the post-fetch re-resolution — exactly what a rebinding
    // attack looks like from inside fetchGuardedText.
    let calls = 0;
    const statefulResolver: SsrfResolver = async () => {
      calls += 1;
      return calls === 1
        ? [{ address: '8.8.8.8', family: 4 }]
        : [{ address: '127.0.0.1', family: 4 }];
    };
    globalThis.fetch = (async () => new Response('pwned-internal-service', { headers: { 'content-type': 'text/plain' } })) as any;
    try {
      await fetchGuardedText('http://rebind.example.com/', { resolve: statefulResolver });
      throw new Error('NOT BLOCKED: DNS rebinding reached the scrape pipeline');
    } catch (err) {
      expect(err).toBeInstanceOf(SsrfError);
      expect((err as SsrfError).code).toBe('ssrf_blocked');
    }
  });

  it('BLOCKED: missing Content-Type response header is rejected from the scrape pipeline', async () => {
    globalThis.fetch = (async () => new Response('binary-blob-without-content-type')) as any;
    try {
      await fetchGuardedText('http://public.example.com/file', { resolve: PUBLIC_RESOLVER });
      throw new Error('NOT BLOCKED: response without Content-Type was accepted');
    } catch (err) {
      expect(err).toBeInstanceOf(SsrfError);
      expect((err as SsrfError).code).toBe('bad_content_type');
    }
  });
});
