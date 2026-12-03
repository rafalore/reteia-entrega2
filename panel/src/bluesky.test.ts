/**
 * bluesky.test.ts - Unit tests for the Bluesky publisher.
 *
 * Tests text posts, image blob uploads and embedding, rate-limit handling,
 * and unconfigured-account errors against an AT Protocol/Bluesky service.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { postToBluesky } from './bluesky';
import { writeFileSync, unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * originalFetch - Reference to the original global fetch implementation.
 *
 * Saved so the global fetch mock installed in beforeEach can be restored
 * cleanly in afterEach.
 */
const originalFetch = global.fetch;

/**
 * describe - Validates the Bluesky / AT Protocol publisher end-to-end.
 *
 * Uses a global fetch mock for the com.atproto.repo.createRecord and
 * com.atproto.repo.uploadBlob endpoints, plus a temporary image file for
 * image-embed tests.
 */
describe('Bluesky publisher', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * tempImage - Path to a fake image file written before each test.
   *
   * Created in beforeEach and removed in afterEach so blob-upload paths exist.
   */
  const tempImage = join(tmpdir(), `panel-bluesky-test-${Date.now()}.webp`);

  /**
   * beforeEach - Resets per-test state and installs a global fetch mock.
   *
   * Clears captured calls, writes a fake image file, and returns synthetic
   * AT Protocol responses for blob upload and record creation.
   */
  beforeEach(() => {
    fetchCalls = [];
    writeFileSync(tempImage, 'fake-image-data');
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      // uploadBlob returns a blob reference; createRecord returns the post URI/CID.
      if (url.includes('.uploadBlob')) {
        return new Response(JSON.stringify({ blob: { $type: 'blob', ref: { $link: 'abc' } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ uri: 'at://did:abc/app.bsky.feed.post/xyz', cid: 'cid123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  });

  /**
   * afterEach - Restores the real fetch and removes the temporary image file.
   */
  afterEach(() => {
    global.fetch = originalFetch;
    try { unlinkSync(tempImage); } catch {}
  });

  it('publica texto', async () => {
    const result = await postToBluesky(
      { did: 'did:abc', access_token: 'token', service: 'https://bsky.social' },
      'Hola Bluesky'
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('at://did:abc/app.bsky.feed.post/xyz');
    expect(result.url).toBe('at://did:abc/app.bsky.feed.post/xyz');
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toContain('.createRecord');
    const body = JSON.parse(fetchCalls[0].init?.body as string);
    expect(body.record.text).toBe('Hola Bluesky');
  });

  it('publica texto con imagen', async () => {
    const result = await postToBluesky(
      { did: 'did:abc', access_token: 'token', service: 'https://bsky.social' },
      'Hola con imagen',
      tempImage
    );
    expect(result.success).toBe(true);
    expect(fetchCalls.some(c => c.url.includes('.uploadBlob'))).toBe(true);
    const createCall = fetchCalls.find(c => c.url.includes('.createRecord'));
    expect(createCall).toBeTruthy();
    const body = JSON.parse(createCall!.init?.body as string);
    expect(body.record.embed.$type).toBe('app.bsky.embed.images');
  });

  it('maneja rate limit (429)', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ error: 'RateLimit', message: 'Too many requests' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'retry-after': '90' },
      });
    };
    const result = await postToBluesky(
      { did: 'did:abc', access_token: 'token', service: 'https://bsky.social' },
      'Hola'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Rate limit');
    expect(result.error).toContain('90s');
  });

  it('maneja cuenta no configurada', async () => {
    // Null did/access_token should trigger the unconfigured-account error path.
    const result = await postToBluesky(
      { did: null, access_token: null, service: 'https://bsky.social' },
      'Hola'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('no configurada');
  });
});
