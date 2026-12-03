/**
 * tiktok.test.ts - Unit tests for the TikTok publisher.
 *
 * Validates video publishing from local paths and public URLs via the Content
 * Posting API v2, PHOTO_MODE carousels, publish-status fetching, missing-video
 * rejection, rate-limit handling, missing-token errors, and the draft-to-inbox
 * queue (toggle tiktok_draft_inbox).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { writeFileSync, unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// TikTok OAuth credentials used by the connector under test.
process.env.TIKTOK_CLIENT_KEY = 'test-client-key';
process.env.TIKTOK_CLIENT_SECRET = 'test-client-secret';

const {
  postToTiktok,
  fetchTiktokPublishStatus,
  isTiktokDraftInboxEnabled,
  queueTiktokDraftToInbox,
} = await import('./tiktok');
import { db, setFeatureOverride, clearFeatureOverrides } from './db';

/**
 * originalFetch - Reference to the original global fetch implementation.
 *
 * Saved so the global fetch mock installed in beforeEach can be restored
 * cleanly in afterEach.
 */
const originalFetch = global.fetch;

/**
 * describe - Validates the TikTok publisher end-to-end.
 *
 * Uses a global fetch mock for the Content Posting API v2 endpoints and a
 * temporary video file to exercise local-file uploads.
 */
