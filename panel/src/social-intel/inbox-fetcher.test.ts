/**
 * inbox-fetcher.test.ts - Unit tests for the social inbox fetchers.
 *
 * Mocks global fetch (NEVER hits real networks) and verifies, per network:
 * - real items are mapped and persisted (dedupe by external_item_id)
 * - platforms whose API does not expose inbox are reported as 'unsupported'
 *   with a clear explanation, never faked
 * - token/permission failures surface as 'error' results
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'bun:test';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
  process.env.LINKEDIN_API_BASE_URL = 'https://api.linkedin.test';
});

import { db } from '../db';
import {
  createLinkedInAccount,
  createTwitterAccount,
  createFacebookAccount,
  createInstagramAccount,
  createBlueskyAccount,
  createTiktokAccount,
  createPinterestAccount,
  createGoogleBusinessAccount,
  createManualDraft,
  getSocialInboxItems,
} from '../db';
import { fetchAllInboxes, fetchInboxForAccount } from './inbox-fetcher';

const originalFetch = global.fetch;

function json(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Social inbox fetchers', () => {
  let calls: string[] = [];

  beforeEach(() => {
    calls = [];
    db.prepare('DELETE FROM social_inbox_items').run();
    db.prepare('DELETE FROM publications').run();
    db.prepare('DELETE FROM drafts').run();
    db.prepare('DELETE FROM linkedin_accounts').run();
    db.prepare('DELETE FROM twitter_accounts').run();
    db.prepare('DELETE FROM facebook_accounts').run();
    db.prepare('DELETE FROM instagram_accounts').run();
    db.prepare('DELETE FROM bluesky_accounts').run();
    db.prepare('DELETE FROM tiktok_accounts').run();
    db.prepare('DELETE FROM pinterest_accounts').run();
    db.prepare('DELETE FROM google_business_accounts').run();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('trae menciones y respuestas de Bluesky y las guarda', async () => {
    createBlueskyAccount({
      handle: 'comway.bsky.social',
      did: 'did:plc:abc',
      accessToken: 'bsky-token',
      service: 'https://bsky.social',
    }, true);

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);
      return json({
        notifications: [
          {
            uri: 'at://did:plc:other/app.bsky.feed.post/rkey1',
            reason: 'mention',
            author: { did: 'did:plc:other', handle: 'otro.bsky.social', displayName: 'Otro Usuario' },
            record: { text: 'Hola, consulta por el servicio' },
          },
          {
            uri: 'at://did:plc:other/app.bsky.feed.post/rkey2',
            reason: 'reply',
            author: { did: 'did:plc:other', handle: 'otro.bsky.social' },
            record: { text: 'Gracias por la data' },
          },
          {
            uri: 'at://did:plc:other/app.bsky.feed.post/rkey3',
            reason: 'repost',
            author: { did: 'did:plc:other', handle: 'otro.bsky.social' },
            record: {},
          },
        ],
      });
    }) as any;

    const results = await fetchAllInboxes();
    expect(calls.some(u => u.includes('app.bsky.notification.listNotifications'))).toBe(true);
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('fetched');
    expect(results[0].fetched).toBe(2); // repost filtrado
    expect(results[0].saved).toBe(2);

    const items = getSocialInboxItems({ channel: 'bluesky' });
    expect(items.length).toBe(2);
    expect(items[0].item_type).toBe('mention');
    expect(items[0].author_handle).toBe('otro.bsky.social');
    expect(items[0].url).toBe('https://bsky.app/profile/did:plc:other/post/rkey1');
  });

  it('trae menciones de X vía users/me + mentions', async () => {
    createTwitterAccount('Comway', 'comway', 'tw-token', undefined, new Date(Date.now() + 86400000).toISOString(), true);

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);
      if (url.endsWith('/users/me')) return json({ data: { id: '42', username: 'comway' } });
      return json({
        data: [{ id: '900', text: '@comway ¿hacen instalaciones?', author_id: '7' }],
        includes: { users: [{ id: '7', username: 'cliente', name: 'Cliente Final' }] },
      });
    }) as any;

    const results = await fetchAllInboxes();
    expect(calls.some(u => u.includes('api.twitter.com/2/users/me'))).toBe(true);
    expect(calls.some(u => u.includes('/users/42/mentions'))).toBe(true);
    expect(results[0].status).toBe('fetched');
    expect(results[0].note).toContain('mensajes privados');
    expect(results[0].saved).toBe(1);

    const items = getSocialInboxItems({ channel: 'twitter' });
    expect(items[0].item_type).toBe('mention');
    expect(items[0].url).toBe('https://x.com/cliente/status/900');
    expect(items[0].author_name).toBe('Cliente Final');
  });

  it('marca error de X cuando faltan scopes y no guarda nada', async () => {
    createTwitterAccount('Comway', 'comway', 'tw-bad-token', undefined, new Date(Date.now() + 86400000).toISOString(), true);

    global.fetch = (async (input: RequestInfo | URL) => {
      calls.push(typeof input === 'string' ? input : input.toString());
      return json({ error: 'Forbidden', message: 'no autorizado' }, 403);
    }) as any;

    const results = await fetchAllInboxes();
    expect(results[0].status).toBe('error');
    expect(results[0].error).toContain('403');
    expect(getSocialInboxItems({ channel: 'twitter' }).length).toBe(0);
  });

  it('trae comentarios y DMs de la página de Facebook (DM opcional)', async () => {
    createFacebookAccount({
      name: 'Comway FB',
      pageId: '123456',
      pageAccessToken: 'fb-page-token',
      userAccessToken: 'fb-user-token',
    }, true);

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);
      if (url.includes('/conversations')) {
        return json({
          data: [
            {
              id: 'conv1',
              messages: {
                data: [
                  { id: 'm1', message: 'Precio del plan?', from: { id: '999', name: 'María' } },
                  { id: 'm2', message: 'Te paso info', from: { id: '123456', name: 'Comway FB' } },
                ],
              },
            },
          ],
        });
      }
      return json({
        data: [
          {
            id: 'post1',
            message: 'Novedades',
            comments: {
              data: [
                { id: 'c1', message: 'Buenísimo', from: { id: '999', name: 'María' } },
              ],
            },
          },
        ],
      });
    }) as any;

    const results = await fetchAllInboxes();
    expect(calls.some(u => u.includes('graph.facebook.com/v18.0/123456/posts'))).toBe(true);
    expect(calls.some(u => u.includes('/conversations'))).toBe(true);
    expect(results[0].status).toBe('fetched');
    expect(results[0].fetched).toBe(2); // 1 comentario + 1 DM (el propio de la página se saltea)

    const items = getSocialInboxItems({ channel: 'facebook_page' });
    expect(items.some(i => i.item_type === 'comment' && i.external_item_id === 'fb_c1')).toBe(true);
    expect(items.some(i => i.item_type === 'dm' && i.external_item_id === 'fb_dm_m1')).toBe(true);
    expect(items.some(i => i.external_item_id === 'fb_dm_m2')).toBe(false);
  });

  it('Facebook: sin permiso pages_messaging igual trae comentarios', async () => {
    createFacebookAccount({
      name: 'Comway FB',
      pageId: '123456',
      pageAccessToken: 'fb-page-token',
    }, true);

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);
      if (url.includes('/conversations')) {
        return json({ error: { message: 'Esta solicitud requiere el permiso pages_messaging', type: 'OAuthException', code: 200 } }, 403);
      }
      return json({ data: [{ id: 'post1', comments: { data: [{ id: 'c9', message: 'Ok', from: { id: '5', name: 'Juan' } }] } }] });
    }) as any;

    const results = await fetchAllInboxes();
    expect(results[0].status).toBe('fetched');
    expect(results[0].fetched).toBe(1);
    expect(results[0].note).toContain('pages_messaging');
  });

  it('trae comentarios de Instagram del usuario de negocio', async () => {
    createInstagramAccount({
      name: 'Comway IG',
      instagramId: '1784',
      accessToken: 'ig-token',
    }, true);

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);
      return json({
        data: [
          {
            id: 'media1',
            caption: 'Foto',
            comments: { data: [{ id: 'ic1', text: '¿Envían a domicilio?', username: 'cliente_ig' }] },
          },
        ],
      });
    }) as any;

    const results = await fetchAllInboxes();
    expect(calls.some(u => u.includes('graph.facebook.com/v18.0/1784/media'))).toBe(true);
    expect(results[0].status).toBe('fetched');
    expect(results[0].note).toContain('mensajes privados');

    const items = getSocialInboxItems({ channel: 'instagram' });
    expect(items.length).toBe(1);
    expect(items[0].external_item_id).toBe('ig_ic1');
    expect(items[0].author_handle).toBe('cliente_ig');
  });

  it('trae comentarios de LinkedIn de las publicaciones recientes', async () => {
    const account = createLinkedInAccount(
      'Comway LI', 'personal', 'li-1', 'https://linkedin.com/in/comway',
      'li-token', 'li-refresh',
      new Date(Date.now() + 86400000).toISOString(),
      'r_liteprofile w_member_social',
    );
    const draft = createManualDraft({ title: 'Post', content: 'Contenido', content_type: 'post' });
    db.prepare(`
      INSERT INTO publications (draft_id, channel, account_id, scheduled_at, status, external_id, url)
      VALUES (?, 'linkedin_personal', ?, datetime('now'), 'success', 'urn:li:share:700', 'https://linkedin.com/feed/update/urn:li:share:700')
    `).run(draft.id, account.id);

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);
      return json({
        elements: [
          { $URN: 'urn:li:comment:(700,1)', actor: 'urn:li:person:abc', message: { text: 'Interesante propuesta' }, created: { time: 1720000000000 } },
        ],
      });
    }) as any;

    const results = await fetchAllInboxes();
    expect(calls.some(u => u.includes('api.linkedin.test/v2/socialActions/urn%3Ali%3Ashare%3A700/comments'))).toBe(true);
    expect(results[0].status).toBe('fetched');
    expect(results[0].note).toContain('mensajes privados');

    const items = getSocialInboxItems({ channel: 'linkedin_personal' });
    expect(items.length).toBe(1);
    expect(items[0].external_item_id).toBe('li_urn:li:comment:(700,1)');
    expect(items[0].content).toBe('Interesante propuesta');
    expect(items[0].url).toContain('linkedin.com/feed/update');
  });

  it('trae reseñas de Google Business como items de tipo review', async () => {
    createGoogleBusinessAccount({
      name: 'Comway GBP',
      locationId: 'loc-1',
      accessToken: 'gmb-token',
    }, true);

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);
      return json({
        reviews: [
          {
            reviewId: 'rev1',
            reviewer: { displayName: 'Cliente Google' },
            starRating: 'FIVE',
            comment: 'Excelente atención',
          },
        ],
      });
    }) as any;

    const results = await fetchAllInboxes();
    expect(calls.some(u => u.includes('mybusiness.googleapis.com/v4/accounts/-/locations/loc-1/reviews'))).toBe(true);
    expect(results[0].status).toBe('fetched');
    expect(results[0].note).toContain('mensajes privados');

    const items = getSocialInboxItems({ channel: 'google_business' });
    expect(items.length).toBe(1);
    expect(items[0].item_type).toBe('review');
    expect(items[0].external_item_id).toBe('gmb_rev1');
  });

  it('marca TikTok como no soportado por la API, sin datos falsos', async () => {
    createTiktokAccount({ name: 'Comway TT', openId: 'tt-1', accessToken: 'tt-token' }, true);

    global.fetch = (async (input: RequestInfo | URL) => {
      calls.push(typeof input === 'string' ? input : input.toString());
      return json({});
    }) as any;

    const results = await fetchAllInboxes();
    expect(calls.length).toBe(0); // no se llama a ninguna API
    expect(results[0].status).toBe('unsupported');
    expect(results[0].note).toContain('TikTok');
    expect(results[0].note).toContain('aprobación especial');
    expect(results[0].fetched).toBe(0);
    expect(getSocialInboxItems({ channel: 'tiktok' }).length).toBe(0);
  });

  it('marca Pinterest como no soportado por la API', async () => {
    createPinterestAccount({ name: 'Comway PIN', accessToken: 'pin-token' }, true);

    const results = await fetchAllInboxes();
    expect(results[0].status).toBe('unsupported');
    expect(results[0].note).toContain('Pinterest');
    expect(results[0].note).toContain('API v5');
  });

  it('fetchInboxForAccount devuelve los items sin doble guardado', async () => {
    const account = createBlueskyAccount({
      handle: 'comway.bsky.social',
      did: 'did:plc:abc',
      accessToken: 'bsky-token',
      service: 'https://bsky.social',
    }, true);

    global.fetch = (async () => json({
      notifications: [
        {
          uri: 'at://did:plc:x/app.bsky.feed.post/r1',
          reason: 'mention',
          author: { did: 'did:plc:x', handle: 'x.bsky.social' },
          record: { text: 'Hola' },
        },
      ],
    })) as any;

    const items = await fetchInboxForAccount('bluesky', account.id);
    expect(items.length).toBe(1);
    expect(getSocialInboxItems({ channel: 'bluesky' }).length).toBe(0); // fetch directo no persiste
  });

  it('deduplica items por external_item_id al persistir', async () => {
    createBlueskyAccount({
      handle: 'comway.bsky.social',
      did: 'did:plc:abc',
      accessToken: 'bsky-token',
      service: 'https://bsky.social',
    }, true);

    global.fetch = (async () => json({
      notifications: [
        {
          uri: 'at://did:plc:x/app.bsky.feed.post/r1',
          reason: 'mention',
          author: { did: 'did:plc:x', handle: 'x.bsky.social' },
          record: { text: 'Hola' },
        },
      ],
    })) as any;

    await fetchAllInboxes();
    await fetchAllInboxes();
    const items = getSocialInboxItems({ channel: 'bluesky' });
    expect(items.length).toBe(1);
    expect(items[0].content).toBe('Hola');
  });
});
