/**
 * threads.test.ts - Unit tests for the Threads OAuth and publishing connector.
 *
 * Verifies authorization URL generation, token exchange, user/profile retrieval,
 * media publishing, insights fetching, and connection health checks.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';

// Threads OAuth credentials used by the connector under test.
process.env.THREADS_CLIENT_ID = 'test-client-id';
process.env.THREADS_CLIENT_SECRET = 'test-client-secret';
process.env.THREADS_REDIRECT_URI = 'http://localhost:4322/admin/threads/callback';

const {
  getThreadsAuthUrl,
  exchangeThreadsCode,
  getThreadsUser,
  publishThreadsPost,
  publishThreadsCarousel,
  fetchThreadsInsights,
  testThreadsConnection,
  isThreadsCrosspostInstagramEnabled,
  isThreadsPollsEnabled,
  isThreadsCarouselsEnabled,
} = await import('./threads');
import { setFeatureOverride, clearFeatureOverrides } from './db';

// Save the real fetch so each test can restore it in afterEach.
const originalFetch = global.fetch;

/**
 * Threads connector - Tests the Threads OAuth and publishing wrapper.
 *
 * Mocks global.fetch to verify authorization URLs, token exchange, profile
 * retrieval, container-based publishing, insights, and connection checks.
 */
