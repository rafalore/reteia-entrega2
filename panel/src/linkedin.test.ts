/**
 * linkedin.test.ts - Unit tests for the LinkedIn social connector.
 *
 * Verifies the LinkedIn-Version 202609 header across analytics and publishing
 * calls, the opt-in video upload with attribution metadata, and the Comments
 * API inbox helpers (list/reply/hide) including friendly error handling.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'bun:test';
import { writeFileSync, unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Snapshot so later test files see the original environment (restored in afterAll).
const __linkedinEnvPrev = Object.fromEntries(['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_PAGE_CLIENT_ID', 'LINKEDIN_PAGE_CLIENT_SECRET', 'LINKEDIN_COMMUNITY_CLIENT_ID', 'LINKEDIN_COMMUNITY_CLIENT_SECRET'].map((k) => [k, process.env[k]]));
// LinkedIn OAuth credentials used by the connector under test.
process.env.LINKEDIN_CLIENT_ID = 'test-client-id';
process.env.LINKEDIN_CLIENT_SECRET = 'test-client-secret';
process.env.LINKEDIN_PAGE_CLIENT_ID = 'test-page-client-id';
process.env.LINKEDIN_PAGE_CLIENT_SECRET = 'test-page-client-secret';
process.env.LINKEDIN_COMMUNITY_CLIENT_ID = 'test-community-client-id';
process.env.LINKEDIN_COMMUNITY_CLIENT_SECRET = 'test-community-client-secret';

const {
  LINKEDIN_VERSION,
  isLinkedInVideoAttributionEnabled,
  isLinkedInNewslettersEnabled,
  requestLinkedInNewsletterApproval,
  publishApprovedLinkedInNewsletter,
  postToLinkedIn,
  postToLinkedInCommunity,
  fetchLinkedInPostAnalytics,
  fetchLinkedInCommunityAnalytics,
  listLinkedInComments,
  replyToLinkedInComment,
  hideLinkedInComment,
} = await import('./linkedin');
import { db, setFeatureOverride, clearFeatureOverrides } from './db';

// Save the real fetch so each test can restore it in afterEach.
const originalFetch = global.fetch;

/**
 * LinkedIn connector - Tests the LinkedIn REST/UGC wrappers.
 *
 * Mocks global.fetch and a temporary video file to verify the versioned
 * headers, the opt-in video upload with attribution, and the comments inbox.
 */