describe('TikTok publisher', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * tempVideo - Path to a fake video file written before each test.
   *
   * Created in beforeEach and removed in afterEach so video-upload paths exist.
   */
  const tempVideo = join(tmpdir(), `panel-tiktok-test-${Date.now()}.mp4`);

  /**
   * beforeEach - Resets per-test state and installs a global fetch mock.
   *
   * Clears captured calls and feature overrides, cleans the social inbox
   * table, writes a fake video file, and returns synthetic TikTok v2 init
   * responses based on the request URL and method.
   */
  beforeEach(() => {
    fetchCalls = [];
    writeFileSync(tempVideo, 'fake-video-data');
    clearFeatureOverrides();
    db.prepare('DELETE FROM social_inbox_items').run();
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      // CW-111: Content Posting API v2 — el init devuelve upload_url y publish_id.
      if (url.includes('/post/publish/video/init/')) {
        return new Response(JSON.stringify({ data: { upload_url: 'https://upload.tiktok/1', publish_id: 'pub_1' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/post/publish/content/init/')) {
        return new Response(JSON.stringify({ data: { publish_id: 'pub_1' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/post/publish/status/fetch/')) {
        return new Response(JSON.stringify({ data: [{ publish_id: 'pub_1', status: 'PUBLISH_COMPLETE' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200 });
    };
  });

  /**
   * afterEach - Restores the real fetch and removes the temporary video file.
   */
  afterEach(() => {
    global.fetch = originalFetch;
    try { unlinkSync(tempVideo); } catch {}
  });

  it('publica video desde path local', async () => {
    const result = await postToTiktok(
      { access_token: 'token', open_id: 'openid', name: '@comway' },
      'Hola TikTok',
      tempVideo
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('pub_1');
    expect(result.url).toBe('https://www.tiktok.com/@comway/video/pub_1');
    const init = fetchCalls.find(c => c.url.includes('/post/publish/video/init/'));
    expect(init).toBeDefined();
    const body = JSON.parse(String(init!.init?.body));
    expect(body.source_info.source).toBe('FILE_UPLOAD');
    expect(body.post_info.title).toBe('Hola TikTok');
    // FILE_UPLOAD exige la subida del binario al upload_url.
    expect(fetchCalls.some(c => c.init?.method === 'PUT' && c.url === 'https://upload.tiktok/1')).toBe(true);
  });

  it('publica video desde URL pública', async () => {
    const result = await postToTiktok(
      { access_token: 'token', open_id: 'openid', name: '@comway' },
      'Hola TikTok',
      undefined,
      'https://example.com/video.mp4'
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('pub_1');
    const init = fetchCalls.find(c => c.url.includes('/post/publish/video/init/'));
    const body = JSON.parse(String(init!.init?.body));
    expect(body.source_info.source).toBe('PULL_FROM_URL');
    expect(body.source_info.url).toBe('https://example.com/video.mp4');
    // PULL_FROM_URL no sube binario.
    expect(fetchCalls.some(c => c.init?.method === 'PUT')).toBe(false);
  });

  it('publica carrusel de fotos (PHOTO_MODE)', async () => {
    const result = await postToTiktok(
      { access_token: 'token', open_id: 'openid', name: '@comway' },
      'Mirá estas fotos',
      undefined,
      undefined,
      ['https://example.com/f1.jpg', 'https://example.com/f2.jpg']
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('pub_1');
    const init = fetchCalls.find(c => c.url.includes('/post/publish/content/init/'));
    expect(init).toBeDefined();
    const body = JSON.parse(String(init!.init?.body));
    expect(body.post_mode).toBe('PHOTO_MODE');
    expect(body.source_info.photo_images).toEqual(['https://example.com/f1.jpg', 'https://example.com/f2.jpg']);
    expect(body.source_info.photo_cover_index).toBe(0);
  });

  it('rechaza publicación sin video ni fotos', async () => {
    // TikTok publishing requires a local video path, a public video URL, or photos.
    const result = await postToTiktok(
      { access_token: 'token', open_id: 'openid' },
      'Solo texto'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('sin video');
    expect(result.error).toContain('fotos');
  });

  it('maneja rate limit (429)', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ error: { code: 429, message: 'Rate limit' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'retry-after': '45' },
      });
    };
    const result = await postToTiktok(
      { access_token: 'token', open_id: 'openid' },
      'Hola',
      tempVideo
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Rate limit');
  });

  it('maneja falta de token', async () => {
    // Null credentials should short-circuit and return an auth error.
    const result = await postToTiktok(
      { access_token: null, open_id: 'openid' },
      'Hola',
      tempVideo
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('no configurada');
  });

  it('fetchTiktokPublishStatus parsea estados por publish_id', async () => {
    const result = await fetchTiktokPublishStatus('token', ['pub_1']);
    expect(result.success).toBe(true);
    expect(result.statuses).toEqual({ pub_1: 'PUBLISH_COMPLETE' });
    const call = fetchCalls.find(c => c.url.includes('/post/publish/status/fetch/'));
    expect(JSON.parse(String(call!.init?.body)).publish_ids).toEqual(['pub_1']);
  });
});

/**
 * describe - Draft-to-inbox queue (CW-111).
 *
 * The tiktok_draft_inbox toggle is DEFAULT_OFF: queueing must be a no-op until
 * the override is enabled, and create a pending review item once it is on.
 */
describe('TikTok draft-to-inbox', () => {
  beforeEach(() => {
    clearFeatureOverrides();
    db.prepare('DELETE FROM social_inbox_items').run();
  });

  afterEach(() => {
    clearFeatureOverrides();
  });

  it('toggle tiktok_draft_inbox apagado por defecto', () => {
    expect(isTiktokDraftInboxEnabled()).toBe(false);
  });

  it('toggle tiktok_draft_inbox activo con override', () => {
    setFeatureOverride('tiktok_draft_inbox', true);
    expect(isTiktokDraftInboxEnabled()).toBe(true);
  });

  it('no encola el borrador con el toggle apagado', () => {
    const id = queueTiktokDraftToInbox({ id: 1 }, { id: 10, content: 'Borrador' }, 'sin video');
    expect(id).toBeNull();
    const count = db.prepare('SELECT COUNT(*) AS n FROM social_inbox_items').get() as { n: number };
    expect(count.n).toBe(0);
  });

  it('encola el borrador como revisión pendiente con el toggle activo', () => {
    setFeatureOverride('tiktok_draft_inbox', true);
    const id = queueTiktokDraftToInbox({ id: 1 }, { id: 10, content: 'Borrador' }, 'sin video');
    expect(id).toBeGreaterThan(0);
    const item = db.prepare('SELECT * FROM social_inbox_items WHERE id = ?').get(id) as any;
    expect(item.channel).toBe('tiktok');
    expect(item.account_id).toBe(1);
    expect(item.item_type).toBe('review');
    expect(item.status).toBe('pending');
    expect(item.content).toBe('Borrador');
    expect(item.external_item_id).toBe('draft:10');
    expect(JSON.parse(item.raw_json).reason).toBe('sin video');
  });
});