describe('Threads connector', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('getThreadsAuthUrl construye URL de OAuth con state', () => {
    const url = getThreadsAuthUrl('state-123');
    expect(url).toContain('https://www.threads.net/oauth_authorize');
    expect(url).toContain('client_id=test-client-id');
    expect(url).toContain('state=state-123');
    expect(url).toContain('scope=');
  });

  it('exchangeThreadsCode intercambia código por tokens', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        access_token: 'access-123',
        expires_in: 3600,
        scope: 'threads_basic,threads_content_publish',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await exchangeThreadsCode('code-123');
    expect(result.success).toBe(true);
    expect(result.accessToken).toBe('access-123');
    expect(result.expiresIn).toBe(3600);
    expect(result.scopes).toBe('threads_basic,threads_content_publish');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://graph.threads.net/oauth/access_token');
    expect(call.init?.method).toBe('POST');
    const body = new URLSearchParams(call.init?.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('code-123');
    expect(body.get('client_id')).toBe('test-client-id');
  });

  it('exchangeThreadsCode maneja error de OAuth', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: 'invalid_grant', error_message: 'Código inválido' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await exchangeThreadsCode('code-123');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Código inválido');
  });

  it('getThreadsUser devuelve usuario', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({
        id: 'user-123',
        username: 'comway',
        threads_profile_picture_url: 'https://example.com/avatar.jpg',
        threads_biography: 'Bio',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const result = await getThreadsUser('token');
    expect(result.success).toBe(true);
    expect(result.user?.id).toBe('user-123');
    expect(result.user?.username).toBe('comway');
  });

  it('publishThreadsPost publica texto', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      // First call creates the container; second call publishes it.
      if (url.includes('/threads_publish')) {
        return new Response(JSON.stringify({ id: 'post-123' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ id: 'container-123' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await publishThreadsPost('token', 'user-123', 'Hola Threads');
    expect(result.success).toBe(true);
    expect(result.id).toBe('post-123');
    expect(fetchCalls.some(c => c.url.includes('/user-123/threads'))).toBe(true);
    expect(fetchCalls.some(c => c.url.includes('/user-123/threads_publish'))).toBe(true);
  });

  it('publishThreadsPost publica imagen con URL pública', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      // First call creates the image container; second call publishes it.
      if (url.includes('/threads_publish')) {
        return new Response(JSON.stringify({ id: 'post-456' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ id: 'container-456' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await publishThreadsPost('token', 'user-123', 'Imagen', { imageUrl: 'https://example.com/image.jpg' });
    expect(result.success).toBe(true);
    expect(result.id).toBe('post-456');
    const containerCall = fetchCalls.find(c => c.url.includes('/user-123/threads'));
    expect(containerCall).toBeDefined();
    const body = JSON.parse(containerCall!.init?.body as string);
    expect(body.media_type).toBe('IMAGE');
    expect(body.url).toBe('https://example.com/image.jpg');
  });

  it('publishThreadsPost rechaza imagen sin URL', async () => {
    const result = await publishThreadsPost('token', 'user-123', 'Imagen', { imageUrl: '' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('URL pública');
  });

  it('fetchThreadsInsights devuelve métricas', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({
        data: [
          { name: 'likes', values: [{ value: 10 }] },
          { name: 'replies', values: [{ value: 2 }] },
          { name: 'quotes', values: [{ value: 1 }] },
          { name: 'reposts', values: [{ value: 3 }] },
          { name: 'views', values: [{ value: 100 }] },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const result = await fetchThreadsInsights('token', 'post-123');
    expect(result.success).toBe(true);
    expect(result.likes).toBe(10);
    expect(result.replies).toBe(2);
    expect(result.quotes).toBe(1);
    expect(result.reposts).toBe(3);
    expect(result.views).toBe(100);
  });

  it('testThreadsConnection verifica usuario', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({
        id: 'user-123',
        username: 'comway',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const result = await testThreadsConnection({ access_token: 'token', threads_id: 'user-123' });
    expect(result.success).toBe(true);
    expect(result.message).toContain('Conexión OK');
  });

  it('testThreadsConnection detecta token inválido', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid token' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await testThreadsConnection({ access_token: 'token', threads_id: 'user-123' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Invalid token');
  });
});

/**
 * CW-117 - Cross-post a Instagram, encuestas y carruseles (toggles DEFAULT_OFF).
 */
describe('Threads CW-117: cross-post, polls y carruseles', () => {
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
    expect(isThreadsCrosspostInstagramEnabled()).toBe(false);
    expect(isThreadsPollsEnabled()).toBe(false);
    expect(isThreadsCarouselsEnabled()).toBe(false);

    setFeatureOverride('threads_crosspost_instagram', true);
    setFeatureOverride('threads_polls', true);
    setFeatureOverride('threads_carousels', true);

    expect(isThreadsCrosspostInstagramEnabled()).toBe(true);
    expect(isThreadsPollsEnabled()).toBe(true);
    expect(isThreadsCarouselsEnabled()).toBe(true);
  });

  it('poll con toggle apagado devuelve error que menciona Módulos', async () => {
    const result = await publishThreadsPost('token', 'user-123', 'Hola', { pollOptions: ['A', 'B'] });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Módulos');
  });

  it('poll con toggle activo crea container TEXT con poll de 2 opciones', async () => {
    setFeatureOverride('threads_polls', true);
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('/threads_publish')) {
        return new Response(JSON.stringify({ id: 'post-poll' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ id: 'container-poll' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await publishThreadsPost('token', 'user-123', 'Votá', { pollOptions: ['A', 'B'] });
    expect(result.success).toBe(true);
    const containerCall = fetchCalls.find(c => c.url.includes('/user-123/threads'));
    const body = JSON.parse(containerCall!.init?.body as string);
    expect(body.media_type).toBe('TEXT');
    expect(body.poll).toEqual([{ text: 'A' }, { text: 'B' }]);
  });

  it('poll con 1 u 5 opciones falla con "entre 2 y 4"', async () => {
    setFeatureOverride('threads_polls', true);
    const one = await publishThreadsPost('token', 'user-123', 'Hola', { pollOptions: ['A'] });
    expect(one.success).toBe(false);
    expect(one.error).toContain('entre 2 y 4');
    const five = await publishThreadsPost('token', 'user-123', 'Hola', { pollOptions: ['A', 'B', 'C', 'D', 'E'] });
    expect(five.success).toBe(false);
    expect(five.error).toContain('entre 2 y 4');
  });

  it('poll con imagen falla: solo se permiten en hilos de texto', async () => {
    setFeatureOverride('threads_polls', true);
    const result = await publishThreadsPost('token', 'user-123', 'Hola', {
      imageUrl: 'https://example.com/image.jpg',
      pollOptions: ['A', 'B'],
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain('solo se permiten en hilos de texto');
  });

  it('cross-post con toggle activo envía is_feed_add=true; apagado falla', async () => {
    setFeatureOverride('threads_crosspost_instagram', true);
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('/threads_publish')) {
        return new Response(JSON.stringify({ id: 'post-cross' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ id: 'container-cross' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const ok = await publishThreadsPost('token', 'user-123', 'Hola', { crosspostToInstagram: true });
    expect(ok.success).toBe(true);
    const containerCall = fetchCalls.find(c => c.url.includes('/user-123/threads'));
    const body = JSON.parse(containerCall!.init?.body as string);
    expect(body.is_feed_add).toBe(true);

    clearFeatureOverrides();
    const off = await publishThreadsPost('token', 'user-123', 'Hola', { crosspostToInstagram: true });
    expect(off.success).toBe(false);
    expect(off.error).toContain('Módulos');
  });

  it('carousel apagado falla; activo crea 2 children y parent CAROUSEL con children', async () => {
    const items = [
      { imageUrl: 'https://example.com/1.jpg' },
      { imageUrl: 'https://example.com/2.jpg', text: 'Segunda' },
    ];

    const off = await publishThreadsCarousel('token', 'user-123', items, 'Carrusel');
    expect(off.success).toBe(false);
    expect(off.error).toContain('Módulos');

    setFeatureOverride('threads_carousels', true);
    let containerCount = 0;
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('/threads_publish')) {
        return new Response(JSON.stringify({ id: 'post-carousel' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      containerCount += 1;
      return new Response(JSON.stringify({ id: `container-${containerCount}` }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await publishThreadsCarousel('token', 'user-123', items, 'Carrusel');
    expect(result.success).toBe(true);
    expect(result.id).toBe('post-carousel');

    const containers = fetchCalls.filter(c => c.url.includes('/user-123/threads') && !c.url.includes('threads_publish'));
    expect(containers.length).toBe(3);
    const child1 = JSON.parse(containers[0].init?.body as string);
    const child2 = JSON.parse(containers[1].init?.body as string);
    expect(child1.media_type).toBe('IMAGE');
    expect(child1.is_carousel_item).toBe(true);
    expect(child2.is_carousel_item).toBe(true);
    const parent = JSON.parse(containers[2].init?.body as string);
    expect(parent.media_type).toBe('CAROUSEL');
    expect(parent.children).toBe('container-1,container-2');
    expect(parent.text).toBe('Carrusel');
    expect(fetchCalls.some(c => c.url.includes('/user-123/threads_publish'))).toBe(true);
  });

  it('carousel de 1 ítem falla con "entre 2 y 10"', async () => {
    setFeatureOverride('threads_carousels', true);
    const result = await publishThreadsCarousel('token', 'user-123', [{ imageUrl: 'https://example.com/1.jpg' }], 'Hola');
    expect(result.success).toBe(false);
    expect(result.error).toContain('entre 2 y 10');
  });
});
