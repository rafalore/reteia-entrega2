/**
 * instagram.test.ts - Unit tests for the Instagram publisher.
 *
 * Covers container creation for image URLs, missing-image rejection,
 * rate-limit handling, unconfigured-account errors, CW-113 accessibility
 * alt_text (toggle instagram_alt_text), REELS publishing from a public
 * video URL and the resumable upload from a local file
 * (toggle instagram_resumable_video), using the Instagram Graph API.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { postToInstagram, postInstagramVideoResumable, isInstagramLoginEnabled, getInstagramLoginAuthUrl, exchangeInstagramLoginCode, exchangeInstagramLoginLongLivedToken, detectInstagramAuthFlow } from './instagram';
import { setFeatureOverride, clearFeatureOverrides } from './db';
import { config } from './config';

/**
 * originalFetch - Reference to the original global fetch implementation.
 *
 * Saved so the global fetch mock installed in beforeEach can be restored
 * cleanly in afterEach.
 */
const originalFetch = global.fetch;

/**
 * describe - Validates the Instagram Graph API publisher end-to-end.
 *
 * Uses a global fetch mock for container creation, resumable upload init,
 * chunk uploads, status polling, and publishing endpoints to exercise
 * image, video URL and resumable video posting without real API calls.
 */
describe('Instagram publisher', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * tempVideo - Path to a fake video file written before each test.
   *
   * Created in beforeEach and removed in afterEach so the resumable
   * upload path has a real local file to read.
   */
  const tempVideo = join(tmpdir(), `panel-instagram-test-${Date.now()}.mp4`);

  /**
   * beforeEach - Resets per-test state and installs a global fetch mock.
   *
   * Clears captured calls and feature overrides, writes a fake video file,
   * and returns synthetic Instagram Graph API responses based on the
   * request URL and method.
   */
  beforeEach(() => {
    fetchCalls = [];
    writeFileSync(tempVideo, 'fake-video-data');
    clearFeatureOverrides();
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      // CW-113: init de subida resumible devuelve container id y upload_url.
      if (url.includes('upload_type=resumable')) {
        return new Response(JSON.stringify({ id: 'container_123', upload_url: 'https://upload.instagram/1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      // CW-113: los chunks de video se suben con PUT a la upload_url pre-firmada.
      if (init?.method === 'PUT') {
        return new Response('', { status: 201 });
      }
      // Creation endpoint returns the container id; publish endpoint returns media id.
      if (url.includes('/media?')) {
        return new Response(JSON.stringify({ id: 'container_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/media_publish')) {
        return new Response(JSON.stringify({ id: 'media_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ status_code: 'FINISHED' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  });

  /**
   * afterEach - Restores the original global fetch and removes the temp video.
   */
  afterEach(() => {
    global.fetch = originalFetch;
    try { if (unlinkSync) unlinkSync(tempVideo); } catch {}
  });

  it('publica imagen desde URL pública', async () => {
    const result = await postToInstagram(
      { instagram_id: 'IG123', access_token: 'token' },
      'Hola Instagram',
      'https://example.com/hero.webp'
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('media_123');
    expect(result.url).toBe('https://instagram.com/p/media_123');
    const containerCall = fetchCalls.find(c => c.url.includes('/IG123/media'));
    expect(containerCall).toBeDefined();
    expect(containerCall!.url).toContain('image_url=');
  });

  it('rechaza publicación sin imagen', async () => {
    // Instagram requires an image_url; calling without one should fail gracefully.
    const result = await postToInstagram(
      { instagram_id: 'IG123', access_token: 'token' },
      'Solo texto'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('imagen');
  });

  it('maneja rate limit al crear container', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response(JSON.stringify({ error: { message: 'Rate limit', code: 4 } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'retry-after': '30' },
      });
    };
    const result = await postToInstagram(
      { instagram_id: 'IG123', access_token: 'token' },
      'Hola',
      'https://example.com/hero.webp'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Rate limit');
  });

  it('maneja cuenta no configurada', async () => {
    // Null instagram_id/access_token should trigger the unconfigured-account error path.
    const result = await postToInstagram(
      { instagram_id: null, access_token: null },
      'Hola'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('no configurada');
  });

  it('CW-113: omite alt_text por defecto (toggle apagado)', async () => {
    const result = await postToInstagram(
      { instagram_id: 'IG123', access_token: 'token' },
      'Hola Instagram',
      'https://example.com/hero.webp',
      undefined,
      undefined,
      'Foto del equipo de Comway'
    );
    expect(result.success).toBe(true);
    const containerCall = fetchCalls.find(c => c.url.includes('/IG123/media'));
    expect(containerCall).toBeDefined();
    expect(containerCall!.url).not.toContain('alt_text=');
  });

  it('CW-113: envía alt_text en el container con toggle instagram_alt_text activo', async () => {
    setFeatureOverride('instagram_alt_text', true);
    const result = await postToInstagram(
      { instagram_id: 'IG123', access_token: 'token' },
      'Hola Instagram',
      'https://example.com/hero.webp',
      undefined,
      undefined,
      'Foto del equipo de Comway'
    );
    expect(result.success).toBe(true);
    const containerCall = fetchCalls.find(c => c.url.includes('/IG123/media'));
    expect(containerCall).toBeDefined();
    expect(containerCall!.url).toContain('alt_text=');
    expect(decodeURIComponent(containerCall!.url.replace(/\+/g, ' '))).toContain('Foto del equipo de Comway');
  });

  it('S1: video_url con toggle resumible apagado devuelve error explícito (nunca omite en silencio)', async () => {
    const result = await postToInstagram(
      { instagram_id: 'IG123', access_token: 'token' },
      'Hola Instagram',
      undefined,
      undefined,
      'https://example.com/video.mp4'
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Video para Instagram requiere activar la carga resumible');
    expect(fetchCalls.some(c => c.url.includes('media_type=REELS'))).toBe(false);
  });

  it('S1: video_path local con toggle resumible apagado devuelve error explícito', async () => {
    const result = await postToInstagram(
      { instagram_id: 'IG123', access_token: 'token' },
      'Hola Instagram',
      undefined,
      undefined,
      undefined,
      undefined,
      tempVideo
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Video para Instagram requiere activar la carga resumible');
    expect(fetchCalls.some(c => c.url.includes('upload_type=resumable'))).toBe(false);
  });

  it('S1: video_path local con toggle activo sube por resumable upload', async () => {
    setFeatureOverride('instagram_resumable_video', true);
    const result = await postToInstagram(
      { instagram_id: 'IG123', access_token: 'token' },
      'Mi REEL desde Lanzar',
      undefined,
      undefined,
      undefined,
      undefined,
      tempVideo
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('media_123');
    expect(result.url).toBe('https://instagram.com/p/media_123');
    // Init resumible: POST con upload_type=resumable.
    const initCall = fetchCalls.find(c => c.url.includes('upload_type=resumable'));
    expect(initCall).toBeDefined();
    expect(initCall!.init?.method).toBe('POST');
    // Upload: PUT a la upload_url pre-firmada con Content-Range.
    const uploadCall = fetchCalls.find(c => c.url.includes('upload.instagram'));
    expect(uploadCall).toBeDefined();
    expect(uploadCall!.init?.method).toBe('PUT');
    // Publish final.
    expect(fetchCalls.some(c => c.url.includes('/media_publish'))).toBe(true);
  });

  it('CW-113: publica video por URL pública como REELS con toggle activo', async () => {
    setFeatureOverride('instagram_resumable_video', true);
    const result = await postToInstagram(
      { instagram_id: 'IG123', access_token: 'token' },
      'Mi primer REEL',
      undefined,
      undefined,
      'https://example.com/video.mp4'
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('media_123');
    const containerCall = fetchCalls.find(c => c.url.includes('/IG123/media'));
    expect(containerCall).toBeDefined();
    expect(containerCall!.url).toContain('media_type=REELS');
    expect(containerCall!.url).toContain('video_url=');
    expect(fetchCalls.some(c => c.url.includes('/media_publish'))).toBe(true);
  });

  it('CW-113: sube video local por subida resumible con toggle activo', async () => {
    setFeatureOverride('instagram_resumable_video', true);
    const result = await postInstagramVideoResumable(
      { instagram_id: 'IG123', access_token: 'token' },
      'Mi REEL subido',
      tempVideo
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('media_123');
    expect(result.url).toBe('https://instagram.com/p/media_123');
    // Init resumible: POST con upload_type=resumable.
    const initCall = fetchCalls.find(c => c.url.includes('upload_type=resumable'));
    expect(initCall).toBeDefined();
    expect(initCall!.init?.method).toBe('POST');
    // Upload: PUT a la upload_url pre-firmada con Content-Range.
    const uploadCall = fetchCalls.find(c => c.url.includes('upload.instagram'));
    expect(uploadCall).toBeDefined();
    expect(uploadCall!.init?.method).toBe('PUT');
    const headers = uploadCall!.init?.headers as Record<string, string>;
    expect(headers['Content-Range']).toContain('bytes 0-');
    expect(headers['Authorization']).toBe('OAuth token');
    // Publish final.
    expect(fetchCalls.some(c => c.url.includes('/media_publish'))).toBe(true);
  });

  it('CW-113: rechaza subida resumible con cuenta no configurada', async () => {
    setFeatureOverride('instagram_resumable_video', true);
    const result = await postInstagramVideoResumable(
      { instagram_id: null, access_token: null },
      'Hola',
      tempVideo
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('no configurada');
  });
});

/**
 * describe - CW-124: Instagram Login (Instagram API with Instagram Login).
 *
 * Uses a global fetch mock for the Instagram Login token endpoints and
 * verifies the instagram_login toggle, URL building, token exchanges and
 * per-account flow detection.
 */
describe('Instagram Login (CW-124)', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * beforeEach - Resets per-test state, enables the toggle and mocks fetch.
   *
   * Also points the Instagram Login config at test credentials so the
   * URL builder and exchanges have an app id/secret to work with.
   */
  beforeEach(() => {
    fetchCalls = [];
    clearFeatureOverrides();
    setFeatureOverride('instagram_login', true);
    config.instagramLogin.appId = 'ig-login-app-id';
    config.instagramLogin.appSecret = 'ig-login-app-secret';
    config.instagramLogin.redirectUri = 'http://localhost:4322/admin/instagram/login-callback';
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      if (url.includes('ig_exchange_token')) {
        return new Response(JSON.stringify({ access_token: 'long-lived-token', expires_in: 5183944 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ access_token: 'short-lived-token', user_id: 123456789 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  });

  /**
   * afterEach - Restores the original fetch and clears feature overrides.
   */
  afterEach(() => {
    global.fetch = originalFetch;
    clearFeatureOverrides();
  });

  it('CW-124: toggle instagram_login apagado por defecto y activable', () => {
    clearFeatureOverrides();
    expect(isInstagramLoginEnabled()).toBe(false);
    setFeatureOverride('instagram_login', true);
    expect(isInstagramLoginEnabled()).toBe(true);
  });

  it('CW-124: getInstagramLoginAuthUrl con toggle OFF devuelve error de Módulos', () => {
    clearFeatureOverrides();
    const result = getInstagramLoginAuthUrl('state-1');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Activalo desde Módulos');
  });

  it('CW-124: getInstagramLoginAuthUrl arma instagram.com/oauth/authorize con scopes instagram_business_*', () => {
    const result = getInstagramLoginAuthUrl('state-abc');
    expect(result.success).toBe(true);
    const url = new URL(result.url!);
    expect(url.origin + url.pathname).toBe('https://www.instagram.com/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('ig-login-app-id');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:4322/admin/instagram/login-callback');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toBe('state-abc');
    expect(url.searchParams.get('scope')).toContain('instagram_business_basic');
    expect(url.searchParams.get('scope')).toContain('instagram_business_content_publish');
  });

  it('CW-124: getInstagramLoginAuthUrl sin appId devuelve error de credenciales', () => {
    config.instagramLogin.appId = '';
    const result = getInstagramLoginAuthUrl('state-1');
    expect(result.success).toBe(false);
    expect(result.error).toContain('no configuradas');
  });

  it('CW-124: exchangeInstagramLoginCode con toggle OFF no llama a la API', async () => {
    clearFeatureOverrides();
    const result = await exchangeInstagramLoginCode('code-1');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Activalo desde Módulos');
    expect(fetchCalls).toHaveLength(0);
  });

  it('CW-124: exchangeInstagramLoginCode POST a api.instagram.com devuelve token corto y user_id', async () => {
    const result = await exchangeInstagramLoginCode('code-1');
    expect(result.success).toBe(true);
    expect(result.accessToken).toBe('short-lived-token');
    expect(result.userId).toBe('123456789');
    const call = fetchCalls[0];
    expect(call.url).toBe('https://api.instagram.com/oauth/access_token');
    expect(call.init?.method).toBe('POST');
    const body = new URLSearchParams(call.init?.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('client_id')).toBe('ig-login-app-id');
    expect(body.get('client_secret')).toBe('ig-login-app-secret');
    expect(body.get('code')).toBe('code-1');
  });

  it('CW-124: exchangeInstagramLoginLongLivedToken cambia a graph.instagram.com con ig_exchange_token', async () => {
    const result = await exchangeInstagramLoginLongLivedToken('short-lived-token');
    expect(result.success).toBe(true);
    expect(result.accessToken).toBe('long-lived-token');
    expect(result.expiresIn).toBe(5183944);
    const call = fetchCalls[0];
    expect(call.url).toContain('https://graph.instagram.com/access_token');
    expect(call.url).toContain('grant_type=ig_exchange_token');
    expect(call.url).toContain('access_token=short-lived-token');
  });

  it('CW-124: detectInstagramAuthFlow distingue login/facebook y sugiere migración', () => {
    expect(detectInstagramAuthFlow({ auth_flow: 'instagram_login' }).flow).toBe('instagram_login');
    expect(detectInstagramAuthFlow({ auth_flow: 'login' }).flow).toBe('instagram_login');
    const fb = detectInstagramAuthFlow({ auth_flow: 'facebook_login' });
    expect(fb.flow).toBe('facebook_login');
    expect(fb.hint).toContain('Login de Instagram');
    // Sin metadata se asume el flujo histórico (Facebook Login) con hint de migración.
    const legacy = detectInstagramAuthFlow({});
    expect(legacy.flow).toBe('facebook_login');
    expect(legacy.hint).toBeDefined();
  });
});