describe('LinkedIn connector', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];
  // Temporary file used as the video upload payload across tests.
  const tempVideo = join(tmpdir(), `panel-linkedin-test-${Date.now()}.mp4`);

  beforeEach(() => {
    fetchCalls = [];
    writeFileSync(tempVideo, 'fake-video-data');
    // CW-110: cada test arranca sin overrides de módulos (toggle apagado).
    clearFeatureOverrides();
    // Default mock returns empty JSON for any unhandled request.
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
        text: async () => '',
        headers: { get: () => 'urn:li:ugcPost:mock-1' },
      };
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
    clearFeatureOverrides();
    try { unlinkSync(tempVideo); } catch { /* ya borrado */ }
  });

  it('exposes the 202609 LinkedIn-Version constant', () => {
    expect(LINKEDIN_VERSION).toBe('202609');
  });

  it('fetchLinkedInPostAnalytics sends the LinkedIn-Version 202609 header', async () => {
    await fetchLinkedInPostAnalytics('token', 'urn:li:share:123');
    const call = fetchCalls.find(f => f.url.includes('/rest/posts/'));
    expect(call).toBeDefined();
    expect((call!.init?.headers as Record<string, string>)['LinkedIn-Version']).toBe('202609');
  });

  it('fetchLinkedInCommunityAnalytics sends the LinkedIn-Version 202609 header', async () => {
    await fetchLinkedInCommunityAnalytics('token', 'urn:li:organization:456');
    const call = fetchCalls.find(f => f.url.includes('/v2/organizationalEntityFollowerStatistics'));
    expect(call).toBeDefined();
    expect((call!.init?.headers as Record<string, string>)['LinkedIn-Version']).toBe('202609');
  });

  it('postToLinkedInCommunity sends the LinkedIn-Version 202609 header', async () => {
    await postToLinkedInCommunity('token', 'urn:li:organization:456', 'Hola empresa');
    const call = fetchCalls.find(f => f.url.endsWith('/rest/posts'));
    expect(call).toBeDefined();
    expect((call!.init?.headers as Record<string, string>)['LinkedIn-Version']).toBe('202609');
  });

  it('isLinkedInVideoAttributionEnabled is off by default and on with override', () => {
    expect(isLinkedInVideoAttributionEnabled()).toBe(false);
    setFeatureOverride('linkedin_video_attribution', true);
    expect(isLinkedInVideoAttributionEnabled()).toBe(true);
    setFeatureOverride('linkedin_video_attribution', false);
    expect(isLinkedInVideoAttributionEnabled()).toBe(false);
  });

  it('postToLinkedIn with videoPath and toggle OFF publishes text only (no video upload)', async () => {
    await postToLinkedIn('token', 'urn:li:person:789', 'Post con video', 'PUBLIC', undefined, tempVideo);

    // No registerUpload: el video se omite silenciosamente cuando el módulo está apagado.
    const registerCall = fetchCalls.find(f => f.url.includes('action=registerUpload'));
    expect(registerCall).toBeUndefined();

    const postCall = fetchCalls.find(f => f.url.endsWith('/v2/ugcPosts'));
    expect(postCall).toBeDefined();
    const body = JSON.parse(String(postCall!.init?.body));
    expect(body.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory).toBe('NONE');
    expect(body.specificContent['com.linkedin.ugc.ShareContent'].media).toBeUndefined();
  });

  it('postToLinkedIn with videoPath and toggle ON uploads the video with attribution', async () => {
    setFeatureOverride('linkedin_video_attribution', true);

    // Mock registerUpload + binary PUT.
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('action=registerUpload')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            value: {
              asset: 'urn:li:digitalmediaAsset:video-1',
              uploadMechanism: {
                'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': { uploadUrl: 'https://upload.example.com/video' },
              },
            },
          }),
          text: async () => '',
          headers: { get: () => '' },
        };
      }
      if (url === 'https://upload.example.com/video') {
        return { ok: true, status: 200, json: async () => ({}), text: async () => '', headers: { get: () => 'urn:li:ugcPost:mock-2' } };
      }
      return { ok: true, status: 200, json: async () => ({}), text: async () => '', headers: { get: () => 'urn:li:ugcPost:mock-2' } };
    };

    await postToLinkedIn('token', 'urn:li:person:789', 'Post con video IA', 'PUBLIC', undefined, tempVideo, {
      templateName: 'video-promo-v2',
      linkbackContext: 'https://example.com/proyectos/42',
    });

    const registerCall = fetchCalls.find(f => f.url.includes('action=registerUpload'));
    expect(registerCall).toBeDefined();
    const registerBody = JSON.parse(String(registerCall!.init?.body));
    expect(registerBody.registerUploadRequest.recipes).toContain('urn:li:digitalmediaRecipe:feedshare-video');
    expect(registerBody.registerUploadRequest.owner).toBe('urn:li:person:789');

    const putCall = fetchCalls.find(f => f.url === 'https://upload.example.com/video');
    expect(putCall).toBeDefined();
    expect(putCall!.init?.method).toBe('PUT');
    expect((putCall!.init?.headers as Record<string, string>)['X-Attribution-Template']).toBe('video-promo-v2');
    expect((putCall!.init?.headers as Record<string, string>)['X-Attribution-Linkback']).toBe('https://example.com/proyectos/42');

    const postCall = fetchCalls.find(f => f.url.endsWith('/v2/ugcPosts'));
    const body = JSON.parse(String(postCall!.init?.body));
    const share = body.specificContent['com.linkedin.ugc.ShareContent'];
    expect(share.shareMediaCategory).toBe('VIDEO');
    expect(share.media[0].media).toBe('urn:li:digitalmediaAsset:video-1');
    expect(share.media[0].templateName).toBe('video-promo-v2');
    expect(share.media[0].linkbackContext).toBe('https://example.com/proyectos/42');
  });

  it('listLinkedInComments parses elements into comment objects', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          elements: [
            { $URN: 'urn:li:comment:(urn:li:share:1,2)', actor: 'urn:li:person:111', message: { text: 'Gran post' }, created: { time: 1726500000000 } },
            { $URN: 'urn:li:comment:(urn:li:share:1,3)', actor: 'urn:li:person:222', message: { text: 'Gracias' } },
          ],
        }),
        text: async () => '',
        headers: { get: () => '' },
      };
    };

    const comments = await listLinkedInComments('token', 'urn:li:share:1');
    expect(comments).toHaveLength(2);
    expect(comments[0].urn).toContain('urn:li:comment');
    expect(comments[0].actor).toBe('urn:li:person:111');
    expect(comments[0].text).toBe('Gran post');
    expect(comments[0].created).toBe(new Date(1726500000000).toISOString());
    expect(comments[1].created).toBeUndefined();

    const call = fetchCalls[0];
    expect(call.url).toContain('/v2/socialActions/');
    expect(call.url).toContain(encodeURIComponent('urn:li:share:1'));
    expect((call.init?.headers as Record<string, string>)['LinkedIn-Version']).toBe('202609');
  });

  it('listLinkedInComments rejects an invalid post URN', async () => {
    await expect(listLinkedInComments('token', 'not-an-urn')).rejects.toThrow(/URN/);
    expect(fetchCalls).toHaveLength(0);
  });

  it('listLinkedInComments throws a friendly message on 403', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return { ok: false, status: 403, json: async () => ({}) , text: async () => 'NOT_AUTHORIZED', headers: { get: () => '' } };
    };
    await expect(listLinkedInComments('token', 'urn:li:share:1')).rejects.toThrow(/no autorizó/);
  });

  it('replyToLinkedInComment posts the reply with parentComment', async () => {
    await replyToLinkedInComment('token', 'urn:li:comment:(urn:li:share:1,2)', '¡Gracias!');
    const call = fetchCalls.find(f => f.url.endsWith('/v2/comments'));
    expect(call).toBeDefined();
    expect(call!.init?.method).toBe('POST');
    const body = JSON.parse(String(call!.init?.body));
    expect(body.message.text).toBe('¡Gracias!');
    expect(body.parentComment).toBe('urn:li:comment:(urn:li:share:1,2)');
    expect((call!.init?.headers as Record<string, string>)['LinkedIn-Version']).toBe('202609');
  });

  it('replyToLinkedInComment throws on empty text', async () => {
    await expect(replyToLinkedInComment('token', 'urn:li:comment:x', '  ')).rejects.toThrow(/vacía/);
    expect(fetchCalls).toHaveLength(0);
  });

  it('hideLinkedInComment deletes the comment', async () => {
    await hideLinkedInComment('token', 'urn:li:comment:(urn:li:share:1,2)');
    const call = fetchCalls.find(f => f.url.includes('/v2/comments/'));
    expect(call).toBeDefined();
    expect(call!.init?.method).toBe('DELETE');
    expect(call!.url).toContain(encodeURIComponent('urn:li:comment:(urn:li:share:1,2)'));
  });

  it('hideLinkedInComment throws a friendly message on 429 rate limit', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return { ok: false, status: 429, json: async () => ({}), text: async () => 'throttled', headers: { get: () => '' } };
    };
    await expect(hideLinkedInComment('token', 'urn:li:comment:x')).rejects.toThrow(/rate limit/);
  });
});

