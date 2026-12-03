/**
 * instagram-carousel-insights.test.ts - Carrusel + métricas enriquecidas +
 * insights de audiencia para Instagram (CW-185).
 *
 * Cubre:
 *  - Carrusel (toggle instagram_carousel): containers hijos con
 *    is_carousel_item=true, container padre media_type=CAROUSEL con children,
 *    validación de 2-10 items, items de imagen y de video, compatibilidad
 *    hacia atrás con foto/Reels y error explícito con el toggle apagado.
 *  - Métricas enriquecidas: shares y saves para todo media, watch_time y
 *    average_watch_time para video según media_type, aliases
 *    carousel_album_* para carruseles y degradación suave si insights falla.
 *  - Insights de audiencia: online_followers y follower_demographics con
 *    resultados parciales, y persistencia en metadata de instagram_accounts
 *    para best-time real y targeting del boost.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';

if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
  process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
}
if (!process.env.SESSION_SECRET) {
  process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
}

import {
  postToInstagram,
  isInstagramCarouselEnabled,
  getInstagramMediaMetrics,
  fetchInstagramAudienceInsights,
  refreshInstagramAudienceInsights,
  getStoredInstagramAudienceInsights,
  INSTAGRAM_CAROUSEL_MAX_ITEMS,
  INSTAGRAM_CAROUSEL_MIN_ITEMS,
} from './instagram';
import {
  createInstagramAccount,
  getInstagramAccountById,
  deleteInstagramAccount,
  setFeatureOverride,
  clearFeatureOverrides,
} from './db';

const originalFetch = global.fetch;

type FetchCall = { url: string; init?: RequestInit };

let fetchCalls: FetchCall[] = [];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * installGraphMock - Mockea global.fetch para los endpoints del Graph API de
 * Instagram: creación de containers, status polling y media_publish.
 */
function installGraphMock(): void {
  fetchCalls = [];
  (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.toString();
    fetchCalls.push({ url, init });
    if (url.includes('/media_publish')) {
      return jsonResponse({ id: 'published_1' });
    }
    if (url.includes('/media?')) {
      return jsonResponse({ id: `container_${fetchCalls.filter(c => c.url.includes('/media?')).length}` });
    }
    if (url.includes('fields=status_code')) {
      return jsonResponse({ status_code: 'FINISHED' });
    }
    return jsonResponse({});
  };
}

function callsTo(pathSuffix: string): FetchCall[] {
  return fetchCalls.filter((c) => c.url.includes(pathSuffix));
}

const ACCOUNT = { instagram_id: 'ig_user_1', access_token: 'token_1', page_id: 'page_1' };

