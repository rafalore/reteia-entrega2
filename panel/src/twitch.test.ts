/**
 * twitch.test.ts - Unit tests for the Twitch connector
 *
 * Exercises OAuth URL generation, token exchange, user/channel/stream lookups,
 * clip creation, chat publishing and EventSub helpers against a mocked
 * globalThis.fetch. No database modules are mocked.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  getTwitchAuthUrl,
  exchangeTwitchCode,
  refreshTwitchToken,
  getTwitchUser,
  getTwitchChannelInfo,
  fetchTwitchStreamStatus,
  createTwitchClip,
  publishToTwitch,
  fetchTwitchEventSubSubscriptions,
  subscribeTwitchChatMessages,
  testTwitchConnection,
  formatTwitchError,
  isTwitchClipFactoryEnabled,
  parseTwitchDuration,
  listTwitchVods,
  proposeTwitchVodClips,
  requestTwitchClipApproval,
  approveTwitchClip,
} from './twitch';
import { setFeatureOverride, clearFeatureOverrides, getSocialInboxItemById } from './db';

const originalFetch = globalThis.fetch;

describe('Twitch connector', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
    (globalThis.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });

      if (url.includes('/oauth2/token')) {
        return new Response(JSON.stringify({
          access_token: 'access-123',
          refresh_token: 'refresh-456',
          expires_in: 3600,
          scope: ['chat:edit', 'chat:read'],
          token_type: 'bearer',
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/helix/users')) {
        return new Response(JSON.stringify({
          data: [{
            id: 'user-123',
            login: 'reteia',
            display_name: 'Reteia',
            broadcaster_type: 'partner',
            profile_image_url: 'https://example.com/avatar.png',
            email: 'test@example.com',
          }],
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/helix/channels')) {
        return new Response(JSON.stringify({
          data: [{
            broadcaster_id: 'user-123',
            broadcaster_login: 'reteia',
            broadcaster_name: 'Reteia',
            game_name: 'Just Chatting',
            title: 'Stream de prueba',
            language: 'es',
          }],
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/helix/streams')) {
        return new Response(JSON.stringify({
          data: [{
            id: 'stream-123',
            user_id: 'user-123',
            user_login: 'reteia',
            user_name: 'Reteia',
            game_name: 'Just Chatting',
            title: 'Stream de prueba',
            viewer_count: 42,
            started_at: '2026-08-24T00:00:00Z',
            language: 'es',
            thumbnail_url: 'https://example.com/thumb.jpg',
          }],
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/helix/clips')) {
        return new Response(JSON.stringify({
          data: [{
            id: 'clip-123',
            url: 'https://clips.twitch.tv/clip-123',
            embed_url: 'https://clips.twitch.tv/embed?clip=clip-123',
            broadcaster_id: 'user-123',
            creator_id: 'user-123',
            title: 'Clip de prueba',
          }],
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/helix/chat/messages')) {
        return new Response(JSON.stringify({ data: { message_id: 'msg-123' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/eventsub/subscriptions')) {
        return new Response(JSON.stringify({
          data: [{ id: 'sub-123', type: 'channel.chat.message', status: 'enabled', condition: { broadcaster_user_id: 'user-123' } }],
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('genera la URL de autorización', () => {
    const url = getTwitchAuthUrl('state-abc', 'chat:read chat:edit', 'client-id-123', 'http://localhost/callback');
    expect(url).toContain('https://id.twitch.tv/oauth2/authorize');
    expect(url).toContain('client_id=client-id-123');
    expect(url).toContain('redirect_uri=http%3A%2F%2Flocalhost%2Fcallback');
    expect(url).toContain('response_type=code');
    expect(url).toContain('scope=chat%3Aread+chat%3Aedit');
    expect(url).toContain('state=state-abc');
  });

  it('intercambia un código por tokens', async () => {
    const result = await exchangeTwitchCode('code-xyz', 'client-id', 'client-secret', 'http://localhost/callback');
    expect(result.success).toBe(true);
    expect(result.data?.access_token).toBe('access-123');
    expect(result.data?.refresh_token).toBe('refresh-456');
    expect(result.data?.scope).toContain('chat:edit');
    expect(fetchCalls[0].url).toBe('https://id.twitch.tv/oauth2/token');
    const body = new URLSearchParams(fetchCalls[0].init?.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('code-xyz');
  });

  it('refresca un token', async () => {
    const result = await refreshTwitchToken('refresh-456', 'client-id', 'client-secret');
    expect(result.success).toBe(true);
    expect(result.data?.access_token).toBe('access-123');
    const body = new URLSearchParams(fetchCalls[0].init?.body as string);
    expect(body.get('grant_type')).toBe('refresh_token');
  });

  it('obtiene el usuario autenticado', async () => {
    const result = await getTwitchUser('token', 'client-id');
    expect(result.success).toBe(true);
    expect(result.data?.login).toBe('reteia');
    expect(result.data?.id).toBe('user-123');
  });

  it('obtiene información del canal', async () => {
    const result = await getTwitchChannelInfo('token', 'client-id', 'user-123');
    expect(result.success).toBe(true);
    expect(result.data?.broadcaster_name).toBe('Reteia');
  });

  it('indica que falta broadcaster_id para el canal', async () => {
    const result = await getTwitchChannelInfo('token', 'client-id', undefined);
    expect(result.success).toBe(false);
    expect(result.error).toContain('broadcaster_id');
  });

  it('consulta el estado del stream', async () => {
    const result = await fetchTwitchStreamStatus('token', 'client-id', 'user-123');
    expect(result.success).toBe(true);
    expect(result.data?.viewer_count).toBe(42);
  });

  it('crea un clip', async () => {
    const result = await createTwitchClip('token', 'client-id', 'user-123');
    expect(result.success).toBe(true);
    expect(result.data?.url).toContain('clip-123');
  });

  it('publica un mensaje en el chat', async () => {
    const result = await publishToTwitch(
      {
        access_token: 'token',
        client_id: 'client-id',
        broadcaster_id: 'user-123',
        login: 'reteia',
        scopes: 'chat:edit chat:read',
      },
      'Hola Twitch'
    );
    expect(result.success).toBe(true);
    expect(result.data?.sent).toBe(true);
    const chatCall = fetchCalls.find(c => c.url.includes('/helix/chat/messages'));
    expect(chatCall).toBeTruthy();
    const body = JSON.parse(chatCall!.init?.body as string);
    expect(body.broadcaster_id).toBe('user-123');
    expect(body.message).toBe('Hola Twitch');
  });

  it('usa clip como fallback cuando no tiene permiso de chat', async () => {
    const result = await publishToTwitch(
      {
        access_token: 'token',
        client_id: 'client-id',
        broadcaster_id: 'user-123',
        login: 'reteia',
        scopes: 'channel:manage:clips',
      },
      'Hola Twitch'
    );
    expect(result.success).toBe(true);
    expect(result.data?.clipUrl).toContain('clip-123');
  });

  it('lista suscripciones de EventSub', async () => {
    const result = await fetchTwitchEventSubSubscriptions('token', 'client-id');
    expect(result.success).toBe(true);
    expect(result.data?.length).toBe(1);
    expect(result.data?.[0].type).toBe('channel.chat.message');
  });

  it('se suscribe a mensajes de chat vía EventSub', async () => {
    const result = await subscribeTwitchChatMessages('token', 'client-id', 'user-123', 'session-abc');
    expect(result.success).toBe(true);
    const call = fetchCalls.find(c => c.url.includes('/eventsub/subscriptions') && c.init?.method === 'POST');
    expect(call).toBeTruthy();
    const body = JSON.parse(call!.init?.body as string);
    expect(body.type).toBe('channel.chat.message');
    expect(body.transport.session_id).toBe('session-abc');
  });

  it('falla la suscripción si falta broadcaster_id', async () => {
    const result = await subscribeTwitchChatMessages('token', 'client-id', undefined, 'session-abc');
    expect(result.success).toBe(false);
    expect(result.error).toContain('broadcaster_id');
  });

  it('testea la conexión exitosamente', async () => {
    const result = await testTwitchConnection({
      access_token: 'token',
      client_id: 'client-id',
      broadcaster_id: 'user-123',
      login: 'reteia',
    });
    expect(result.success).toBe(true);
    expect(result.message).toContain('Reteia');
  });

  it('falla el test sin access_token', async () => {
    const result = await testTwitchConnection({
      access_token: '',
      client_id: 'client-id',
      broadcaster_id: 'user-123',
      login: 'reteia',
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain('MISSING_ACCESS_TOKEN');
  });

  it('formatea errores de la API de Twitch', () => {
    expect(formatTwitchError({ message: 'Not found' }, 404)).toContain('Not found');
    expect(formatTwitchError({ error: 'Unauthorized' }, 401)).toContain('Unauthorized');
    expect(formatTwitchError({}, 500)).toContain('Twitch API error 500');
  });

  it('maneja error 401 en exchangeTwitchCode', async () => {
    (globalThis.fetch as any) = async () => {
      return new Response(JSON.stringify({ error: 'Unauthorized', error_description: 'Invalid client' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const result = await exchangeTwitchCode('bad-code', 'client-id', 'client-secret', 'http://localhost/callback');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Invalid client');
  });
});

describe('Twitch clip factory (CW-116)', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
    clearFeatureOverrides();
    (globalThis.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('/helix/videos')) {
        return new Response(JSON.stringify({
          data: [{
            id: 'vod-123',
            title: 'Stream de ayer',
            url: 'https://www.twitch.tv/videos/vod-123',
            duration: '1h30m',
            view_count: 1200,
            created_at: '2026-09-16T20:00:00Z',
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/helix/clips')) {
        return new Response(JSON.stringify({
          data: [{
            id: 'clip-123',
            url: 'https://clips.twitch.tv/clip-123',
            embed_url: 'https://clips.twitch.tv/embed?clip=clip-123',
            broadcaster_id: 'user-123',
            creator_id: 'user-123',
            title: 'Clip de prueba',
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearFeatureOverrides();
  });

  it('CW-116: toggle twitch_clip_factory apagado por defecto y activable', () => {
    expect(isTwitchClipFactoryEnabled()).toBe(false);
    setFeatureOverride('twitch_clip_factory', true);
    expect(isTwitchClipFactoryEnabled()).toBe(true);
  });

  it('CW-116: parseTwitchDuration maneja formatos de la API', () => {
    expect(parseTwitchDuration('1h30m')).toBe(5400);
    expect(parseTwitchDuration('45m10s')).toBe(2710);
    expect(parseTwitchDuration('90')).toBe(90);
    expect(parseTwitchDuration(120)).toBe(120);
    expect(parseTwitchDuration('')).toBe(0);
    expect(parseTwitchDuration(undefined)).toBe(0);
  });

  it('CW-116: listTwitchVods consulta /helix/videos con type=archive y parsea duración', async () => {
    const result = await listTwitchVods('token', { clientId: 'client-id', userId: 'user-123', limit: 10 });
    expect(result.success).toBe(true);
    expect(result.data).toHaveLength(1);
    expect(result.data![0].id).toBe('vod-123');
    expect(result.data![0].durationSec).toBe(5400);
    expect(result.data![0].view_count).toBe(1200);
    const call = fetchCalls[0];
    expect(call.url).toContain('https://api.twitch.tv/helix/videos?');
    expect(call.url).toContain('user_id=user-123');
    expect(call.url).toContain('type=archive');
    expect(call.url).toContain('first=10');
  });

  it('CW-116: proposeTwitchVodClips propone segmentos espaciados sin solapar', () => {
    const vod = { id: 'vod-123', title: 'Stream', url: 'https://www.twitch.tv/videos/vod-123', durationSec: 3600 };
    const proposals = proposeTwitchVodClips(vod);
    expect(proposals).toHaveLength(3);
    for (const p of proposals) {
      expect(p.endSec - p.startSec).toBe(60);
      expect(p.startSec).toBeGreaterThanOrEqual(0);
      expect(p.endSec).toBeLessThanOrEqual(3600);
    }
    expect(proposals[1].startSec).toBeGreaterThan(proposals[0].startSec);
    expect(proposals[2].startSec).toBeGreaterThan(proposals[1].startSec);
    // 5% de margen al inicio del VOD
    expect(proposals[0].startSec).toBe(180);
  });

  it('CW-116: proposeTwitchVodClips devuelve un clip centrado para VODs cortos y vacío si no entra', () => {
    const short = { id: 'v1', title: 'Corto', url: '', durationSec: 90 };
    const one = proposeTwitchVodClips(short);
    expect(one).toHaveLength(1);
    expect(one[0].endSec - one[0].startSec).toBe(60);
    const tiny = { id: 'v2', title: 'Mínimo', url: '', durationSec: 30 };
    expect(proposeTwitchVodClips(tiny)).toHaveLength(0);
  });

  it('CW-116: requestTwitchClipApproval rechaza con el toggle OFF', async () => {
    const result = await requestTwitchClipApproval(
      { id: 1, access_token: 'token', client_id: 'client-id', broadcaster_id: 'user-123' },
      { id: 'vod-123', title: 'Stream', url: 'https://www.twitch.tv/videos/vod-123', durationSec: 3600 },
      { vodId: 'vod-123', vodTitle: 'Stream', startSec: 180, endSec: 240, title: 'Stream · clip 1' }
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Módulos');
  });

  it('CW-116: requestTwitchClipApproval encola ítem review pending sin crear clip', async () => {
    setFeatureOverride('twitch_clip_factory', true);
    const vod = { id: 'vod-123', title: 'Stream', url: 'https://www.twitch.tv/videos/vod-123', durationSec: 3600 };
    const proposal = proposeTwitchVodClips(vod)[0];
    const result = await requestTwitchClipApproval(
      { id: 1, access_token: 'token', client_id: 'client-id', broadcaster_id: 'user-123' },
      vod,
      proposal
    );
    expect(result.success).toBe(true);
    const item = getSocialInboxItemById(result.data!.reviewItemId);
    expect(item).toBeDefined();
    expect(item!.channel).toBe('twitch');
    expect(item!.item_type).toBe('review');
    expect(item!.status).toBe('pending');
    expect(item!.external_item_id).toBe(`clip:vod-123:${proposal.startSec}`);
    const raw = JSON.parse(item!.raw_json!);
    expect(raw.proposal.startSec).toBe(proposal.startSec);
    // HITL: aún no se llamó a la API de clips
    expect(fetchCalls.some(c => c.url.includes('/helix/clips'))).toBe(false);
  });

  it('CW-116: approveTwitchClip crea el clip y marca el ítem replied', async () => {
    setFeatureOverride('twitch_clip_factory', true);
    const vod = { id: 'vod-123', title: 'Stream', url: 'https://www.twitch.tv/videos/vod-123', durationSec: 3600 };
    const request = await requestTwitchClipApproval(
      { id: 1, access_token: 'token', client_id: 'client-id', broadcaster_id: 'user-123' },
      vod,
      proposeTwitchVodClips(vod)[0]
    );
    expect(request.success).toBe(true);

    const result = await approveTwitchClip(
      { access_token: 'token', client_id: 'client-id', broadcaster_id: 'user-123' },
      request.data!.reviewItemId
    );
    expect(result.success).toBe(true);
    expect(result.data!.url).toContain('clip-123');
    expect(fetchCalls.some(c => c.url.includes('/helix/clips'))).toBe(true);
    expect(getSocialInboxItemById(request.data!.reviewItemId)!.status).toBe('replied');
  });

  it('CW-116: approveTwitchClip rechaza ítems ya procesados', async () => {
    setFeatureOverride('twitch_clip_factory', true);
    const vod = { id: 'vod-123', title: 'Stream', url: 'https://www.twitch.tv/videos/vod-123', durationSec: 3600 };
    const request = await requestTwitchClipApproval(
      { id: 1, access_token: 'token', client_id: 'client-id', broadcaster_id: 'user-123' },
      vod,
      proposeTwitchVodClips(vod)[1]
    );
    expect(request.success).toBe(true);
    const first = await approveTwitchClip(
      { access_token: 'token', client_id: 'client-id', broadcaster_id: 'user-123' },
      request.data!.reviewItemId
    );
    expect(first.success).toBe(true);
    const second = await approveTwitchClip(
      { access_token: 'token', client_id: 'client-id', broadcaster_id: 'user-123' },
      request.data!.reviewItemId
    );
    expect(second.success).toBe(false);
    expect(second.error).toContain('procesada');
  });
});