/**
 * CW-122 - Newsletters (artículos) con aprobación humana (toggle DEFAULT_OFF
 * linkedin_newsletters).
 */
describe('LinkedIn CW-122: newsletters con aprobación HITL', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
    clearFeatureOverrides();
    db.prepare('DELETE FROM social_inbox_items').run();
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return {
        ok: true,
        status: 201,
        json: async () => ({}),
        text: async () => '',
        headers: { get: (name: string) => (name.toLowerCase() === 'x-restli-id' ? 'urn:li:ugcPost:1' : '') },
      };
    };
  });

  afterEach(() => {
    (global.fetch as any) = originalFetch;
    clearFeatureOverrides();
  });

  it('toggle OFF por defecto y ON con override', () => {
    expect(isLinkedInNewslettersEnabled()).toBe(false);
    setFeatureOverride('linkedin_newsletters', true);
    expect(isLinkedInNewslettersEnabled()).toBe(true);
  });

  it('request con toggle OFF devuelve error de Módulos sin llamar a la API', async () => {
    const res = await requestLinkedInNewsletterApproval({ id: 1 }, { title: 'Edición 1', bodyHtml: '<p>Hola</p>' });
    expect(res.success).toBe(false);
    expect(res.error).toContain('Módulos');
    expect(fetchCalls.length).toBe(0);
  });

  it('request sin título o cuerpo devuelve error de validación', async () => {
    setFeatureOverride('linkedin_newsletters', true);
    const res = await requestLinkedInNewsletterApproval({ id: 1 }, { title: ' ', bodyHtml: '<p>x</p>' });
    expect(res.success).toBe(false);
    expect(res.error).toContain('title y bodyHtml');
    expect(fetchCalls.length).toBe(0);
  });

  it('request con toggle ON encola ítem pending con raw_json y NO publica', async () => {
    setFeatureOverride('linkedin_newsletters', true);
    const res = await requestLinkedInNewsletterApproval(
      { id: 1 },
      { title: 'Edición 1', bodyHtml: '<p>Cuerpo</p>', articleUrl: 'https://comway.com/blog/ed-1' }
    );
    expect(res.success).toBe(true);
    expect(typeof res.reviewItemId).toBe('number');
    expect(fetchCalls.length).toBe(0);
    const item = db
      .prepare('SELECT * FROM social_inbox_items WHERE id = ?')
      .get(res.reviewItemId!) as any;
    expect(item.channel).toBe('linkedin');
    expect(item.item_type).toBe('review');
    expect(item.status).toBe('pending');
    expect(item.url).toBe('https://comway.com/blog/ed-1');
    const raw = JSON.parse(item.raw_json);
    expect(raw.title).toBe('Edición 1');
    expect(raw.body_html).toBe('<p>Cuerpo</p>');
    expect(raw.article_url).toBe('https://comway.com/blog/ed-1');
  });

  it('publish aprobado hace POST /v2/ugcPosts con shareMediaCategory ARTICLE', async () => {
    setFeatureOverride('linkedin_newsletters', true);
    const req = await requestLinkedInNewsletterApproval(
      { id: 1 },
      { title: 'Edición 1', bodyHtml: '<p>Cuerpo de la edición</p>', articleUrl: 'https://comway.com/blog/ed-1' }
    );
    const res = await publishApprovedLinkedInNewsletter('token', 'urn:li:person:42', req.reviewItemId!);
    expect(res.success).toBe(true);
    expect(res.id).toBe('urn:li:ugcPost:1');
    expect(fetchCalls.length).toBe(1);
    const call = fetchCalls[0];
    expect(call.url).toContain('/v2/ugcPosts');
    expect(call.init?.method).toBe('POST');
    const headers = call.init?.headers as Record<string, string>;
    expect(headers['LinkedIn-Version']).toBe('202609');
    const body = JSON.parse(String(call.init?.body));
    expect(body.author).toBe('urn:li:person:42');
    expect(body.lifecycleState).toBe('PUBLISHED');
    expect(body.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory).toBe('ARTICLE');
    const media = body.specificContent['com.linkedin.ugc.ShareContent'].media[0];
    expect(media.title.text).toBe('Edición 1');
    expect(media.description.text).toContain('Cuerpo de la edición');
    expect(media.originalUrl).toBe('https://comway.com/blog/ed-1');
    const item = db
      .prepare('SELECT * FROM social_inbox_items WHERE id = ?')
      .get(req.reviewItemId!) as any;
    expect(item.status).toBe('replied');
  });

  it('publish sin article_url omite originalUrl del media', async () => {
    setFeatureOverride('linkedin_newsletters', true);
    const req = await requestLinkedInNewsletterApproval({ id: 1 }, { title: 'Edición 2', bodyHtml: '<p>Solo acá</p>' });
    const res = await publishApprovedLinkedInNewsletter('token', 'urn:li:person:42', req.reviewItemId!);
    expect(res.success).toBe(true);
    const body = JSON.parse(String(fetchCalls[0].init?.body));
    const media = body.specificContent['com.linkedin.ugc.ShareContent'].media[0];
    expect(media.originalUrl).toBeUndefined();
  });

  it('publish de ítem ya procesado o inexistente devuelve error', async () => {
    setFeatureOverride('linkedin_newsletters', true);
    const missing = await publishApprovedLinkedInNewsletter('token', 'urn:li:person:42', 999999);
    expect(missing.success).toBe(false);
    expect(missing.error).toContain('no encontrada');
    const req = await requestLinkedInNewsletterApproval({ id: 1 }, { title: 'Edición 3', bodyHtml: '<p>x</p>' });
    await publishApprovedLinkedInNewsletter('token', 'urn:li:person:42', req.reviewItemId!);
    const again = await publishApprovedLinkedInNewsletter('token', 'urn:li:person:42', req.reviewItemId!);
    expect(again.success).toBe(false);
    expect(again.error).toBe('La solicitud ya fue procesada');
    expect(fetchCalls.length).toBe(1);
  });

  it('publish con toggle OFF devuelve error de Módulos', async () => {
    const res = await publishApprovedLinkedInNewsletter('token', 'urn:li:person:42', 1);
    expect(res.success).toBe(false);
    expect(res.error).toContain('Módulos');
  });
});

afterAll(() => {
  for (const [k, v] of Object.entries(__linkedinEnvPrev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});
