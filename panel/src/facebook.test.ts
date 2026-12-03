/**
 * facebook.test.ts - Unit tests for the Facebook page publisher.
 *
 * Validates feed posts and photo uploads, automatic page-token resolution,
 * rate-limit handling, and missing-token errors via the Facebook Graph API.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { postToFacebookPage } from './facebook';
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
 * describe - Validates the Facebook page publisher end-to-end.
 *
 * Uses a global fetch mock for the page accounts, feed, and photos
 * endpoints, plus a temporary image file for photo-upload tests.
 */
describe('Facebook publisher', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * tempImage - Path to a fake image file written before each test.
   *
   * Created in beforeEach and removed in afterEach so photo-upload paths exist.
   */
  const tempImage = join(tmpdir(), `panel-facebook-test-${Date.now()}.webp`);

  /**
   * beforeEach - Resets per-test state and installs a global fetch mock.
   *
   * Clears captured calls, writes a fake image file, and returns synthetic
   * Facebook Graph API responses for accounts, feed, and photos endpoints.
   */
  beforeEach(() => {
    fetchCalls = [];
    writeFileSync(tempImage, 'fake-image-data');
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      // /me/accounts is queried when the page access token has to be resolved dynamically.
      if (url.includes('/me/accounts')) {
        return new Response(JSON.stringify({ data: [{ id: 'PAGE1', name: 'Test Page', access_token: 'page-token' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ id: 'post_123' }), {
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

  it('publica texto en feed de página', async () => {
    const result = await postToFacebookPage(
      { page_access_token: 'token', page_id: 'PAGE1', user_access_token: null },
      'Hola Facebook'
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('post_123');
    expect(result.url).toBe('https://www.facebook.com/post_123');
    const feedCall = fetchCalls.find(c => c.url.includes('/PAGE1/feed'));
    expect(feedCall).toBeDefined();
  });

  it('publica foto con caption', async () => {
    const result = await postToFacebookPage(
      { page_access_token: 'token', page_id: 'PAGE1', user_access_token: null },
      'Hola con foto',
      undefined,
      tempImage
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('post_123');
    const photoCall = fetchCalls.find(c => c.url.includes('/PAGE1/photos'));
    expect(photoCall).toBeDefined();
  });

  it('obtiene page token si no está configurado', async () => {
    // When page_access_token is null, the helper falls back to /me/accounts with the user token.
    const result = await postToFacebookPage(
      { page_access_token: null, page_id: 'PAGE1', user_access_token: 'user-token' },
      'Hola Facebook'
    );
    expect(result.success).toBe(true);
    expect(fetchCalls.some(c => c.url.includes('/me/accounts'))).toBe(true);
  });

  it('maneja rate limit (429)', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ error: { message: 'Rate limit', code: 4 } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'retry-after': '60' },
      });
    };
    const result = await postToFacebookPage(
      { page_access_token: 'token', page_id: 'PAGE1', user_access_token: null },
      'Hola'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Rate limit');
  });

  it('maneja falta de token', async () => {
    // Without any access token the helper cannot authenticate and should return an error.
    const result = await postToFacebookPage(
      { page_access_token: null, page_id: 'PAGE1', user_access_token: null },
      'Hola'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('token');
  });
});
