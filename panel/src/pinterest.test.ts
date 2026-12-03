/**
 * pinterest.test.ts - Unit tests for the Pinterest publisher.
 *
 * Tests pin creation from image URLs and base64-encoded local files,
 * rate-limit handling, and missing-token errors through the Pinterest API.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { postToPinterest, getTopTrendingPinterestKeywords, getPinterestKeywordTrendStats, isPinterestTrendsApiEnabled, isPinterestCatalogsEnabled, getPinterestCatalogFeeds, getPinterestCatalogFeedStatus } from './pinterest';
import { setFeatureOverride, clearFeatureOverrides } from './db';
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
 * describe - Validates the Pinterest publisher end-to-end.
 *
 * Uses a global fetch mock for the Pinterest pins endpoint and a temporary
 * image file to test both URL-based and base64-based media uploads.
 */
describe('Pinterest publisher', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * tempImage - Path to a fake image file written before each test.
   *
   * Created in beforeEach and removed in afterEach so image-upload paths exist.
   */
  const tempImage = join(tmpdir(), `panel-pinterest-test-${Date.now()}.webp`);

  /**
   * beforeEach - Resets per-test state and installs a global fetch mock.
   *
   * Clears captured calls, writes a fake image file, and configures
   * global.fetch to return a synthetic successful pin creation response.
   */
  beforeEach(() => {
    fetchCalls = [];
    writeFileSync(tempImage, 'fake-image-data');
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ id: 'pin_123', link: 'https://pinterest.com/pin/pin_123' }), {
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

  it('publica pin con URL de imagen', async () => {
    const result = await postToPinterest(
      { access_token: 'token', board_id: 'board_1' },
      'Título',
      'Descripción',
      'https://example.com',
      'https://example.com/hero.webp'
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('pin_123');
    expect(result.url).toBe('https://pinterest.com/pin/pin_123');
    const pinCall = fetchCalls.find(c => c.url.includes('/pins'));
    expect(pinCall).toBeDefined();
    const body = JSON.parse(pinCall!.init?.body as string);
    expect(body.title).toBe('Título');
    expect(body.board_id).toBe('board_1');
    expect(body.media_source.source_type).toBe('image_url');
  });

  it('publica pin con imagen local en base64', async () => {
    const result = await postToPinterest(
      { access_token: 'token', board_id: 'board_1' },
      'Título',
      'Descripción',
      'https://example.com',
      undefined,
      tempImage
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('pin_123');
    const pinCall = fetchCalls.find(c => c.url.includes('/pins'));
    const body = JSON.parse(pinCall!.init?.body as string);
    expect(body.media_source.source_type).toBe('image_base64');
  });

  it('maneja rate limit (429)', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ error_description: 'Rate limit exceeded' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'retry-after': '300' },
      });
    };
    const result = await postToPinterest(
      { access_token: 'token', board_id: 'board_1' },
      'Título',
      'Descripción',
      'https://example.com'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Rate limit');
    expect(result.error).toContain('300s');
  });

  it('maneja falta de token', async () => {
    // Null access token should short-circuit and return an auth error.
    const result = await postToPinterest(
      { access_token: null, board_id: 'board_1' },
      'Título',
      'Descripción',
      'https://example.com'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('no configurada');
  });
});

/**
 * describe - CW-115: Trends API v5 para ideas de contenido.
 *
 * Uses a global fetch mock for the Pinterest trends endpoints and verifies
 * the pinterest_trends_api toggle plus query building and error handling.
 */
