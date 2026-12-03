/**
 * mastodon.test.ts - Tests for the Mastodon publishing connector.
 *
 * Validates OAuth app registration, authorization URL generation, token
 * exchange, account verification, status publishing with optional media,
 * metrics fetching, and the enabled/disabled configuration guard.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { config } from './config';
import { setFeatureOverride, clearFeatureOverrides } from './db';

// Configure Mastodon environment variables before importing the module so the
// connector loads with a known test configuration.
process.env.MASTODON_ENABLED = 'true';
process.env.MASTODON_CLIENT_NAME = 'Reteia Test';
process.env.MASTODON_REDIRECT_URI = 'http://localhost:4322/admin/mastodon/callback';
process.env.MASTODON_DEFAULT_INSTANCE = 'https://mastodon.social';
process.env.MASTODON_SCOPE = 'read write';

const {
  registerMastodonApp,
  getMastodonAuthUrl,
  exchangeMastodonCode,
  getMastodonAccount,
  publishMastodonStatus,
  fetchMastodonStatusMetrics,
  testMastodonConnection,
  scheduleMastodonStatus,
  listMastodonScheduledStatuses,
  isMastodonScheduledStatusesEnabled,
} = await import('./mastodon');

/** originalFetch - Reference to the unmocked global fetch for restoration. */
const originalFetch = global.fetch;

/**
 * Mastodon connector - Tests for the Mastodon OAuth and publishing flow.
 *
 * Covers dynamic app registration, OAuth URL construction, code exchange,
 * account verification, status publishing, metrics retrieval, and the
 * MASTODON_ENABLED guard.
 */
