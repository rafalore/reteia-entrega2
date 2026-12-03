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

import { describe, it, expect } from 'bun:test';
import { parseClientIp } from './security';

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