describe('Instagram carousel', () => {
  beforeEach(() => {
    clearFeatureOverrides();
    installGraphMock();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    clearFeatureOverrides();
  });

  it('viene apagado por default (toggle instagram_carousel)', () => {
    expect(isInstagramCarouselEnabled()).toBe(false);
  });

  it('rechaza el carrusel con el toggle apagado sin llamar al API', async () => {
    const result = await postToInstagram(ACCOUNT, 'caption', undefined, undefined, undefined, undefined, undefined, [
      { imageUrl: 'https://cdn.example.com/1.webp' },
      { imageUrl: 'https://cdn.example.com/2.webp' },
    ]);
    expect(result.success).toBe(false);
    expect(result.error).toContain('Carrusel en Instagram');
    expect(fetchCalls).toHaveLength(0);
  });

  it('publica un carrusel de 3 fotos: hijos con is_carousel_item y padre CAROUSEL', async () => {
    setFeatureOverride('instagram_carousel', true);
    const items = [
      { imageUrl: 'https://cdn.example.com/1.webp' },
      { imageUrl: 'https://cdn.example.com/2.webp' },
      { imageUrl: 'https://cdn.example.com/3.webp' },
    ];
    const result = await postToInstagram(ACCOUNT, 'Mi carrusel', undefined, undefined, undefined, undefined, undefined, items);
    expect(result.success).toBe(true);
    expect(result.id).toBe('published_1');

    // Un POST /media por hijo + uno para el padre.
    const mediaCreates = callsTo('/media?').filter((c) => c.init?.method === 'POST' || !c.init?.method);
    expect(mediaCreates).toHaveLength(4);

    // Los 3 primeros son containers hijo con is_carousel_item=true.
    for (let i = 0; i < 3; i++) {
      expect(mediaCreates[i].url).toContain('is_carousel_item=true');
      expect(mediaCreates[i].url).toContain(`image_url=${encodeURIComponent(items[i].imageUrl)}`);
      expect(mediaCreates[i].url).not.toContain('media_type=CAROUSEL');
    }

    // El último es el padre CAROUSEL con los children y el caption.
    const parent = mediaCreates[3];
    expect(parent.url).toContain('media_type=CAROUSEL');
    expect(parent.url).toContain(encodeURIComponent('container_1,container_2,container_3'));
    // URLSearchParams codifica el espacio como '+'.
    expect(parent.url).toContain('caption=Mi+carrusel');

    // Se publica el container padre.
    const publish = callsTo('/media_publish');
    expect(publish).toHaveLength(1);
    expect(publish[0].url).toContain('creation_id=container_4');
  });

  it('soporta items de video con media_type=VIDEO en el container hijo', async () => {
    setFeatureOverride('instagram_carousel', true);
    const result = await postToInstagram(ACCOUNT, 'carrusel mixto', undefined, undefined, undefined, undefined, undefined, [
      { imageUrl: 'https://cdn.example.com/1.webp' },
      { videoUrl: 'https://cdn.example.com/2.mp4' },
    ]);
    expect(result.success).toBe(true);
    const mediaCreates = callsTo('/media?');
    const videoChild = mediaCreates.find((c) => c.url.includes('video_url='));
    expect(videoChild).toBeDefined();
    expect(videoChild!.url).toContain('media_type=VIDEO');
    expect(videoChild!.url).toContain('is_carousel_item=true');
  });

  it('rechaza menos de 2 items sin llamar al API', async () => {
    setFeatureOverride('instagram_carousel', true);
    const result = await postToInstagram(ACCOUNT, 'c', undefined, undefined, undefined, undefined, undefined, [
      { imageUrl: 'https://cdn.example.com/1.webp' },
    ]);
    expect(result.success).toBe(false);
    expect(result.error).toContain(`${INSTAGRAM_CAROUSEL_MIN_ITEMS}`);
    expect(fetchCalls).toHaveLength(0);
  });

  it('rechaza más de 10 items sin llamar al API', async () => {
    setFeatureOverride('instagram_carousel', true);
    const items = Array.from({ length: INSTAGRAM_CAROUSEL_MAX_ITEMS + 1 }, (_, i) => ({
      imageUrl: `https://cdn.example.com/${i}.webp`,
    }));
    const result = await postToInstagram(ACCOUNT, 'c', undefined, undefined, undefined, undefined, undefined, items);
    expect(result.success).toBe(false);
    expect(result.error).toContain(`${INSTAGRAM_CAROUSEL_MAX_ITEMS}`);
    expect(fetchCalls).toHaveLength(0);
  });

  it('rechaza items sin URL de imagen ni de video', async () => {
    setFeatureOverride('instagram_carousel', true);
    const result = await postToInstagram(ACCOUNT, 'c', undefined, undefined, undefined, undefined, undefined, [
      { imageUrl: 'https://cdn.example.com/1.webp' },
      {},
    ]);
    expect(result.success).toBe(false);
    expect(result.error).toContain('imagen o de video');
    expect(fetchCalls).toHaveLength(0);
  });

  it('mantiene la foto simple intacta (compatibilidad hacia atrás)', async () => {
    setFeatureOverride('instagram_carousel', true);
    const result = await postToInstagram(ACCOUNT, 'foto simple', 'https://cdn.example.com/foto.webp');
    expect(result.success).toBe(true);
    const mediaCreates = callsTo('/media?').filter((c) => c.init?.method === 'POST' || !c.init?.method);
    expect(mediaCreates).toHaveLength(1);
    expect(mediaCreates[0].url).not.toContain('is_carousel_item');
    expect(mediaCreates[0].url).not.toContain('media_type=CAROUSEL');
  });
});

