/**
 * twitter.test.ts - Unit tests for the X / Twitter publisher.
 *
 * Exercises text and media posting flows, image upload, error handling for
 * rate limits and invalid tokens, and profile retrieval via the X API.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { postToTwitterWithMedia, getTwitterProfile, checkTwitterPaidLabel, editTwitterTweet, getTwitterOwnedReads, isTwitterPaidLabelEnabled, isTwitterTweetEditingEnabled, isTwitterOwnedReadsEnabled, isTwitterArticlesEnabled, createTwitterArticleDraft, requestTwitterArticleApproval, publishApprovedTwitterArticle } from './twitter';
import { db, setFeatureOverride, clearFeatureOverrides } from './db';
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
 * describe - Validates the X / Twitter publisher end-to-end.
 *
 * Uses a global fetch mock to simulate media upload and tweet creation
 * endpoints, plus a temporary image file for media-posting tests.
 */
describe('X / Twitter publisher', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * tempImage - Path to a fake image file written before each test.
   *
   * Created in beforeEach and removed in afterEach so media-upload paths exist.
   */
  const tempImage = join(tmpdir(), `panel-twitter-test-${Date.now()}.webp`);

  /**
   * beforeEach - Resets per-test state and installs a global fetch mock.
   *
   * Clears captured calls, writes a fake image file to disk, and configures
   * global.fetch to return synthetic success responses for the X API.
   */
  beforeEach(() => {
    fetchCalls = [];
    writeFileSync(tempImage, 'fake-image-data');
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      // Return media-upload or tweet-creation payloads depending on the endpoint.
      const payload = url.includes('/media/upload.json')
        ? { media_id_string: 'media_123' }
        : { data: { id: '123456789' } };
      return new Response(JSON.stringify(payload), {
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

  it('publica texto sin imagen', async () => {
    const result = await postToTwitterWithMedia('token', 'Hola mundo');
    expect(result.success).toBe(true);
    expect(result.id).toBe('123456789');
    expect(result.url).toBe('https://x.com/i/web/status/123456789');
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toContain('/tweets');
    const body = JSON.parse(fetchCalls[0].init?.body as string);
    expect(body.text).toBe('Hola mundo');
    expect(body.media).toBeUndefined();
  });

  it('publica texto con imagen hero', async () => {
    const result = await postToTwitterWithMedia('token', 'Hola con imagen', tempImage);
    expect(result.success).toBe(true);
    expect(result.id).toBe('123456789');
    const uploadCall = fetchCalls.find(c => c.url.includes('/media/upload.json'));
    expect(uploadCall).toBeDefined();
    const tweetCall = fetchCalls.find(c => c.url.includes('/tweets'));
    expect(tweetCall).toBeDefined();
    const body = JSON.parse(tweetCall!.init?.body as string);
    expect(body.media.media_ids).toEqual(['media_123']);
  });

  it('maneja rate limit (429)', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ title: 'Too Many Requests', detail: 'Rate limit exceeded' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'retry-after': '120' },
      });
    };
    const result = await postToTwitterWithMedia('token', 'Hola');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Rate limit');
    expect(result.error).toContain('120s');
  });

  it('maneja token inválido (401)', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ title: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    // A rejected token should surface a clear auth error without throwing.
    const result = await postToTwitterWithMedia('token', 'Hola');
    expect(result.success).toBe(false);
    expect(result.error?.toLowerCase()).toContain('token inválido');
  });

  it('getTwitterProfile obtiene datos del usuario', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ data: { id: '42', username: 'comway', name: 'Comway' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    const result = await getTwitterProfile('token');
    expect(result.success).toBe(true);
    expect(result.username).toBe('comway');
  });
});

/**
 * CW-118 - Paid label, edición de tuits (<1 h) y Owned Reads (toggles DEFAULT_OFF).
 */
