/**
 * instagram-comments-inbox.test.ts - Tests for the Instagram comments bandeja.
 *
 * Covers the connector (panel/src/instagram-comments.ts): listing media and
 * comments via the Meta Graph API, replying to a comment through
 * POST /{comment-id}/replies, hiding a comment through POST /{comment-id}
 * (hide=true), error handling, and the instagramCommentsPage view rendering
 * (Responder/Ocultar actions, voseo copy, no georeferencing).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

/**
 * Ensures required secrets are present before importing view code that reads them.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import {
  listInstagramMedia,
  listInstagramComments,
  replyToInstagramComment,
  hideInstagramComment,
} from './instagram-comments';
import { instagramCommentsPage } from './views';

const originalFetch = global.fetch;

/**
 * Instagram Comments Inbox - Connector and view tests.
 *
 * Uses a global fetch mock to exercise the Meta Graph API endpoints without
 * real network calls, mirroring the LinkedIn comments bandeja contract.
 */
describe('Instagram comments inbox', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('/media?') && !url.includes('/comments')) {
        return new Response(JSON.stringify({
          data: [
            { id: 'media_1', caption: 'Lanzamiento de temporada', media_type: 'IMAGE', permalink: 'https://instagram.com/p/media_1', timestamp: '2026-10-01T12:00:00Z' },
            { id: 'media_2', media_type: 'REELS', timestamp: '2026-10-05T12:00:00Z' },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/comments?')) {
        return new Response(JSON.stringify({
          data: [
            {
              id: 'comment_1', text: '¡Genial!', username: 'fan.ok', timestamp: '2026-10-10T10:00:00Z', hidden: false,
              replies: { data: [{ id: 'reply_1', text: 'Gracias 😊', username: 'marca', timestamp: '2026-10-10T11:00:00Z' }] },
            },
            { id: 'comment_2', text: 'Spam molesto', username: 'spam.bots', timestamp: '2026-10-11T09:00:00Z', hidden: true },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (init?.method === 'POST' && url.includes('/replies')) {
        return new Response(JSON.stringify({ id: 'reply_new_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ error: { message: 'unexpected call' } }), { status: 400 });
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('lista publicaciones recientes de la cuenta business', async () => {
    const media = await listInstagramMedia('token', 'IG123');
    expect(media).toHaveLength(2);
    expect(media[0]).toEqual({
      id: 'media_1',
      caption: 'Lanzamiento de temporada',
      mediaType: 'IMAGE',
      permalink: 'https://instagram.com/p/media_1',
      timestamp: '2026-10-01T12:00:00Z',
    });
    expect(media[1].caption).toBeUndefined();
    const call = fetchCalls[0];
    expect(call.url).toContain('https://graph.facebook.com/v18.0/IG123/media');
    expect(call.url).toContain(encodeURIComponent('id,caption,media_type,permalink,timestamp'));
  });

  it('rechaza listar publicaciones sin ID de cuenta', async () => {
    await expect(listInstagramMedia('token', '')).rejects.toThrow('Falta el ID de la cuenta');
  });

  it('lista comentarios con estado oculto y respuestas anidadas', async () => {
    const comments = await listInstagramComments('token', 'media_1');
    expect(comments).toHaveLength(2);
    expect(comments[0].id).toBe('comment_1');
    expect(comments[0].hidden).toBe(false);
    expect(comments[0].replies).toHaveLength(1);
    expect(comments[0].replies![0].id).toBe('reply_1');
    expect(comments[1].hidden).toBe(true);
    const call = fetchCalls[0];
    expect(call.url).toContain('https://graph.facebook.com/v18.0/media_1/comments');
    expect(call.url).toContain('hidden');
    expect(call.url).toContain('replies');
  });

  it('rechaza listar comentarios sin ID de media', async () => {
    await expect(listInstagramComments('token', '')).rejects.toThrow('Falta el ID del media');
  });

  it('responde un comentario via POST /{comment-id}/replies', async () => {
    const result = await replyToInstagramComment('token', 'comment_1', '  ¡Gracias por el comentario! ');
    expect(result.id).toBe('reply_new_1');
    const call = fetchCalls[0];
    expect(call.init?.method).toBe('POST');
    expect(call.url).toContain('https://graph.facebook.com/v18.0/comment_1/replies');
    expect(call.url).toContain('message=');
    expect(new URL(call.url).searchParams.get('message')).toBe('¡Gracias por el comentario!');
    expect(call.url).toContain('access_token=token');
  });

  it('rechaza respuesta vacía', async () => {
    await expect(replyToInstagramComment('token', 'comment_1', '   ')).rejects.toThrow('La respuesta no puede estar vacía.');
    expect(fetchCalls).toHaveLength(0);
  });

  it('oculta un comentario via POST /{comment-id} con hide=true', async () => {
    const result = await hideInstagramComment('token', 'comment_2');
    expect(result.id).toBe('comment_2');
    const call = fetchCalls[0];
    expect(call.init?.method).toBe('POST');
    expect(call.url).toContain('https://graph.facebook.com/v18.0/comment_2?');
    expect(call.url).toContain('hide=true');
    expect(call.url).toContain('access_token=token');
  });

  it('propaga errores de la Graph API con mensaje claro', async () => {
    (global.fetch as any) = async () => new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token.' } }), { status: 400 });
    await expect(listInstagramComments('bad-token', 'media_1')).rejects.toThrow('Invalid OAuth access token.');
    await expect(replyToInstagramComment('bad-token', 'comment_1', 'hola')).rejects.toThrow('Invalid OAuth access token.');
    await expect(hideInstagramComment('bad-token', 'comment_1')).rejects.toThrow('Invalid OAuth access token.');
  });

  it('propaga errores HTTP sin cuerpo JSON', async () => {
    (global.fetch as any) = async () => new Response('Service Unavailable', { status: 503 });
    await expect(listInstagramMedia('token', 'IG123')).rejects.toThrow('Instagram: HTTP 503');
  });

  it('la vista renderiza acciones Responder y Ocultar con voseo', () => {
    const accounts = [{ id: 1, name: 'Marca principal', instagram_id: 'IG123', status: 'active' }];
    const html = instagramCommentsPage({ username: 'op', role: 'admin' }, accounts, {
      accountId: '1',
      media: [{ id: 'media_1', caption: 'Lanzamiento de temporada', mediaType: 'IMAGE' }],
      mediaId: 'media_1',
      comments: [
        { id: 'comment_1', username: 'fan.ok', text: '¡Genial!', created: '2026-10-10T10:00:00Z', hidden: false },
        { id: 'comment_2', username: 'spam.bots', text: 'Spam molesto', created: '2026-10-11T09:00:00Z', hidden: true },
      ],
    });
    expect(html).toContain('Comentarios de Instagram');
    expect(html).toContain('/admin/instagram/comments/reply');
    expect(html).toContain('/admin/instagram/comments/hide');
    expect(html).toContain('Escribí tu respuesta…');
    expect(html).toContain('Seleccioná una cuenta…');
    expect(html).toContain('Elegí una publicación…');
    expect(html).toContain('Oculto');
    expect(html).toContain('¿Ocultar este comentario?');
    // No georeferencing in visible copy (word-boundary match: the layout
    // skip-link says "Saltar al contenido", which is not a place mention).
    expect(html.toLowerCase()).not.toMatch(/\bargentina\b/);
    expect(html.toLowerCase()).not.toMatch(/\bparaguay\b/);
    expect(html.toLowerCase()).not.toMatch(/\bsalta\b/);
  });

  it('la vista muestra toasts de error y éxito', () => {
    const html = instagramCommentsPage({ username: 'op', role: 'admin' }, [], {
      error: 'Token expirado',
      success: undefined,
    });
    expect(html).toContain('alert error');
    expect(html).toContain('Token expirado');
    const htmlOk = instagramCommentsPage({ username: 'op', role: 'admin' }, [], {
      success: 'Respuesta publicada',
    });
    expect(htmlOk).toContain('alert success');
    expect(htmlOk).toContain('Respuesta publicada');
  });
});