describe('Instagram métricas enriquecidas', () => {
  beforeEach(() => {
    installGraphMock();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function installMetricsMock(mediaType: string, insights: any[] | 'error'): void {
    fetchCalls = [];
    (global.fetch as any) = async (input: RequestInfo | URL): Promise<Response> => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url });
      if (url.includes('fields=media_type')) {
        return jsonResponse({ media_type: mediaType, like_count: 42, comments_count: 7 });
      }
      if (url.includes('/insights?')) {
        if (insights === 'error') return jsonResponse({ error: { message: 'no insights' } }, 400);
        return jsonResponse({ data: insights });
      }
      return jsonResponse({});
    };
  }

  it('foto: pide shares y saves y los devuelve junto a impressions/reach', async () => {
    installMetricsMock('IMAGE', [
      { name: 'impressions', values: [{ value: 1000 }] },
      { name: 'reach', values: [{ value: 800 }] },
      { name: 'shares', values: [{ value: 12 }] },
      { name: 'saves', values: [{ value: 34 }] },
    ]);
    const m = await getInstagramMediaMetrics('media_1', 'token');
    expect(m.success).toBe(true);
    expect(m.mediaType).toBe('IMAGE');
    expect(m.likes).toBe(42);
    expect(m.comments).toBe(7);
    expect(m.impressions).toBe(1000);
    expect(m.reach).toBe(800);
    expect(m.shares).toBe(12);
    expect(m.saves).toBe(34);
    const insightsCall = callsTo('/insights?')[0];
    expect(insightsCall.url).toContain('metric=impressions,reach,shares,saves');
  });

  it('reels: pide watch_time y average_watch_time y no pide impressions', async () => {
    installMetricsMock('REELS', [
      { name: 'reach', values: [{ value: 500 }] },
      { name: 'shares', values: [{ value: 5 }] },
      { name: 'saves', values: [{ value: 9 }] },
      { name: 'video_views', values: [{ value: 600 }] },
      { name: 'watch_time', values: [{ value: 7200 }] },
      { name: 'average_watch_time', values: [{ value: 12 }] },
    ]);
    const m = await getInstagramMediaMetrics('media_2', 'token');
    expect(m.success).toBe(true);
    expect(m.mediaType).toBe('REELS');
    expect(m.watchTime).toBe(7200);
    expect(m.avgWatchTime).toBe(12);
    expect(m.videoViews).toBe(600);
    expect(m.impressions).toBeUndefined();
    const insightsCall = callsTo('/insights?')[0];
    expect(insightsCall.url).toContain('watch_time');
    expect(insightsCall.url).toContain('average_watch_time');
    expect(insightsCall.url).not.toContain('impressions');
  });

  it('carrusel: mapea carousel_album_* a los campos genéricos', async () => {
    installMetricsMock('CAROUSEL_ALBUM', [
      { name: 'carousel_album_impressions', values: [{ value: 2000 }] },
      { name: 'carousel_album_reach', values: [{ value: 1500 }] },
      { name: 'carousel_album_shares', values: [{ value: 20 }] },
      { name: 'carousel_album_saves', values: [{ value: 40 }] },
      { name: 'carousel_album_watch_time', values: [{ value: 900 }] },
      { name: 'carousel_album_average_watch_time', values: [{ value: 8 }] },
    ]);
    const m = await getInstagramMediaMetrics('media_3', 'token');
    expect(m.success).toBe(true);
    expect(m.mediaType).toBe('CAROUSEL_ALBUM');
    expect(m.impressions).toBe(2000);
    expect(m.reach).toBe(1500);
    expect(m.shares).toBe(20);
    expect(m.saves).toBe(40);
    expect(m.watchTime).toBe(900);
    expect(m.avgWatchTime).toBe(8);
  });

  it('si insights falla, devuelve igual likes y comments', async () => {
    installMetricsMock('IMAGE', 'error');
    const m = await getInstagramMediaMetrics('media_4', 'token');
    expect(m.success).toBe(true);
    expect(m.likes).toBe(42);
    expect(m.comments).toBe(7);
    expect(m.shares).toBeUndefined();
  });

  it('propaga el error cuando el media no existe', async () => {
    fetchCalls = [];
    (global.fetch as any) = async () => jsonResponse({ error: { message: 'Media not found' } }, 404);
    const m = await getInstagramMediaMetrics('media_x', 'token');
    expect(m.success).toBe(false);
    expect(m.error).toContain('Media not found');
  });
});

