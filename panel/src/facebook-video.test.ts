/**
 * facebook-video.test.ts - Unit tests for native Facebook video uploads.
 *
 * Validates the /{page_id}/videos branch of postToFacebookPage: multipart
 * upload of a local video file, Graph API error handling, and that a video
 * takes precedence over an image when both paths are provided.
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

const originalFetch = global.fetch;

describe('Facebook video publisher', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  const tempVideo = join(tmpdir(), `panel-facebook-video-test-${Date.now()}.mp4`);
  const tempImage = join(tmpdir(), `panel-facebook-video-test-${Date.now()}.webp`);

  beforeEach(() => {
    fetchCalls = [];
    writeFileSync(tempVideo, 'fake-video-data');
    writeFileSync(tempImage, 'fake-image-data');
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ id: 'video_123', post_id: 'post_456' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
    try { unlinkSync(tempVideo); } catch {}
    try { unlinkSync(tempImage); } catch {}
  });

  it('sube video nativo a /{page_id}/videos', async () => {
    const result = await postToFacebookPage(
      { page_access_token: 'token', page_id: 'PAGE1', user_access_token: null },
      'Hola con video',
      undefined,
      undefined,
      tempVideo
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('post_456');
    expect(result.url).toBe('https://www.facebook.com/post_456');
    const videoCall = fetchCalls.find(c => c.url.includes('/PAGE1/videos'));
    expect(videoCall).toBeDefined();
    expect(videoCall?.init?.method).toBe('POST');
    // Multipart: el cuerpo es FormData con el video y la descripción.
    expect(videoCall?.init?.body).toBeInstanceOf(FormData);
    const form = videoCall!.init!.body as FormData;
    const source = form.get('source');
    expect(source).toBeInstanceOf(Blob);
    expect(form.get('description')).toBe('Hola con video');
  });

  it('el video tiene prioridad sobre la imagen', async () => {
    const result = await postToFacebookPage(
      { page_access_token: 'token', page_id: 'PAGE1', user_access_token: null },
      'Hola',
      undefined,
      tempImage,
      tempVideo
    );
    expect(result.success).toBe(true);
    expect(fetchCalls.some(c => c.url.includes('/PAGE1/videos'))).toBe(true);
    expect(fetchCalls.some(c => c.url.includes('/PAGE1/photos'))).toBe(false);
  });

  it('maneja error 4xx del Graph API en subida de video', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ error: { message: 'Invalid parameter', code: 100 } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const result = await postToFacebookPage(
      { page_access_token: 'token', page_id: 'PAGE1', user_access_token: null },
      'Hola',
      undefined,
      undefined,
      tempVideo
    );
    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
  });

  it('propaga error de archivo de video inexistente', async () => {
    const result = await postToFacebookPage(
      { page_access_token: 'token', page_id: 'PAGE1', user_access_token: null },
      'Hola',
      undefined,
      undefined,
      join(tmpdir(), 'no-existe-video-test.mp4')
    );
    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
    expect(fetchCalls.some(c => c.url.includes('/videos'))).toBe(false);
  });
});