describe('Pinterest Trends API v5 (CW-115)', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * beforeEach - Resets per-test state, feature overrides and fetch mock.
   */
  beforeEach(() => {
    fetchCalls = [];
    clearFeatureOverrides();
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('/trends/keywords/') && url.includes('/stats/')) {
        return new Response(JSON.stringify([
          { keyword: 'fibra óptica', points: [{ date: '2026-09-07', value: 42 }] },
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        items: [
          {
            keyword: 'wifi 7',
            interest_id: 'int_1',
            pct_growth_search_7d: 12.5,
            pct_growth_search_30d: 48.2,
            pct_growth_search_90d: 130.7,
          },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  });

  /**
   * afterEach - Restores the original fetch and clears feature overrides.
   */
  afterEach(() => {
    global.fetch = originalFetch;
    clearFeatureOverrides();
  });

  it('CW-115: toggle pinterest_trends_api apagado por defecto y activable', () => {
    expect(isPinterestTrendsApiEnabled()).toBe(false);
    setFeatureOverride('pinterest_trends_api', true);
    expect(isPinterestTrendsApiEnabled()).toBe(true);
  });

  it('CW-115: getTopTrendingPinterestKeywords consulta /trends/keywords/US/top/growing y parsea growth', async () => {
    const result = await getTopTrendingPinterestKeywords('token', { limit: 25 });
    expect(result.success).toBe(true);
    expect(result.keywords).toHaveLength(1);
    expect(result.keywords![0].keyword).toBe('wifi 7');
    expect(result.keywords![0].interestId).toBe('int_1');
    expect(result.keywords![0].growth7d).toBe(12.5);
    expect(result.keywords![0].growth30d).toBe(48.2);
    expect(result.keywords![0].growth90d).toBe(130.7);
    const call = fetchCalls[0];
    expect(call.url).toContain('https://api.pinterest.com/v5/trends/keywords/US/top/growing');
    expect(call.url).toContain('limit=25');
    expect((call.init?.headers as Record<string, string>).Authorization).toBe('Bearer token');
  });

  it('CW-115: interests se repiten como parámetros de query', async () => {
    const result = await getTopTrendingPinterestKeywords('token', {
      region: 'AR',
      trendType: 'top',
      interests: ['tecnología', 'internet'],
    });
    expect(result.success).toBe(true);
    const url = fetchCalls[0].url;
    expect(url).toContain('/trends/keywords/AR/top/top');
    expect(url).toContain('interests=tecnolog%C3%ADa');
    expect(url).toContain('interests=internet');
  });

  it('CW-115: getPinterestKeywordTrendStats repite keywords y parsea points', async () => {
    const result = await getPinterestKeywordTrendStats('token', { keywords: ['wifi 7', 'fibra óptica'] });
    expect(result.success).toBe(true);
    expect(result.stats).toHaveLength(1);
    expect(result.stats![0].keyword).toBe('fibra óptica');
    expect(result.stats![0].points).toEqual([{ date: '2026-09-07', value: 42 }]);
    const url = fetchCalls[0].url;
    expect(url).toContain('/trends/keywords/US/stats/growing');
    expect(url).toContain('keywords=wifi+7');
    expect(url).toContain('keywords=fibra+%C3%B3ptica');
  });

  it('CW-115: error 403 con error.message objeto devuelve string de error', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ error: { message: 'Ads account access required' } }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const result = await getTopTrendingPinterestKeywords('token');
    expect(result.success).toBe(false);
    expect(result.error).toBe('Ads account access required');
  });

  it('CW-115: getPinterestKeywordTrendStats exige al menos un keyword', async () => {
    const result = await getPinterestKeywordTrendStats('token', { keywords: [] });
    expect(result.success).toBe(false);
    expect(result.error).toContain('al menos un keyword');
  });
});

/**
 * describe - CW-123: Catalogs (Shopping) API v5 para operar feeds de catálogo.
 *
 * Uses a global fetch mock for the Pinterest catalogs endpoints and verifies
 * the pinterest_catalogs toggle, query building and error handling.
 */
describe('Pinterest Catalogs API v5 (CW-123)', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * beforeEach - Resets per-test state, feature overrides and fetch mock.
   */
  beforeEach(() => {
    fetchCalls = [];
    clearFeatureOverrides();
    setFeatureOverride('pinterest_catalogs', true);
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('/status')) {
        return new Response(JSON.stringify({
          status: 'finished',
          last_fetch_time: '2026-09-17T10:00:00Z',
          error_count: 0,
          warning_count: 2,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        items: [
          {
            id: 'feed_1',
            name: 'Catálogo Comway',
            format: 'TSV',
            status: 'active',
            default_country: 'AR',
            default_currency: 'ARS',
            default_language: 'es-AR',
          },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  });

  /**
   * afterEach - Restores the original fetch and clears feature overrides.
   */
  afterEach(() => {
    global.fetch = originalFetch;
    clearFeatureOverrides();
  });

  it('CW-123: toggle pinterest_catalogs apagado por defecto y activable', () => {
    clearFeatureOverrides();
    expect(isPinterestCatalogsEnabled()).toBe(false);
    setFeatureOverride('pinterest_catalogs', true);
    expect(isPinterestCatalogsEnabled()).toBe(true);
  });

  it('CW-123: getPinterestCatalogFeeds con toggle OFF devuelve error de Módulos sin fetch', async () => {
    clearFeatureOverrides();
    const result = await getPinterestCatalogFeeds({ access_token: 'token' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Activalo desde Módulos');
    expect(fetchCalls).toHaveLength(0);
  });

  it('CW-123: getPinterestCatalogFeeds consulta /v5/catalogs/feeds con Bearer y parsea items', async () => {
    const result = await getPinterestCatalogFeeds({ access_token: 'token' });
    expect(result.success).toBe(true);
    expect(result.feeds).toHaveLength(1);
    expect(result.feeds![0].id).toBe('feed_1');
    expect(result.feeds![0].name).toBe('Catálogo Comway');
    expect(result.feeds![0].format).toBe('TSV');
    expect(result.feeds![0].status).toBe('active');
    expect(result.feeds![0].defaultCountry).toBe('AR');
    expect(result.feeds![0].defaultCurrency).toBe('ARS');
    const call = fetchCalls[0];
    expect(call.url).toBe('https://api.pinterest.com/v5/catalogs/feeds');
    expect((call.init?.headers as Record<string, string>).Authorization).toBe('Bearer token');
  });

  it('CW-123: getPinterestCatalogFeeds sin token devuelve error de cuenta', async () => {
    const result = await getPinterestCatalogFeeds({ access_token: null });
    expect(result.success).toBe(false);
    expect(result.error).toContain('no configurada');
  });

  it('CW-123: getPinterestCatalogFeedStatus consulta /feeds/{id}/status y parsea estado', async () => {
    const result = await getPinterestCatalogFeedStatus({ access_token: 'token' }, 'feed_1');
    expect(result.success).toBe(true);
    expect(result.status).toBe('finished');
    expect(result.lastFetchTime).toBe('2026-09-17T10:00:00Z');
    expect(result.errorCount).toBe(0);
    expect(result.warningCount).toBe(2);
    expect(fetchCalls[0].url).toBe('https://api.pinterest.com/v5/catalogs/feeds/feed_1/status');
  });

  it('CW-123: getPinterestCatalogFeedStatus exige feedId y maneja 403', async () => {
    const empty = await getPinterestCatalogFeedStatus({ access_token: 'token' }, '');
    expect(empty.success).toBe(false);
    expect(empty.error).toContain('id del feed');
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ error: { message: 'Catalog access required' } }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const denied = await getPinterestCatalogFeeds({ access_token: 'token' });
    expect(denied.success).toBe(false);
    expect(denied.error).toBe('Catalog access required');
  });

  it('CW-123: getPinterestCatalogFeedStatus con toggle OFF devuelve error de Módulos sin fetch', async () => {
    clearFeatureOverrides();
    const result = await getPinterestCatalogFeedStatus({ access_token: 'token' }, 'feed_1');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Activalo desde Módulos');
    expect(fetchCalls).toHaveLength(0);
  });
});