describe('X CW-118: paid label, edición y Owned Reads', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
    clearFeatureOverrides();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    clearFeatureOverrides();
  });

  it('los 3 toggles vienen apagados por defecto y se activan con override', () => {
    expect(isTwitterPaidLabelEnabled()).toBe(false);
    expect(isTwitterTweetEditingEnabled()).toBe(false);
    expect(isTwitterOwnedReadsEnabled()).toBe(false);

    setFeatureOverride('twitter_paid_label', true);
    setFeatureOverride('twitter_tweet_editing', true);
    setFeatureOverride('twitter_owned_reads', true);

    expect(isTwitterPaidLabelEnabled()).toBe(true);
    expect(isTwitterTweetEditingEnabled()).toBe(true);
    expect(isTwitterOwnedReadsEnabled()).toBe(true);
  });

  it('paid label apagado devuelve error que menciona Módulos', async () => {
    const result = await checkTwitterPaidLabel('123456789', 'token');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Módulos');
  });

  it('paid label activo detecta tuit promovido por promoted_metrics', async () => {
    setFeatureOverride('twitter_paid_label', true);
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        data: { id: '123456789', promoted_metrics: { impression_count: 5000, like_count: 20 } },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await checkTwitterPaidLabel('123456789', 'token');
    expect(result.success).toBe(true);
    expect(result.isPaid).toBe(true);
    expect(result.impressions).toBe(5000);
    const call = fetchCalls[0];
    expect(call.url).toContain('/tweets/123456789');
    expect(call.url).toContain('promoted_metrics');
  });

  it('paid label activo sin promoted_metrics devuelve isPaid false', async () => {
    setFeatureOverride('twitter_paid_label', true);
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ data: { id: '123456789' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await checkTwitterPaidLabel('123456789', 'token');
    expect(result.success).toBe(true);
    expect(result.isPaid).toBe(false);
    expect(result.impressions).toBe(0);
  });

  it('edición apagada devuelve error que menciona Módulos', async () => {
    const result = await editTwitterTweet('token', '123456789', 'Nuevo texto');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Módulos');
  });

  it('edición rechaza tuit de más de 1 hora', async () => {
    setFeatureOverride('twitter_tweet_editing', true);
    const oldCreatedAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ data: { id: '123456789', created_at: oldCreatedAt, edit_history_tweet_ids: ['123456789'] } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await editTwitterTweet('token', '123456789', 'Nuevo texto');
    expect(result.success).toBe(false);
    expect(result.error).toContain('primera hora');
    expect(fetchCalls.some(c => c.init?.method === 'POST')).toBe(false);
  });

  it('edición dentro de la hora hace POST /tweets/:id con el nuevo texto', async () => {
    setFeatureOverride('twitter_tweet_editing', true);
    const recentCreatedAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { id: '123456789' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ data: { id: '123456789', created_at: recentCreatedAt } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await editTwitterTweet('token', '123456789', 'Texto corregido');
    expect(result.success).toBe(true);
    expect(result.url).toBe('https://x.com/i/web/status/123456789');
    const editCall = fetchCalls.find(c => c.init?.method === 'POST');
    expect(editCall).toBeDefined();
    expect(editCall!.url).toBe('https://api.twitter.com/2/tweets/123456789');
    const body = JSON.parse(editCall!.init?.body as string);
    expect(body.text).toBe('Texto corregido');
  });

  it('Owned Reads apagado devuelve error que menciona Módulos', async () => {
    const result = await getTwitterOwnedReads('token', '42');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Módulos');
  });

  it('Owned Reads activo suma impresiones de tuits recientes', async () => {
    setFeatureOverride('twitter_owned_reads', true);
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        data: [
          { id: 't1', created_at: '2026-09-17T08:00:00Z', non_public_metrics: { impression_count: 150 } },
          { id: 't2', created_at: '2026-09-17T09:00:00Z', non_public_metrics: { impression_count: 250 } },
          { id: 't3', created_at: '2026-09-17T10:00:00Z' },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await getTwitterOwnedReads('token', '42');
    expect(result.success).toBe(true);
    expect(result.totalImpressions).toBe(400);
    expect(result.tweetCount).toBe(3);
    expect(result.tweets?.[2].impressions).toBe(0);
    const call = fetchCalls[0];
    expect(call.url).toContain('/users/42/tweets');
    expect(call.url).toContain('non_public_metrics');
  });
});

/**
 * CW-121 - Articles longform (draft → aprobación HITL → publish) y community posts
 * (toggle DEFAULT_OFF twitter_articles).
 */
describe('X CW-121: Articles longform y community posts', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
    clearFeatureOverrides();
    db.prepare('DELETE FROM social_inbox_items').run();
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('/articles/') && url.endsWith('/publish')) {
        return new Response(JSON.stringify({ data: { id: 'article_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/articles')) {
        return new Response(JSON.stringify({ data: { id: 'article_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ data: { id: '123456789' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
    clearFeatureOverrides();
  });

  it('toggle OFF por defecto y ON con override', () => {
    expect(isTwitterArticlesEnabled()).toBe(false);
    setFeatureOverride('twitter_articles', true);
    expect(isTwitterArticlesEnabled()).toBe(true);
  });

  it('draft de artículo con toggle OFF devuelve error de Módulos sin llamar a la API', async () => {
    const res = await createTwitterArticleDraft('token', { title: 'Título', contentHtml: '<p>Hola</p>' });
    expect(res.success).toBe(false);
    expect(res.error).toContain('Módulos');
    expect(fetchCalls.length).toBe(0);
  });

  it('draft con toggle ON hace POST /articles con title y content', async () => {
    setFeatureOverride('twitter_articles', true);
    const res = await createTwitterArticleDraft('token', { title: 'Guía SOTA', contentHtml: '<p>Cuerpo</p>' });
    expect(res.success).toBe(true);
    expect(res.articleId).toBe('article_1');
    expect(res.url).toBe('https://x.com/i/article/article_1');
    expect(fetchCalls[0].url).toBe('https://api.twitter.com/2/articles');
    expect(fetchCalls[0].init?.method).toBe('POST');
    const body = JSON.parse(fetchCalls[0].init?.body as string);
    expect(body.title).toBe('Guía SOTA');
    expect(body.content).toBe('<p>Cuerpo</p>');
  });

  it('draft sin título o contenido devuelve error de validación', async () => {
    setFeatureOverride('twitter_articles', true);
    const res = await createTwitterArticleDraft('token', { title: '  ', contentHtml: '<p>x</p>' });
    expect(res.success).toBe(false);
    expect(res.error).toContain('title y contentHtml');
    expect(fetchCalls.length).toBe(0);
  });

  it('draft con HTTP 429 devuelve error de rate limit', async () => {
    setFeatureOverride('twitter_articles', true);
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ title: 'Too Many Requests', detail: 'Rate limit exceeded' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'retry-after': '60' },
      });
    };
    const res = await createTwitterArticleDraft('token', { title: 'T', contentHtml: '<p>x</p>' });
    expect(res.success).toBe(false);
    expect(res.error).toContain('Rate limit');
  });

  it('request de aprobación con toggle OFF devuelve error de Módulos', async () => {
    const res = await requestTwitterArticleApproval({ id: 1 }, { articleId: 'article_1', title: 'Guía' });
    expect(res.success).toBe(false);
    expect(res.error).toContain('Módulos');
  });

  it('request con toggle ON encola ítem pending y NO publica', async () => {
    setFeatureOverride('twitter_articles', true);
    const res = await requestTwitterArticleApproval({ id: 1 }, { articleId: 'article_1', title: 'Guía SOTA' });
    expect(res.success).toBe(true);
    expect(typeof res.reviewItemId).toBe('number');
    expect(fetchCalls.length).toBe(0);
    const item = db
      .prepare('SELECT * FROM social_inbox_items WHERE id = ?')
      .get(res.reviewItemId!) as any;
    expect(item.channel).toBe('twitter');
    expect(item.item_type).toBe('review');
    expect(item.status).toBe('pending');
    expect(item.url).toBe('https://x.com/i/article/article_1');
    expect(JSON.parse(item.raw_json).article_id).toBe('article_1');
  });

  it('publish aprobado hace POST /articles/:id/publish, marca replied y no re-procesa', async () => {
    setFeatureOverride('twitter_articles', true);
    const req = await requestTwitterArticleApproval({ id: 1 }, { articleId: 'article_1', title: 'Guía SOTA' });
    const res = await publishApprovedTwitterArticle('token', req.reviewItemId!);
    expect(res.success).toBe(true);
    expect(res.id).toBe('article_1');
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].init?.method).toBe('POST');
    expect(fetchCalls[0].url).toBe('https://api.twitter.com/2/articles/article_1/publish');
    const item = db
      .prepare('SELECT * FROM social_inbox_items WHERE id = ?')
      .get(req.reviewItemId!) as any;
    expect(item.status).toBe('replied');
    const again = await publishApprovedTwitterArticle('token', req.reviewItemId!);
    expect(again.success).toBe(false);
    expect(again.error).toBe('La solicitud ya fue procesada');
    expect(fetchCalls.length).toBe(1);
  });

  it('publish de ítem inexistente devuelve error', async () => {
    setFeatureOverride('twitter_articles', true);
    const res = await publishApprovedTwitterArticle('token', 999999);
    expect(res.success).toBe(false);
    expect(res.error).toContain('no encontrada');
  });

  it('community post con toggle OFF devuelve error de Módulos', async () => {
    const res = await postToTwitterWithMedia('token', 'Hola comunidad', undefined, undefined, { communityId: 'comm_1' });
    expect(res.success).toBe(false);
    expect(res.error).toContain('Módulos');
    expect(fetchCalls.length).toBe(0);
  });

  it('community post con toggle ON envía community_id y share_with_followers', async () => {
    setFeatureOverride('twitter_articles', true);
    const res = await postToTwitterWithMedia('token', 'Hola comunidad', undefined, undefined, { communityId: 'comm_1', shareWithFollowers: true });
    expect(res.success).toBe(true);
    const tweetCall = fetchCalls.find(c => c.url.includes('/tweets'));
    expect(tweetCall).toBeDefined();
    const body = JSON.parse(tweetCall!.init?.body as string);
    expect(body.community_id).toBe('comm_1');
    expect(body.share_with_followers).toBe(true);
  });
});
