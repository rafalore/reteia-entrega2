/**
 * search-verification.test.ts - Tests for the GSC/Bing verification skeleton
 *
 * Covers token generation, domain normalization, CRUD operations, HTML content
 * generation and the skeleton DNS/HTML verification helpers.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { db } from './db';
import {
  generateVerificationToken,
  normalizeDomain,
  buildHtmlFileContent,
  buildHtmlFilename,
  buildDnsTxtRecord,
  createSearchVerification,
  getSearchVerificationById,
  getSearchVerifications,
  updateSearchVerification,
  deleteSearchVerification,
  verifyDnsRecord,
  verifyHtmlFile,
} from './search-verification';

describe('search-verification helpers', () => {
  it('generates tokens with the expected prefix', () => {
    const token = generateVerificationToken();
    expect(token.startsWith('reteia-verify-')).toBe(true);
    expect(token.length).toBeGreaterThan(30);
  });

  it('normalizes domains', () => {
    expect(normalizeDomain('  https://Example.com/path  ')).toBe('example.com');
    expect(normalizeDomain('http://RETEIA.COM')).toBe('reteia.com');
    expect(normalizeDomain('sub.dominio.ar')).toBe('sub.dominio.ar');
  });

  it('builds DNS TXT record from token', () => {
    expect(buildDnsTxtRecord('abc123')).toBe('abc123');
  });

  it('builds HTML file content with both meta tags', () => {
    const html = buildHtmlFileContent('token-xyz');
    expect(html).toContain('google-site-verification');
    expect(html).toContain('msvalidate.01');
    expect(html).toContain('token-xyz');
  });

  it('picks the right HTML filename per provider', () => {
    expect(buildHtmlFilename('google')).toBe('google');
    expect(buildHtmlFilename('bing')).toBe('BingSiteAuth.xml');
  });
});

describe('search-verification CRUD', () => {
  beforeEach(() => {
    db.exec('DELETE FROM search_verifications');
  });

  it('creates a DNS verification with generated token', () => {
    const record = createSearchVerification({ domain: 'https://test.com', provider: 'google', method: 'dns' });
    expect(record.domain).toBe('test.com');
    expect(record.provider).toBe('google');
    expect(record.method).toBe('dns');
    expect(record.token.startsWith('reteia-verify-')).toBe(true);
    expect(record.status).toBe('pending');
    expect(record.html_filename).toBeNull();
  });

  it('creates an HTML verification with custom token and filename', () => {
    const record = createSearchVerification({
      domain: 'example.com',
      provider: 'bing',
      method: 'html',
      token: 'custom-token',
      htmlFilename: 'custom.xml',
    });
    expect(record.method).toBe('html');
    expect(record.token).toBe('custom-token');
    expect(record.html_filename).toBe('custom.xml');
  });

  it('retrieves a record by id', () => {
    const created = createSearchVerification({ domain: 'example.com', provider: 'google', method: 'dns' });
    const found = getSearchVerificationById(created.id);
    expect(found).toBeDefined();
    expect(found!.domain).toBe('example.com');
  });

  it('lists records ordered by updated_at', () => {
    createSearchVerification({ domain: 'a.com', provider: 'google', method: 'dns' });
    createSearchVerification({ domain: 'b.com', provider: 'bing', method: 'html' });
    expect(getSearchVerifications().length).toBe(2);
    expect(getSearchVerifications('bing').length).toBe(1);
  });

  it('updates status and verified_at', () => {
    const created = createSearchVerification({ domain: 'example.com', provider: 'google', method: 'dns' });
    const updated = updateSearchVerification(created.id, { status: 'verified' });
    expect(updated).toBeDefined();
    expect(updated!.status).toBe('verified');
    expect(updated!.verified_at).not.toBeNull();
  });

  it('deletes a record', () => {
    const created = createSearchVerification({ domain: 'example.com', provider: 'google', method: 'dns' });
    expect(deleteSearchVerification(created.id)).toBe(true);
    expect(getSearchVerificationById(created.id)).toBeUndefined();
  });

  it('throws on empty domain', () => {
    expect(() => createSearchVerification({ domain: '   ', provider: 'google', method: 'dns' })).toThrow();
  });
});

describe('search-verification skeleton verifiers', () => {
  it('verifyDnsRecord returns instructions without live query', () => {
    const result = verifyDnsRecord('example.com', 'token-123');
    expect(result.ok).toBe(false);
    expect(result.expected).toBe('token-123');
    expect(result.instructions).toContain('TXT');
  });

  it('verifyHtmlFile returns expected URL and content', () => {
    const result = verifyHtmlFile('example.com', 'google.html', 'token-123');
    expect(result.ok).toBe(false);
    expect(result.expectedUrl).toBe('https://example.com/google.html');
    expect(result.content).toContain('token-123');
  });
});
