/**
 * google-business.test.ts - Unit tests for the Google Business connector.
 *
 * Covers the migration off the legacy monolithic My Business API v4:
 * - Account Management API (mybusinessaccountmanagement v1) for accounts.
 * - Business Information API (mybusinessbusinessinformation v1) for locations,
 *   including the v1 field renames (title / websiteUri / phoneNumbers).
 * - Reviews API and Local Posts API, still hosted at mybusiness v4 as
 *   standalone active APIs.
 * - Media upload degradation (no v1 replacement for the sunset Media API).
 *
 * All HTTP is mocked via globalThis.fetch; no real network or DB access.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  getGoogleBusinessAuthUrl,
  exchangeGoogleBusinessCode,
  refreshGoogleBusinessToken,
  listGoogleBusinessAccounts,
  listGoogleBusinessLocations,
  getGoogleBusinessLocation,
  publishGoogleBusinessPost,
  fetchGoogleBusinessReviews,
  replyToGoogleBusinessReview,
} from './google-business';

/**
 * originalFetch - Reference to the original global fetch implementation.
 */
const originalFetch = global.fetch;

/**
 * fetchCalls - Captured requests made by the global fetch mock.
 */
let fetchCalls: { url: string; init?: RequestInit }[] = [];

/**
 * json - Builds a JSON Response for the fetch mock.
 */
function json(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * mockFetch - Installs a fetch mock that records calls and routes URLs to
 * per-test handlers: Map<prefix, (url, init) => Response>.
 */
function mockFetch(handlers: Record<string, (url: string, init?: RequestInit) => Response>) {
  global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    fetchCalls.push({ url, init });
    for (const prefix of Object.keys(handlers)) {
      if (url.startsWith(prefix)) return handlers[prefix](url, init);
    }
    return json({ error: { message: `Unhandled mock URL: ${url}` } }, 404);
  }) as any;
}

