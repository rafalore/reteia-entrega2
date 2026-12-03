/**
 * egress.test.ts - CW-162 SSRF/egress guard.
 *
 * Covers isPublicIp classification (public vs every private/link-local/ULA
 * range), assertFetchableUrl (IP literals, DNS-resolved hostnames via a
 * mocked lookup, scheme and embedded-credential rejection, generic error
 * messages that never reflect the internal address) and fetchGuarded
 * (redirects are followed manually and each hop re-validated — a public URL
 * redirecting into the internal network must be rejected).
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import dns from 'node:dns';
import { assertFetchableUrl, EgressError, fetchGuarded, isPublicIp, __setEgressForTest } from './egress';

afterEach(() => {
  __setEgressForTest();
});

describe('isPublicIp', () => {
  test('accepts common public IPv4 addresses', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '203.0.113.10', '45.155.100.20', '191.0.0.1']) {
      expect(isPublicIp(ip), ip).toBe(true);
    }
  });

  test('rejects IPv4 loopback, unspecified and private ranges', () => {
    for (const ip of [
      '127.0.0.1', '127.255.0.1',        // 127/8 loopback
      '0.0.0.0', '0.1.2.3',              // 0.0.0.0/8
      '10.0.0.1', '10.255.255.255',      // 10/8
      '172.16.0.1', '172.31.255.1',      // 172.16/12
      '172.15.255.255', '172.32.0.1',    // just outside 172.16/12 → public (sanity)
      '192.168.0.1', '192.168.255.10',   // 192.168/16
      '169.254.169.254', '169.254.0.1',  // 169.254/16 link-local (cloud metadata)
    ]) {
      const expected = ip === '172.15.255.255' || ip === '172.32.0.1';
      expect(isPublicIp(ip), ip).toBe(expected);
    }
  });

  test('rejects IPv6 loopback, link-local, ULA and unspecified', () => {
    for (const ip of ['::1', '0:0:0:0:0:0:0:1', '::', 'fe80::1', 'febf::ffff', 'fc00::1', 'fd00::1234', 'fdff::1']) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
  });

  test('accepts public IPv6 addresses', () => {
    for (const ip of ['2606:4700:4700::1111', '2001:4860:4860::8888', '2001:db8::1']) {
      expect(isPublicIp(ip), ip).toBe(true);
    }
  });

  test('rejects IPv4-mapped IPv6 when the embedded address is internal', () => {
    expect(isPublicIp('::ffff:127.0.0.1')).toBe(false);
    expect(isPublicIp('::ffff:10.0.0.1')).toBe(false);
    expect(isPublicIp('::ffff:8.8.8.8')).toBe(true);
  });

  test('rejects malformed input', () => {
    for (const ip of ['', 'not-an-ip', '999.1.1.1', '10.0.0', '::1::2']) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
  });
});

describe('assertFetchableUrl', () => {
  test('rejects internal IP literals without DNS', async () => {
    for (const raw of [
      'http://169.254.169.254/latest/meta-data/',
      'http://127.0.0.1:11435/api/generate',
      'http://[::1]/',
      'http://10.0.0.1/x',
      'http://192.168.1.1/admin',
      'https://172.20.0.5/',
    ]) {
      await expect(assertFetchableUrl(raw), raw).rejects.toBeInstanceOf(EgressError);
    }
  });

  test('accepts a public IP literal', async () => {
    const url = await assertFetchableUrl('https://93.184.216.34/page');
    expect(url.hostname).toBe('93.184.216.34');
  });

  test('rejects a hostname whose DNS answers are all internal (mocked lookup)', async () => {
    const lookup = spyOn(dns.promises, 'lookup');
    try {
      lookup.mockResolvedValue([{ address: '10.0.0.1', family: 4 }] as any);
      await expect(assertFetchableUrl('http://rebound.example.com/')).rejects.toThrow(EgressError);
      expect(lookup).toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
    }
  });

  test('rejects a hostname with mixed answers when every address is internal', async () => {
    const lookup = spyOn(dns.promises, 'lookup');
    try {
      lookup.mockResolvedValue([
        { address: '192.168.1.5', family: 4 },
        { address: 'fd00::5', family: 6 },
      ] as any);
      await expect(assertFetchableUrl('http://multi.example.com/')).rejects.toThrow(EgressError);
    } finally {
      lookup.mockRestore();
    }
  });

  test('accepts a hostname that resolves to a public address (mocked lookup)', async () => {
    const lookup = spyOn(dns.promises, 'lookup');
    try {
      lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as any);
      const url = await assertFetchableUrl('https://docs.example.com/guide');
      expect(url.hostname).toBe('docs.example.com');
    } finally {
      lookup.mockRestore();
    }
  });

  test('rejects non-http(s) schemes and embedded credentials', async () => {
    await expect(assertFetchableUrl('ftp://example.com/file')).rejects.toMatchObject({ status: 400 });
    await expect(assertFetchableUrl('file:///etc/passwd')).rejects.toMatchObject({ status: 400 });
    await expect(assertFetchableUrl('http://user:pass@93.184.216.34/')).rejects.toMatchObject({ status: 400 });
  });

  test('error messages are generic and never reflect the internal address', async () => {
    for (const raw of ['http://169.254.169.254/', 'http://192.168.1.1/', 'http://127.0.0.1/']) {
      try {
        await assertFetchableUrl(raw);
        expect.unreachable();
      } catch (err: any) {
        expect(err).toBeInstanceOf(EgressError);
        expect(String(err.message)).not.toContain('169.254');
        expect(String(err.message)).not.toContain('192.168');
        expect(String(err.message)).not.toContain('127.0.0.1');
      }
    }
  });
});

describe('fetchGuarded', () => {
  test('a redirect into the internal network is rejected (manual redirect, re-validated hop)', async () => {
    const calls: string[] = [];
    __setEgressForTest({
      fetchFn: (async (input: any) => {
        const url = String(input);
        calls.push(url);
        if (url === 'https://public.example.com/start') {
          return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/metadata' } });
        }
        return new Response('<html>ok</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      }) as typeof fetch,
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    await expect(fetchGuarded('https://public.example.com/start')).rejects.toThrow(EgressError);
    // The internal URL was never fetched — the redirect target died at validation.
    expect(calls).toEqual(['https://public.example.com/start']);
  });

  test('a redirect chain to another public URL is followed', async () => {
    const calls: string[] = [];
    __setEgressForTest({
      fetchFn: (async (input: any) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('/start')) return new Response(null, { status: 301, headers: { location: '/final' } });
        return new Response('done', { status: 200 });
      }) as typeof fetch,
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    const res = await fetchGuarded('https://public.example.com/start');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('done');
    expect(calls).toEqual(['https://public.example.com/start', 'https://public.example.com/final']);
  });
});