describe('Instagram insights de audiencia', () => {
  beforeEach(() => {
    installGraphMock();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function installAudienceMock(opts: { online?: 'ok' | 'error'; demographics?: 'ok' | 'error' }): void {
    fetchCalls = [];
    (global.fetch as any) = async (input: RequestInfo | URL): Promise<Response> => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url });
      if (url.includes('metric=online_followers')) {
        if (opts.online === 'error') return jsonResponse({ error: { message: 'threshold' } }, 400);
        return jsonResponse({ data: [{ name: 'online_followers', values: [{ value: [1, 2, 3] }] }] });
      }
      if (url.includes('metric=follower_demographics')) {
        if (opts.demographics === 'error') return jsonResponse({ error: { message: 'threshold' } }, 400);
        return jsonResponse({
          data: [{
            name: 'follower_demographics',
            total_value: {
              breakdowns: [
                { dimension: 'country', results: [{ dimension_values: ['AR'], value: 100 }, { dimension_values: ['PY'], value: 50 }] },
                { dimension: 'age,gender', results: [{ dimension_values: ['25-34', 'F'], value: 80 }] },
              ],
            },
          }],
        });
      }
      return jsonResponse({});
    };
  }

  it('consulta online_followers y follower_demographics', async () => {
    installAudienceMock({ online: 'ok', demographics: 'ok' });
    const r = await fetchInstagramAudienceInsights('ig_user_1', 'token');
    expect(r.success).toBe(true);
    expect(r.insights!.onlineFollowers).toEqual([1, 2, 3]);
    expect(r.insights!.demographics!.country).toEqual({ AR: 100, PY: 50 });
    expect(r.insights!.demographics!.ageGender).toEqual({ '25-34,F': 80 });
    expect(r.insights!.fetchedAt).toBeTruthy();
    expect(callsTo('metric=online_followers')).toHaveLength(1);
    expect(callsTo('metric=follower_demographics')).toHaveLength(1);
    const demoCall = callsTo('metric=follower_demographics')[0];
    expect(demoCall.url).toContain('metric_type=total_value');
    expect(demoCall.url).toContain('breakdown=country%2Cage%2Cgender');
  });

  it('devuelve resultado parcial si demographics no está disponible', async () => {
    installAudienceMock({ online: 'ok', demographics: 'error' });
    const r = await fetchInstagramAudienceInsights('ig_user_1', 'token');
    expect(r.success).toBe(true);
    expect(r.insights!.onlineFollowers).toEqual([1, 2, 3]);
    expect(r.insights!.demographics).toBeUndefined();
  });

  it('falla si ambos metrics están indisponibles', async () => {
    installAudienceMock({ online: 'error', demographics: 'error' });
    const r = await fetchInstagramAudienceInsights('ig_user_1', 'token');
    expect(r.success).toBe(false);
    expect(r.error).toBeTruthy();
  });

  it('persiste los insights en metadata de la cuenta y los lee de vuelta', async () => {
    installAudienceMock({ online: 'ok', demographics: 'ok' });
    const account = createInstagramAccount({
      name: `IG audience ${Date.now()}`,
      instagramId: 'ig_user_1',
      pageId: 'page_1',
      accessToken: 'token_1',
    });
    try {
      const r = await refreshInstagramAudienceInsights(account.id);
      expect(r.success).toBe(true);
      expect(r.insights!.onlineFollowers).toEqual([1, 2, 3]);

      const stored = getInstagramAccountById(account.id);
      const parsed = JSON.parse(stored!.metadata);
      expect(parsed.audienceInsights.onlineFollowers).toEqual([1, 2, 3]);
      expect(parsed.audienceInsights.demographics.country).toEqual({ AR: 100, PY: 50 });

      const read = getStoredInstagramAudienceInsights(stored!);
      expect(read).toBeDefined();
      expect(read!.onlineFollowers).toEqual([1, 2, 3]);
    } finally {
      deleteInstagramAccount(account.id);
    }
  });

  it('refreshInstagramAudienceInsights falla con cuenta inexistente', async () => {
    installAudienceMock({ online: 'ok', demographics: 'ok' });
    const r = await refreshInstagramAudienceInsights(999999999);
    expect(r.success).toBe(false);
  });

  it('getStoredInstagramAudienceInsights devuelve undefined sin metadata', () => {
    expect(getStoredInstagramAudienceInsights({ metadata: '{}' })).toBeUndefined();
    expect(getStoredInstagramAudienceInsights({ metadata: null })).toBeUndefined();
  });
});
