/**
 * youtube.test.ts - Unit tests for the YouTube OAuth and upload connector.
 *
 * Verifies OAuth flow, token refresh, channel retrieval, resumable video upload,
 * analytics parsing, and connection validation.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { writeFileSync, unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// YouTube OAuth credentials used by the connector under test.
process.env.YOUTUBE_CLIENT_ID = 'test-client-id';
process.env.YOUTUBE_CLIENT_SECRET = 'test-client-secret';
process.env.YOUTUBE_REDIRECT_URI = 'http://localhost:4322/admin/youtube/callback';

const {
  getYouTubeAuthUrl,
  exchangeYouTubeCode,
  refreshYouTubeToken,
  getYouTubeChannel,
  uploadYouTubeVideo,
  fetchYouTubeAnalytics,
  fetchYouTubeBatchStats,
  getYouTubeQuotaStatus,
  recordYouTubeQuota,
  isYouTubeSyntheticMediaEnabled,
  testYouTubeConnection,
} = await import('./youtube');
import { db, setFeatureOverride, clearFeatureOverrides } from './db';
import { logger } from './logger';

// Save the real fetch so each test can restore it in afterEach.
const originalFetch = global.fetch;

/**
 * YouTube connector - Tests the YouTube Data API and OAuth wrapper.
 *
 * Mocks global.fetch and a temporary video file to verify authorization,
 * token refresh, channel retrieval, resumable upload, analytics, and checks.
 */