describe('Google Business connector (v1 APIs)', () => {
  beforeEach(() => {
    fetchCalls = [];
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('arma la URL de auth con el scope unificado business.manage', () => {
    const url = getGoogleBusinessAuthUrl('estado-123');
    expect(url).toContain('accounts.google.com/o/oauth2/v2/auth');
    expect(url).toContain('state=estado-123');
    expect(url).toContain(encodeURIComponent('https://www.googleapis.com/auth/business.manage'));
    // El scope legacy de Google+ (plus.business.manage) ya no se pide.
    expect(url).not.toContain('plus.business.manage');
    expect(url).toContain('access_type=offline');
  });

  it('exchangeGoogleBusinessCode falla claro si faltan credenciales', async () => {
    const result = await exchangeGoogleBusinessCode('codigo');
    expect(result.success).toBe(false);
    expect(result.error).toBe('Credenciales de Google no configuradas');
  });

  it('refreshGoogleBusinessToken falla claro si faltan credenciales', async () => {
    const result = await refreshGoogleBusinessToken('refresh-token');
    expect(result.success).toBe(false);
    expect(result.error).toBe('Credenciales de Google no configuradas');
  });

  it('lista cuentas via Account Management API v1', async () => {
    mockFetch({
      'https://mybusinessaccountmanagement.googleapis.com/v1/accounts': () =>
        json({ accounts: [{ name: 'accounts/123', accountName: 'Comway' }] }),
    });

    const result = await listGoogleBusinessAccounts('token');
    expect(result.success).toBe(true);
    expect(result.accounts).toEqual([{ name: 'accounts/123', accountName: 'Comway' }]);
    expect(fetchCalls[0].url).toBe('https://mybusinessaccountmanagement.googleapis.com/v1/accounts');
    expect(fetchCalls[0].init?.headers).toMatchObject({ Authorization: 'Bearer token' });
  });

  it('lista ubicaciones via Business Information API v1 con readMask y mapea campos renombrados', async () => {
    mockFetch({
      'https://mybusinessbusinessinformation.googleapis.com/v1/accounts/123/locations': () =>
        json({
          locations: [{
            name: 'accounts/123/locations/456',
            title: 'Comway Central',
            storeCode: 'CW-001',
            websiteUri: 'https://example.com',
            phoneNumbers: { primaryPhone: '+54 11 5555 5555' },
          }],
        }),
    });

    const result = await listGoogleBusinessLocations('token', 'accounts/123');
    expect(result.success).toBe(true);
    expect(fetchCalls[0].url).toContain('mybusinessbusinessinformation.googleapis.com/v1/accounts/123/locations');
    expect(fetchCalls[0].url).toContain('readMask=name,title,storeCode,websiteUri,phoneNumbers');
    expect(result.locations?.[0]).toEqual({
      name: 'accounts/123/locations/456',
      locationName: 'Comway Central', // v1 title -> locationName
      storeCode: 'CW-001',
      title: 'Comway Central',
      websiteUrl: 'https://example.com', // v1 websiteUri -> websiteUrl
      primaryPhone: '+54 11 5555 5555', // v1 phoneNumbers.primaryPhone -> primaryPhone
    });
  });

  it('resuelve la cuenta automaticamente si no se pasa accountName', async () => {
    mockFetch({
      'https://mybusinessaccountmanagement.googleapis.com/v1/accounts': () =>
        json({ accounts: [{ name: 'accounts/123', accountName: 'Comway' }] }),
      'https://mybusinessbusinessinformation.googleapis.com/v1/accounts/123/locations': () =>
        json({ locations: [] }),
    });

    const result = await listGoogleBusinessLocations('token');
    expect(result.success).toBe(true);
    expect(fetchCalls.length).toBe(2);
    expect(fetchCalls[1].url).toContain('/accounts/123/locations');
  });

  it('devuelve error rioplatense si no hay ninguna cuenta', async () => {
    mockFetch({
      'https://mybusinessaccountmanagement.googleapis.com/v1/accounts': () => json({ accounts: [] }),
    });

    const result = await listGoogleBusinessLocations('token');
    expect(result.success).toBe(false);
    expect(result.error).toBe('No se encontró ninguna cuenta de Google Business');
  });

  it('lee una ubicacion via Business Information API v1', async () => {
    mockFetch({
      'https://mybusinessbusinessinformation.googleapis.com/v1/accounts/-/locations/456': () =>
        json({
          name: 'accounts/123/locations/456',
          title: 'Comway Sucursal',
          storeCode: 'CW-002',
          websiteUri: 'https://example.com/sucursal',
          phoneNumbers: { primaryPhone: '+54 11 5555 0000' },
        }),
    });

    const result = await getGoogleBusinessLocation('token', '456');
    expect(result.success).toBe(true);
    expect(fetchCalls[0].url).toContain('accounts/-/locations/456');
    expect(fetchCalls[0].url).toContain('readMask=');
    expect(result.location?.locationName).toBe('Comway Sucursal');
    expect(result.location?.websiteUrl).toBe('https://example.com/sucursal');
    expect(result.location?.primaryPhone).toBe('+54 11 5555 0000');
  });

  it('propaga errores de la API con mensaje claro', async () => {
    mockFetch({
      'https://mybusinessaccountmanagement.googleapis.com/v1/accounts': () =>
        json({ error: { message: 'cuota excedida' } }, 403),
    });

    const result = await listGoogleBusinessAccounts('token');
    expect(result.success).toBe(false);
    expect(result.error).toBe('Google Business API error 403: cuota excedida');
  });

  it('trae resenas via Reviews API (host mybusiness v4 activo)', async () => {
    mockFetch({
      'https://mybusiness.googleapis.com/v4/accounts/-/locations/456/reviews': () =>
        json({
          reviews: [{
            reviewId: 'rev-1',
            reviewer: { displayName: 'Ana P.' },
            starRating: 'FIVE',
            comment: 'Excelente atencion',
            createTime: '2026-01-01T00:00:00Z',
          }],
        }),
    });

    const result = await fetchGoogleBusinessReviews('token', '456');
    expect(result.success).toBe(true);
    expect(fetchCalls[0].url).toBe(
      'https://mybusiness.googleapis.com/v4/accounts/-/locations/456/reviews',
    );
    expect(result.reviews?.[0]).toMatchObject({
      reviewId: 'rev-1',
      starRating: 'FIVE',
      comment: 'Excelente atencion',
    });
  });

  it('responde una resena via Reviews API', async () => {
    mockFetch({
      'https://mybusiness.googleapis.com/v4/accounts/-/locations/456/reviews/rev-1/reply': () =>
        json({}),
    });

    const result = await replyToGoogleBusinessReview('token', '456', 'rev-1', 'Gracias por tu comentario');
    expect(result.success).toBe(true);
    const call = fetchCalls[0];
    expect(call.url).toBe(
      'https://mybusiness.googleapis.com/v4/accounts/-/locations/456/reviews/rev-1/reply',
    );
    expect(call.init?.method).toBe('PUT');
    expect(JSON.parse(String(call.init?.body))).toEqual({ comment: 'Gracias por tu comentario' });
  });

  it('publica un post UPDATE via Local Posts API', async () => {
    mockFetch({
      'https://mybusiness.googleapis.com/v4/accounts/-/locations/456/localPosts': () =>
        json({ name: 'accounts/123/locations/456/localPosts/post-1' }),
    });

    const result = await publishGoogleBusinessPost('token', '456', 'UPDATE', 'Novedades de la semana');
    expect(result.success).toBe(true);
    expect(result.id).toBe('accounts/123/locations/456/localPosts/post-1');
    const call = fetchCalls[0];
    expect(call.url).toBe(
      'https://mybusiness.googleapis.com/v4/accounts/-/locations/456/localPosts',
    );
    const body = JSON.parse(String(call.init?.body));
    expect(body.topicType).toBe('UPDATE');
    expect(body.summary).toBe('Novedades de la semana');
    expect(body.languageCode).toBe('es');
  });

  it('degrada la imagen sin subirla: la Media API fue descontinuada', async () => {
    mockFetch({
      'https://mybusiness.googleapis.com/v4/accounts/-/locations/456/localPosts': () =>
        json({ name: 'localPosts/post-2' }),
    });

    const result = await publishGoogleBusinessPost('token', '456', 'UPDATE', 'Post con imagen', {
      imagePath: '/tmp/foto.jpg',
    });
    expect(result.success).toBe(true);
    // No se llama a ningun endpoint de media (ni /media ni batchGetMedia).
    expect(fetchCalls.some(c => c.url.includes('/media') || c.url.includes('batchGetMedia'))).toBe(false);
    // El post se publica sin media adjunta.
    const body = JSON.parse(String(fetchCalls[0].init?.body));
    expect(body.media).toBeUndefined();
  });
});