describe('Mastodon connector', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    // Reset call history, feature overrides and ensure the connector sees Mastodon as enabled.
    fetchCalls = [];
    config.mastodon.enabled = true;
    clearFeatureOverrides();
  });

  afterEach(() => {
    // Restore the original fetch so later tests are not affected by the mock.
    global.fetch = originalFetch;
  });

  it('registerMastodonApp registra app OAuth dinámicamente', async () => {
    // Mock global.fetch to capture outgoing Mastodon API requests and return
    // synthetic OAuth app credentials.
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        client_id: 'client-id-123',
        client_secret: 'client-secret-123',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await registerMastodonApp('https://mastodon.example');
    expect(result.success).toBe(true);
    expect(result.clientId).toBe('client-id-123');
    expect(result.clientSecret).toBe('client-secret-123');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://mastodon.example/api/v1/apps');
    expect(call.init?.method).toBe('POST');
    const body = new URLSearchParams(call.init?.body as string);
    expect(body.get('client_name')).toBe('Reteia Test');
    expect(body.get('redirect_uris')).toBe('http://localhost:4322/admin/mastodon/callback');
    expect(body.get('scopes')).toBe('read write');
  });

  it('registerMastodonApp maneja error de instancia', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: 'Client authentication failed' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await registerMastodonApp('https://mastodon.example');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Client authentication failed');
  });

  it('getMastodonAuthUrl construye URL de OAuth con state', () => {
    const url = getMastodonAuthUrl('https://mastodon.example', 'state-123', 'client-id-123');
    expect(url).toContain('https://mastodon.example/oauth/authorize');
    expect(url).toContain('client_id=client-id-123');
    expect(url).toContain('state=state-123');
    expect(url).toContain('scope=');
  });

  it('exchangeMastodonCode intercambia código por tokens', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        access_token: 'access-123',
        scope: 'read write',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await exchangeMastodonCode('https://mastodon.example', 'code-123', 'client-id-123', 'client-secret-123');
    expect(result.success).toBe(true);
    expect(result.accessToken).toBe('access-123');
    expect(result.scopes).toBe('read write');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://mastodon.example/oauth/token');
    expect(call.init?.method).toBe('POST');
    const body = new URLSearchParams(call.init?.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('code-123');
    expect(body.get('client_id')).toBe('client-id-123');
    expect(body.get('client_secret')).toBe('client-secret-123');
  });

  it('exchangeMastodonCode maneja error de OAuth', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Código inválido' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await exchangeMastodonCode('https://mastodon.example', 'code-123', 'client-id-123', 'client-secret-123');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Código inválido');
  });

  it('getMastodonAccount devuelve usuario verificado', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init: undefined });
      return new Response(JSON.stringify({
        id: '12345',
        username: 'comway',
        display_name: 'Comway',
        acct: 'comway@mastodon.example',
        url: 'https://mastodon.example/@comway',
        avatar: 'https://mastodon.example/avatar.jpg',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await getMastodonAccount('token', 'https://mastodon.example');
    expect(result.success).toBe(true);
    expect(result.user?.username).toBe('comway');
    expect(result.user?.acct).toBe('comway@mastodon.example');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://mastodon.example/api/v1/accounts/verify_credentials');
  });

  it('publishMastodonStatus publica texto', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        id: 'status-123',
        url: 'https://mastodon.example/@comway/status-123',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await publishMastodonStatus('token', 'https://mastodon.example', 'Hola Mastodon');
    expect(result.success).toBe(true);
    expect(result.id).toBe('status-123');
    expect(result.url).toBe('https://mastodon.example/@comway/status-123');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://mastodon.example/api/v1/statuses');
    expect(call.init?.method).toBe('POST');
    const body = JSON.parse(call.init?.body as string);
    expect(body.status).toBe('Hola Mastodon');
    expect(body.visibility).toBe('public');
  });

  it('publishMastodonStatus publica con media_ids', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ id: 'status-456', url: 'https://mastodon.example/@comway/status-456' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await publishMastodonStatus('token', 'https://mastodon.example', 'Hola con imagen', {
      mediaIds: ['media-123'],
      visibility: 'unlisted',
    });
    expect(result.success).toBe(true);
    const body = JSON.parse(fetchCalls[0].init?.body as string);
    expect(body.media_ids).toEqual(['media-123']);
    expect(body.visibility).toBe('unlisted');
  });

  it('fetchMastodonStatusMetrics devuelve métricas', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({
        id: 'status-123',
        favourites_count: 10,
        reblogs_count: 3,
        replies_count: 2,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const result = await fetchMastodonStatusMetrics('token', 'https://mastodon.example', 'status-123');
    expect(result.success).toBe(true);
    expect(result.favourites).toBe(10);
    expect(result.reblogs).toBe(3);
    expect(result.replies).toBe(2);
  });

  it('testMastodonConnection verifica cuenta', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({
        id: '12345',
        username: 'comway',
        display_name: 'Comway',
        acct: 'comway@mastodon.example',
        url: 'https://mastodon.example/@comway',
        avatar: '',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const result = await testMastodonConnection({ access_token: 'token', instance_url: 'https://mastodon.example' });
    expect(result.success).toBe(true);
    expect(result.message).toContain('Conexión OK');
    expect(result.message).toContain('@comway@mastodon.example');
  });

  it('testMastodonConnection detecta token inválido', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: 'The access token is invalid' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await testMastodonConnection({ access_token: 'token', instance_url: 'https://mastodon.example' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('invalid');
  });

  it('testMastodonConnection respeta MASTODON_ENABLED=false', async () => {
    // Disable Mastodon at runtime and verify the guard short-circuits the check.
    config.mastodon.enabled = false;
    const result = await testMastodonConnection({ access_token: 'token', instance_url: 'https://mastodon.example' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('MASTODON_ENABLED');
  });

  it('CW-114: toggle mastodon_scheduled_statuses apagado por defecto y activable', () => {
    expect(isMastodonScheduledStatusesEnabled()).toBe(false);
    setFeatureOverride('mastodon_scheduled_statuses', true);
    expect(isMastodonScheduledStatusesEnabled()).toBe(true);
  });

  it('CW-114: scheduleMastodonStatus envía scheduled_at ISO al crear el toot', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        id: 'sched-123',
        scheduled_at: '2026-09-18T12:00:00.000Z',
        params: { text: 'Hola programado' },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const when = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const result = await scheduleMastodonStatus('token', 'https://mastodon.example', 'Hola programado', { scheduledAt: when });
    expect(result.success).toBe(true);
    expect(result.id).toBe('sched-123');
    expect(result.scheduledAt).toBe('2026-09-18T12:00:00.000Z');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://mastodon.example/api/v1/statuses');
    expect(call.init?.method).toBe('POST');
    const body = JSON.parse(call.init?.body as string);
    expect(body.status).toBe('Hola programado');
    expect(body.scheduled_at).toBe(when);
    expect(body.visibility).toBe('public');
  });

  it('CW-114: scheduleMastodonStatus rechaza fechas a menos de 5 minutos', async () => {
    const when = new Date(Date.now() + 60 * 1000).toISOString();
    const result = await scheduleMastodonStatus('token', 'https://mastodon.example', 'Muy pronto', { scheduledAt: when });
    expect(result.success).toBe(false);
    expect(result.error).toContain('5 minutos');
    expect(fetchCalls.length).toBe(0);
  });

  it('CW-114: scheduleMastodonStatus propaga el error de la instancia (fallback lo decide el llamador)', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: 'Validation failed: Scheduled status too close to now' }), {
        status: 422,
        headers: { 'Content-Type': 'application/json' },
      });

    const when = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const result = await scheduleMastodonStatus('token', 'https://mastodon.example', 'Hola', { scheduledAt: when });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Validation failed');
  });

  it('CW-114: listMastodonScheduledStatuses lista los toots programados', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init: undefined });
      return new Response(JSON.stringify([
        { id: 71, scheduled_at: '2026-09-18T12:00:00.000Z', params: { text: 'Toot programado' } },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await listMastodonScheduledStatuses('token', 'https://mastodon.example');
    expect(result.success).toBe(true);
    expect(result.items?.length).toBe(1);
    expect(result.items?.[0].id).toBe('71');
    expect(result.items?.[0].text).toBe('Toot programado');
    expect(fetchCalls[0].url).toBe('https://mastodon.example/api/v1/scheduled_statuses');
  });
});