describe('YouTube connector', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];
  // Temporary file used as the upload payload across tests.
  const tempVideo = join(tmpdir(), `panel-youtube-test-${Date.now()}.mp4`);

  beforeEach(() => {
    fetchCalls = [];
    writeFileSync(tempVideo, 'fake-video-data');
    // CW-109: cada test arranca con cuota en cero y sin overrides de modulos.
    db.prepare('DELETE FROM youtube_quota_usage').run();
    clearFeatureOverrides();
    // Default mock returns empty JSON for any unhandled request.
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
    try { unlinkSync(tempVideo); } catch {}
  });

  it('getYouTubeAuthUrl construye URL de OAuth con state', () => {
    const url = getYouTubeAuthUrl('state-123');
    expect(url).toContain('accounts.google.com/o/oauth2/v2/auth');
    expect(url).toContain('client_id=test-client-id');
    expect(url).toContain('state=state-123');
    expect(url).toContain('access_type=offline');
    expect(url).toContain('prompt=consent');
  });

  it('exchangeYouTubeCode intercambia código por tokens', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        access_token: 'access-123',
        refresh_token: 'refresh-123',
        expires_in: 3600,
        scope: 'youtube.upload youtube.readonly',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await exchangeYouTubeCode('code-123');
    expect(result.success).toBe(true);
    expect(result.accessToken).toBe('access-123');
    expect(result.refreshToken).toBe('refresh-123');
    expect(result.expiresIn).toBe(3600);
    expect(result.scopes).toBe('youtube.upload youtube.readonly');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://oauth2.googleapis.com/token');
    expect(call.init?.method).toBe('POST');
    const body = new URLSearchParams(call.init?.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('code-123');
    expect(body.get('client_id')).toBe('test-client-id');
  });

  it('exchangeYouTubeCode maneja error de OAuth', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Código inválido' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await exchangeYouTubeCode('code-123');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Código inválido');
  });

  it('refreshYouTubeToken obtiene nuevo access token', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ access_token: 'new-access', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await refreshYouTubeToken('refresh-123');
    expect(result.success).toBe(true);
    expect(result.accessToken).toBe('new-access');

    const body = new URLSearchParams(fetchCalls[0].init?.body as string);
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('refresh-123');
  });

  it('getYouTubeChannel devuelve el primer canal', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({
        items: [{
          id: 'channel-123',
          snippet: {
            title: 'Comway Channel',
            description: 'Canal oficial',
            thumbnails: { default: { url: 'https://example.com/thumb.jpg' } },
          },
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const result = await getYouTubeChannel('token');
    expect(result.success).toBe(true);
    expect(result.channel?.id).toBe('channel-123');
    expect(result.channel?.title).toBe('Comway Channel');
  });

  it('getYouTubeChannel maneja canal no encontrado', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const result = await getYouTubeChannel('token');
    expect(result.success).toBe(false);
    expect(result.error).toContain('No se encontró');
  });

  it('uploadYouTubeVideo realiza upload resumable', async () => {
    const uploadUrl = 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=xxx';
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      // POST initializes the resumable upload and returns the upload URL.
      if (init?.method === 'POST') {
        return new Response(null, {
          status: 200,
          headers: { Location: uploadUrl },
        });
      }
      // PUT uploads the file bytes and returns the created video id.
      return new Response(JSON.stringify({ id: 'video-123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await uploadYouTubeVideo('token', tempVideo, {
      title: 'Título de prueba',
      description: 'Descripción de prueba',
      tags: ['tag1', 'tag2'],
      privacyStatus: 'public',
    });

    expect(result.success).toBe(true);
    expect(result.videoId).toBe('video-123');
    expect(result.url).toBe('https://www.youtube.com/watch?v=video-123');

    const initCall = fetchCalls.find(c => c.init?.method === 'POST');
    expect(initCall).toBeDefined();
    const metadata = JSON.parse(initCall!.init?.body as string);
    expect(metadata.snippet.title).toBe('Título de prueba');
    expect(metadata.snippet.tags).toEqual(['tag1', 'tag2']);
    expect(metadata.status.privacyStatus).toBe('public');

    const uploadCall = fetchCalls.find(c => c.init?.method === 'PUT');
    expect(uploadCall).toBeDefined();
    expect(uploadCall!.url).toBe(uploadUrl);
  });

  it('uploadYouTubeVideo limita tags a 128', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (init?.method === 'POST') {
        return new Response(null, { status: 200, headers: { Location: 'https://upload/1' } });
      }
      return new Response(JSON.stringify({ id: 'v2' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const tags = Array.from({ length: 200 }, (_, i) => `tag${i}`);
    await uploadYouTubeVideo('token', tempVideo, { title: 'Test', description: 'Test', tags });

    const initCall = fetchCalls.find(c => c.init?.method === 'POST');
    const metadata = JSON.parse(initCall!.init?.body as string);
    expect(metadata.snippet.tags.length).toBe(128);
  });

  it('uploadYouTubeVideo maneja archivo inexistente', async () => {
    const result = await uploadYouTubeVideo('token', '/no/existe.mp4', { title: 'Test', description: 'Test' });
    expect(result.success).toBe(false);
    expect(result.error?.toLowerCase()).toMatch(/no such file|enoent|no existe/);
  });

  it('fetchYouTubeAnalytics parsea métricas', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({
        columnHeaders: [
          { name: 'views' },
          { name: 'estimatedMinutesWatched' },
          { name: 'likes' },
          { name: 'comments' },
          { name: 'shares' },
        ],
        rows: [[100, 50, 10, 5, 2]],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const result = await fetchYouTubeAnalytics('token', 'video-123', '2024-01-01', '2024-01-31');
    expect(result.success).toBe(true);
    expect(result.views).toBe(100);
    expect(result.estimatedMinutesWatched).toBe(50);
    expect(result.likes).toBe(10);
    expect(result.comments).toBe(5);
    expect(result.shares).toBe(2);
  });

  it('testYouTubeConnection valida canal activo', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({
        items: [{ id: 'c1', snippet: { title: 'Canal OK', description: '', thumbnails: {} } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const result = await testYouTubeConnection({
      access_token: 'token',
      refresh_token: 'refresh',
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    });
    expect(result.success).toBe(true);
    expect(result.message).toContain('Canal OK');
  });

  it('testYouTubeConnection maneja error de API', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await testYouTubeConnection({ access_token: 'token' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Invalid Credentials');
  });

  // CW-109 — Etiqueta de contenido sintético (containsSyntheticMedia).
  describe('contenido sintético (CW-109)', () => {
    const mockUpload = () => {
      (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        fetchCalls.push({ url, init });
        if (init?.method === 'POST') {
          return new Response(null, { status: 200, headers: { Location: 'https://upload/1' } });
        }
        return new Response(JSON.stringify({ id: 'v-ai' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
    };

    it('viene apagado por defecto: no envía containsSyntheticMedia aunque el video sea de IA', async () => {
      mockUpload();
      expect(isYouTubeSyntheticMediaEnabled()).toBe(false);

      const result = await uploadYouTubeVideo('token', tempVideo, { title: 'Test', description: 'Test', generatedByAi: true });
      expect(result.success).toBe(true);

      const initCall = fetchCalls.find(c => c.init?.method === 'POST');
      const metadata = JSON.parse(initCall!.init?.body as string);
      expect(metadata.status.containsSyntheticMedia).toBeUndefined();
    });

    it('envía containsSyntheticMedia=true cuando el módulo está activo y el video es de IA', async () => {
      setFeatureOverride('youtube_synthetic_media', true);
      mockUpload();

      const result = await uploadYouTubeVideo('token', tempVideo, { title: 'Test', description: 'Test', generatedByAi: true });
      expect(result.success).toBe(true);

      const initCall = fetchCalls.find(c => c.init?.method === 'POST');
      const metadata = JSON.parse(initCall!.init?.body as string);
      expect(metadata.status.containsSyntheticMedia).toBe(true);
    });

    it('no envía el flag para videos que no son de IA aunque el módulo esté activo', async () => {
      setFeatureOverride('youtube_synthetic_media', true);
      mockUpload();

      await uploadYouTubeVideo('token', tempVideo, { title: 'Test', description: 'Test' });

      const initCall = fetchCalls.find(c => c.init?.method === 'POST');
      const metadata = JSON.parse(initCall!.init?.body as string);
      expect(metadata.status.containsSyntheticMedia).toBeUndefined();
    });
  });

  // CW-109 — Tracker de cuota diaria (videos.insert = 1600 unidades).
  describe('cuota diaria (CW-109)', () => {
    it('arranca en cero con el tope por defecto de 10000', () => {
      const status = getYouTubeQuotaStatus();
      expect(status.used).toBe(0);
      expect(status.limit).toBe(10000);
      expect(status.remaining).toBe(10000);
      expect(status.pct).toBe(0);
    });

    it('acumula unidades y calcula restantes/porcentaje', () => {
      recordYouTubeQuota(1600);
      recordYouTubeQuota(1600);
      const status = getYouTubeQuotaStatus();
      expect(status.used).toBe(3200);
      expect(status.remaining).toBe(6800);
      expect(status.pct).toBe(32);
    });

    it('alerta una sola vez al cruzar el 80%', () => {
      const originalWarn = logger.warn;
      let warns = 0;
      (logger as any).warn = () => { warns++; };
      try {
        recordYouTubeQuota(7000); // 70%: sin alerta
        expect(warns).toBe(0);
        recordYouTubeQuota(1000); // 80%: alerta
        expect(warns).toBe(1);
        recordYouTubeQuota(1600); // 96%: ya alertado, no repite
        expect(warns).toBe(1);
        const status = getYouTubeQuotaStatus();
        expect(status.pct).toBe(96);
      } finally {
        (logger as any).warn = originalWarn;
      }
    });

    it('bloquea la subida cuando la cuota restante no alcanza para videos.insert', async () => {
      recordYouTubeQuota(9000); // quedan 1000 < 1600
      const result = await uploadYouTubeVideo('token', tempVideo, { title: 'Test', description: 'Test' });
      expect(result.success).toBe(false);
      expect(result.error).toContain('Cuota diaria de YouTube agotada');
      // No llegó a llamar a la API: el POST de inicialización no existe.
      expect(fetchCalls.find(c => c.init?.method === 'POST')).toBeUndefined();
    });

    it('descuenta 1600 unidades de cada subida exitosa', async () => {
      (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        fetchCalls.push({ url, init });
        if (init?.method === 'POST') {
          return new Response(null, { status: 200, headers: { Location: 'https://upload/1' } });
        }
        return new Response(JSON.stringify({ id: 'v-quota' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };

      const before = getYouTubeQuotaStatus().used;
      await uploadYouTubeVideo('token', tempVideo, { title: 'Test', description: 'Test' });
      expect(getYouTubeQuotaStatus().used).toBe(before + 1600);
    });
  });

  // CW-109 — Analytics batch multi-video (YouTube Analytics API).
  describe('analytics batch (CW-109)', () => {
    it('parsea métricas de varios videos en una sola llamada', async () => {
      (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        fetchCalls.push({ url, init });
        return new Response(JSON.stringify({
          columnHeaders: [
            { name: 'video' },
            { name: 'views' },
            { name: 'estimatedMinutesWatched' },
            { name: 'likes' },
            { name: 'comments' },
            { name: 'shares' },
          ],
          rows: [
            ['video-aaa', 100, 50, 10, 5, 2],
            ['video-bbb', 200, 80, 20, 8, 4],
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };

      const result = await fetchYouTubeBatchStats('token', ['video-aaa', 'video-bbb'], '2024-01-01', '2024-01-31');
      expect(result.success).toBe(true);
      expect(result.videos?.length).toBe(2);
      expect(result.videos?.[0]).toEqual({ videoId: 'video-aaa', views: 100, estimatedMinutesWatched: 50, likes: 10, comments: 5, shares: 2 });
      expect(result.videos?.[1].videoId).toBe('video-bbb');
      expect(result.videos?.[1].views).toBe(200);

      const call = fetchCalls[0];
      expect(call.url).toContain('youtubeanalytics.googleapis.com/v2/reports');
      expect(call.url).toContain('dimensions=video');
      expect(call.url).toContain(`filters=video%3D%3Dvideo-aaa%2Cvideo-bbb`);
    });

    it('rechaza la consulta sin video IDs', async () => {
      const result = await fetchYouTubeBatchStats('token', [], '2024-01-01', '2024-01-31');
      expect(result.success).toBe(false);
      expect(result.error).toContain('Video ID');
    });

    it('maneja error 429 de cuota de analytics como fallo controlado', async () => {
      (global.fetch as any) = async () =>
        new Response(JSON.stringify({ error: { message: 'Quota exceeded for quota metric' } }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        });

      const result = await fetchYouTubeBatchStats('token', ['video-aaa'], '2024-01-01', '2024-01-31');
      expect(result.success).toBe(false);
      expect(result.error).toContain('YouTube API error 429');
      expect(result.error).toContain('Quota exceeded');
    });
  });
});
