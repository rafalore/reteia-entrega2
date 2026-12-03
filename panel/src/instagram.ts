import { assertAgentEnabled } from './agent-killswitch';
/*
 * panel/src/instagram.ts
 *
 * Instagram Business social connector.
 *
 * Purpose:
 *   Link Instagram Business accounts through Facebook OAuth, list business
 *   accounts attached to Facebook pages, publish photo posts, and fetch media
 *   metrics.
 *
 * Responsibilities:
 *   - Build Instagram/Facebook OAuth dialog URLs.
 *   - Exchange codes for Instagram Business access tokens.
 *   - Discover Instagram Business accounts linked to managed Facebook pages.
 *   - Resolve image URLs (Instagram requires a public image URL).
 *   - Create media containers, wait for processing, and publish posts.
 *   - CW-113: alt_text de accesibilidad (toggle instagram_alt_text) y video
 *     REELS por URL pública o subida resumible desde archivo local (toggle
 *     instagram_resumable_video).
 *   - Carruseles de 2 a 10 items (toggle instagram_carousel): containers
 *     hijos con is_carousel_item y container padre CAROUSEL.
 *   - Retrieve likes, comments, impressions, reach, shares, saves, watch time
 *     and average watch time for media (CW-185 métricas enriquecidas).
 *   - Audience insights (CW-185): online_followers y follower_demographics
 *     persistidos en metadata para best-time real y targeting del boost.
 *
 * Related files:
 *   - panel/src/facebook.ts         Page listing and token helpers.
 *   - panel/src/social-utils.ts     Shared error formatting/interpretation and result types.
 *   - panel/src/config.ts           Instagram/Facebook app credentials.
 *   - panel/src/logger.ts           Structured logging.
 *   - panel/src/social-routes.ts    HTTP routes that call these functions.
 */

import { config } from './config';
import { logger } from './logger';
import { getFeatureOverride, getInstagramAccountById, updateInstagramAccount } from './db';
import { readFileSync } from 'fs';
import { listFacebookPages } from './facebook';
import { formatSocialApiError, interpretSocialApiError, type SocialPostResult } from './social-utils';

const GRAPH_BASE = 'https://graph.facebook.com/v18.0';

/**
 * Check whether Instagram alt_text support is enabled.
 * Toggle instagram_alt_text, DEFAULT_OFF (CW-113).
 */
export function isInstagramAltTextEnabled(): boolean {
  return getFeatureOverride('instagram_alt_text') === true;
}

/**
 * Check whether Instagram video publishing (REELS + resumable upload) is enabled.
 * Toggle instagram_resumable_video, DEFAULT_OFF (CW-113).
 */
export function isInstagramResumableVideoEnabled(): boolean {
  return getFeatureOverride('instagram_resumable_video') === true;
}

/**
 * Check whether the Instagram Login flow (Instagram API with Instagram Login)
 * is enabled as an alternative to Facebook Login.
 * Toggle instagram_login, DEFAULT_OFF (CW-124).
 */
export function isInstagramLoginEnabled(): boolean {
  return getFeatureOverride('instagram_login') === true;
}

/**
 * Check whether Instagram carousel publishing (2-10 items) is enabled.
 * Toggle instagram_carousel, DEFAULT_OFF.
 */
export function isInstagramCarouselEnabled(): boolean {
  return getFeatureOverride('instagram_carousel') === true;
}

/**
 * Maximum number of items allowed in an Instagram carousel.
 */
export const INSTAGRAM_CAROUSEL_MAX_ITEMS = 10;

/**
 * Minimum number of items required for an Instagram carousel.
 */
export const INSTAGRAM_CAROUSEL_MIN_ITEMS = 2;

/**
 * A single carousel item: a public image URL or a public video URL (REEL
 * inside the carousel). alt_text only applies to image items.
 */
export interface InstagramCarouselItem {
  imageUrl?: string;
  videoUrl?: string;
  altText?: string;
}

const INSTAGRAM_LOGIN_AUTH_URL = 'https://www.instagram.com/oauth/authorize';
const INSTAGRAM_LOGIN_TOKEN_URL = 'https://api.instagram.com/oauth/access_token';
const INSTAGRAM_LOGIN_GRAPH_BASE = 'https://graph.instagram.com';

/**
 * @summary Build the Instagram Login (Instagram API with Instagram Login) OAuth URL.
 * @param state - CSRF/state value to round-trip.
 * @returns Full authorization URL, or error when the toggle is OFF or credentials are missing.
 * @example
 *   const { url } = getInstagramLoginAuthUrl(state);
 */
export function getInstagramLoginAuthUrl(state: string): { success: boolean; url?: string; error?: string } {
  if (!isInstagramLoginEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Login de Instagram (Instagram API con Instagram Login).".' };
  }
  const appId = config.instagramLogin.appId;
  if (!appId) {
    return { success: false, error: 'Instagram Login app credentials no configuradas (INSTAGRAM_LOGIN_APP_ID/INSTAGRAM_LOGIN_APP_SECRET)' };
  }
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: config.instagramLogin.redirectUri,
    scope: config.instagramLogin.scope,
    response_type: 'code',
    state,
  });
  return { success: true, url: `${INSTAGRAM_LOGIN_AUTH_URL}?${params.toString()}` };
}

/**
 * @summary Exchange an Instagram Login authorization code for a short-lived token.
 * @param code - Authorization code returned by Instagram.
 * @returns Short-lived access token (about 1 h) and user id, or error.
 * @example
 *   const tokens = await exchangeInstagramLoginCode(code);
 */
export async function exchangeInstagramLoginCode(code: string): Promise<{
  success: boolean;
  accessToken?: string;
  userId?: string;
  error?: string;
}> {
  if (!isInstagramLoginEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Login de Instagram (Instagram API con Instagram Login).".' };
  }
  try {
    const appId = config.instagramLogin.appId;
    const appSecret = config.instagramLogin.appSecret;
    if (!appId || !appSecret) {
      return { success: false, error: 'Instagram Login app credentials no configuradas (INSTAGRAM_LOGIN_APP_ID/INSTAGRAM_LOGIN_APP_SECRET)' };
    }
    const res = await fetch(INSTAGRAM_LOGIN_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        grant_type: 'authorization_code',
        redirect_uri: config.instagramLogin.redirectUri,
        code,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error || data.error_message) {
      return { success: false, error: data.error_message || data.error?.message || `HTTP ${res.status}` };
    }
    return { success: true, accessToken: data.access_token, userId: data.user_id ? String(data.user_id) : undefined };
  } catch (err: any) {
    logger.warn('[Instagram] login code exchange error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Exchange a short-lived Instagram Login token for a long-lived one (CW-124).
 * @param accessToken - Short-lived token from exchangeInstagramLoginCode.
 * @returns Long-lived access token (about 60 days) and expiry, or error.
 * @example
 *   const longLived = await exchangeInstagramLoginLongLivedToken(tokens.accessToken);
 */
export async function exchangeInstagramLoginLongLivedToken(accessToken: string): Promise<{
  success: boolean;
  accessToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  if (!isInstagramLoginEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Login de Instagram (Instagram API con Instagram Login).".' };
  }
  try {
    const appSecret = config.instagramLogin.appSecret;
    if (!appSecret) {
      return { success: false, error: 'Instagram Login app secret no configurado (INSTAGRAM_LOGIN_APP_SECRET)' };
    }
    const res = await fetch(`${INSTAGRAM_LOGIN_GRAPH_BASE}/access_token?${new URLSearchParams({
      grant_type: 'ig_exchange_token',
      client_secret: appSecret,
      access_token: accessToken,
    })}`);
    const data = await res.json();
    if (!res.ok || data.error || data.error_message) {
      return { success: false, error: data.error_message || data.error?.message || `HTTP ${res.status}` };
    }
    return { success: true, accessToken: data.access_token, expiresIn: data.expires_in };
  } catch (err: any) {
    logger.warn('[Instagram] login long-lived exchange error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Detect the OAuth flow an Instagram account was connected with (CW-124).
 * @param account - Account row or metadata with an optional `auth_flow` field.
 * @returns The detected flow and, for Facebook Login accounts, a migration hint.
 * @example
 *   const { flow, hint } = detectInstagramAuthFlow(account);
 */
export function detectInstagramAuthFlow(account: { auth_flow?: string | null }): {
  flow: 'instagram_login' | 'facebook_login';
  hint?: string;
} {
  const raw = (account.auth_flow || '').toLowerCase().trim();
  if (raw === 'instagram_login' || raw === 'login') {
    return { flow: 'instagram_login' };
  }
  return {
    flow: 'facebook_login',
    hint: 'Esta cuenta se conectó con Facebook Login (Graph API clásico). Si preferís no depender de la página de Facebook vinculada, conectala de nuevo con el módulo "Login de Instagram" activo: usa la Instagram API con Instagram Login y los scopes instagram_business_*. La publicación actual sigue funcionando igual.',
  };
}

/**
 * @summary Build the Instagram Business OAuth dialog URL.
 * @param state - CSRF/state value to round-trip.
 * @returns Full OAuth dialog URL.
 * @example
 *   const url = getInstagramAuthUrl(state);
 */
export function getInstagramAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.instagram.appId || config.facebook.appId,
    redirect_uri: config.instagram.redirectUri,
    scope: config.instagram.scope,
    response_type: 'code',
    state,
  });
  return `https://www.facebook.com/v18.0/dialog/oauth?${params.toString()}`;
}

/**
 * @summary Exchange an OAuth authorization code for an Instagram Business token.
 * @param code - Authorization code returned by Facebook/Instagram.
 * @returns Access token, expiry, or error.
 * @throws Never throws; errors are returned in the result object.
 * @example
 *   const tokens = await exchangeInstagramCode(code);
 */
export async function exchangeInstagramCode(code: string): Promise<{
  success: boolean;
  accessToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  try {
    const appId = config.instagram.appId || config.facebook.appId;
    const appSecret = config.instagram.appSecret || config.facebook.appSecret;
    if (!appId || !appSecret) {
      return { success: false, error: 'Instagram/Facebook app credentials no configuradas' };
    }
    const res = await fetch(`${GRAPH_BASE}/oauth/access_token?${new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: config.instagram.redirectUri,
      code,
    })}`);
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error?.message || `HTTP ${res.status}` };
    }
    return { success: true, accessToken: data.access_token, expiresIn: data.expires_in };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary List Instagram Business accounts linked to Facebook pages.
 * @param accessToken - User access token.
 * @returns Array of business accounts with page linkage, or error.
 * @example
 *   const { accounts } = await listInstagramBusinessAccounts(token);
 */
export async function listInstagramBusinessAccounts(accessToken: string): Promise<{
  success: boolean;
  accounts?: { instagramId: string; pageId: string; pageName: string; username?: string; pageAccessToken: string }[];
  error?: string;
}> {
  const pages = await listFacebookPages(accessToken);
  if (!pages.success) return { success: false, error: pages.error };
  const accounts: { instagramId: string; pageId: string; pageName: string; username?: string; pageAccessToken: string }[] = [];
  for (const page of pages.pages || []) {
    if (!page.access_token) continue;
    try {
      const res = await fetch(`${GRAPH_BASE}/${page.id}?fields=instagram_business_account{username}&access_token=${encodeURIComponent(page.access_token)}`);
      const data = await res.json();
      if (data.instagram_business_account) {
        accounts.push({
          instagramId: data.instagram_business_account.id,
          pageId: page.id,
          pageName: page.name,
          username: data.instagram_business_account.username,
          pageAccessToken: page.access_token,
        });
      }
    } catch {}
  }
  return { success: true, accounts };
}

/**
 * @summary Fetch the public username of an Instagram Business account.
 * @param instagramId - Instagram Business account id.
 * @param accessToken - Access token for the account.
 * @returns Username and id, or error.
 * @example
 *   const profile = await getInstagramProfile(instagramId, token);
 */
export async function getInstagramProfile(instagramId: string, accessToken: string): Promise<{
  success: boolean;
  username?: string;
  id?: string;
  error?: string;
}> {
  try {
    const res = await fetch(`${GRAPH_BASE}/${instagramId}?fields=username&access_token=${encodeURIComponent(accessToken)}`);
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error?.message || `HTTP ${res.status}` };
    }
    return { success: true, username: data.username, id: instagramId };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Instagram requiere una URL pública accesible para la imagen.
 * Si solo se dispone de un path local, intenta subir a un CDN temporal.
 * Sin CDN configurado, devuelve un error claro.
 *
 * @summary Resolve a public image URL for Instagram publishing.
 * @param imageUrl - Optional public image URL.
 * @param imagePath - Optional local image path.
 * @returns Public URL or error message.
 */
async function resolveInstagramImageUrl(imageUrl?: string, imagePath?: string): Promise<{ success: boolean; url?: string; error?: string }> {
  if (imageUrl) {
    return { success: true, url: imageUrl };
  }
  if (imagePath) {
    const s3Bucket = process.env.S3_BUCKET || process.env.AWS_S3_BUCKET;
    const s3Region = process.env.S3_REGION || process.env.AWS_REGION;
    if (s3Bucket && s3Region) {
      return { success: false, error: `CDN temporal (S3) no implementado. Subí manualmente ${imagePath} a S3 y pasá la URL pública.` };
    }
    return { success: false, error: 'Instagram requiere una imagen pública. Configurá S3_BUCKET/S3_REGION o pasá una URL pública en lugar de un path local.' };
  }
  return { success: false, error: 'Instagram requiere una imagen.' };
}

/**
 * @summary Poll an Instagram media container until it finishes processing.
 * @param creationId - Container id returned by media creation.
 * @param accessToken - Access token.
 * @returns Success flag or error.
 */
async function pollInstagramContainerStatus(creationId: string, accessToken: string): Promise<{ success: boolean; error?: string }> {
  for (let i = 0; i < 10; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const statusRes = await fetch(`${GRAPH_BASE}/${creationId}?fields=status_code&access_token=${encodeURIComponent(accessToken)}`);
    if (!statusRes.ok) {
      return { success: false, error: await formatSocialApiError('Instagram', statusRes) };
    }
    const statusData = await statusRes.json();
    if (statusData.error) {
      logger.warn(`[Instagram] status check error:`, statusData.error?.message || JSON.stringify(statusData.error));
      return { success: false, error: interpretSocialApiError('Instagram', statusData.error?.code || 400, statusData.error?.message || 'Error verificando container') };
    }
    if (statusData.status_code === 'FINISHED') return { success: true };
    if (statusData.status_code === 'ERROR') {
      logger.warn('[Instagram] container status ERROR');
      return { success: false, error: 'Error procesando el media en Instagram' };
    }
  }
  return { success: false, error: 'Instagram no terminó de procesar el media a tiempo' };
}

/**
 * @summary Publish a ready Instagram media container.
 * @param instagramId - Instagram Business account id.
 * @param creationId - Container id with status FINISHED.
 * @param accessToken - Access token.
 * @returns Standard social post result.
 */
async function publishInstagramContainer(
  instagramId: string,
  creationId: string,
  accessToken: string
): Promise<SocialPostResult> {
  const publishRes = await fetch(`${GRAPH_BASE}/${instagramId}/media_publish?${new URLSearchParams({
    creation_id: creationId,
    access_token: accessToken,
  })}`, { method: 'POST' });
  if (!publishRes.ok) {
    return { success: false, error: await formatSocialApiError('Instagram', publishRes) };
  }
  const publishData = await publishRes.json();
  if (publishData.error) {
    logger.warn(`[Instagram] publish error:`, publishData.error?.message || JSON.stringify(publishData.error));
    return { success: false, error: interpretSocialApiError('Instagram', publishData.error?.code || 400, publishData.error?.message || 'Error publicando en Instagram') };
  }
  return { success: true, id: publishData.id, url: `https://instagram.com/p/${publishData.id}` };
}

/**
 * @summary Initialize a resumable Instagram video upload (CW-113).
 * @param instagramId - Instagram Business account id.
 * @param accessToken - Access token.
 * @param opts - Video file size plus optional caption.
 * @returns Container id and pre-signed upload URL, or error.
 */
export async function initInstagramResumableUpload(
  instagramId: string,
  accessToken: string,
  opts: { fileSize: number; caption?: string }
): Promise<{ success: boolean; creationId?: string; uploadUrl?: string; error?: string }> {
  try {
    const params = new URLSearchParams({
      media_type: 'REELS',
      upload_type: 'resumable',
      access_token: accessToken,
    });
    if (opts.caption) params.set('caption', opts.caption);
    const res = await fetch(`${GRAPH_BASE}/${instagramId}/media?${params}`, {
      method: 'POST',
      headers: {
        Authorization: `OAuth ${accessToken}`,
        'file_offset': '0',
      },
    });
    if (!res.ok) {
      return { success: false, error: await formatSocialApiError('Instagram', res) };
    }
    const data = await res.json();
    if (data.error) {
      return { success: false, error: interpretSocialApiError('Instagram', data.error?.code || 400, data.error?.message || 'Error iniciando subida resumible') };
    }
    const creationId = data.id ? String(data.id) : undefined;
    const uploadUrl = data.upload_url || res.headers.get('uri') || undefined;
    if (!creationId || !uploadUrl) {
      return { success: false, error: 'Instagram no devolvió upload_url para la subida resumible' };
    }
    return { success: true, creationId, uploadUrl };
  } catch (err: any) {
    logger.warn('[Instagram] init resumable error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Chunk size for resumable uploads (8 MB).
 */
const INSTAGRAM_UPLOAD_CHUNK_SIZE = 8 * 1024 * 1024;

/**
 * @summary Upload video bytes to a resumable upload URL in chunks (CW-113).
 * @param uploadUrl - Pre-signed upload URL from initInstagramResumableUpload.
 * @param buffer - Raw video bytes.
 * @param accessToken - Access token (sent as OAuth Authorization header).
 * @returns Success flag or error.
 */
export async function uploadInstagramVideoChunks(
  uploadUrl: string,
  buffer: Buffer,
  accessToken: string
): Promise<{ success: boolean; error?: string }> {
  try {
    for (let offset = 0; offset < buffer.length; offset += INSTAGRAM_UPLOAD_CHUNK_SIZE) {
      const chunk = buffer.subarray(offset, offset + INSTAGRAM_UPLOAD_CHUNK_SIZE);
      const end = offset + chunk.length - 1;
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          Authorization: `OAuth ${accessToken}`,
          'Content-Type': 'application/octet-stream',
          'Content-Range': `bytes ${offset}-${end}/${buffer.length}`,
          'file_offset': String(offset),
        },
        body: new Uint8Array(chunk),
      });
      if (!res.ok && res.status !== 201) {
        const text = await res.text().catch(() => '');
        return { success: false, error: `Error subiendo video a Instagram: HTTP ${res.status} ${text}` };
      }
    }
    return { success: true };
  } catch (err: any) {
    logger.warn('[Instagram] upload chunks error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Publish a local video file to Instagram via resumable upload (CW-113).
 * @param account - Account with instagram_id and access_token.
 * @param caption - Post caption text.
 * @param videoPath - Local video file path.
 * @param altText - Optional accessibility alt text.
 * @returns Standard social post result.
 */
export async function postInstagramVideoResumable(
  account: { instagram_id: string | null; access_token: string | null },
  caption: string,
  videoPath: string,
  altText?: string
): Promise<SocialPostResult> {
  try {
    if (!account.instagram_id || !account.access_token) {
      return { success: false, error: 'Cuenta de Instagram no configurada' };
    }
    const buffer = readFileSync(videoPath);
    const init = await initInstagramResumableUpload(account.instagram_id, account.access_token, {
      fileSize: buffer.length,
      caption,
    });
    if (!init.success) return { success: false, error: init.error };
    const upload = await uploadInstagramVideoChunks(init.uploadUrl!, buffer, account.access_token);
    if (!upload.success) return { success: false, error: upload.error };
    const poll = await pollInstagramContainerStatus(init.creationId!, account.access_token);
    if (!poll.success) return { success: false, error: poll.error };
    if (altText && isInstagramAltTextEnabled()) {
      logger.info('[Instagram] alt_text no aplica a videos REELS; se omite.');
    }
    return await publishInstagramContainer(account.instagram_id, init.creationId!, account.access_token);
  } catch (err: any) {
    logger.warn('[Instagram] resumable video error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Validate carousel items before publishing.
 * @param items - Candidate carousel items.
 * @returns Error message in Spanish when invalid, undefined when valid.
 */
function validateInstagramCarouselItems(items: InstagramCarouselItem[]): string | undefined {
  if (items.length < INSTAGRAM_CAROUSEL_MIN_ITEMS) {
    return `El carrusel de Instagram necesita al menos ${INSTAGRAM_CAROUSEL_MIN_ITEMS} items`;
  }
  if (items.length > INSTAGRAM_CAROUSEL_MAX_ITEMS) {
    return `El carrusel de Instagram permite hasta ${INSTAGRAM_CAROUSEL_MAX_ITEMS} items`;
  }
  for (const item of items) {
    if (!item.imageUrl && !item.videoUrl) {
      return 'Cada item del carrusel necesita una URL de imagen o de video';
    }
    if (item.imageUrl && item.videoUrl) {
      return 'Cada item del carrusel es una imagen O un video, no ambos';
    }
  }
  return undefined;
}

/**
 * @summary Publish a carousel (2-10 items) to an Instagram Business account.
 * @param instagramId - Instagram Business account id.
 * @param accessToken - Access token.
 * @param caption - Post caption text.
 * @param items - Carousel items (public image or video URLs).
 * @returns Standard social post result.
 */
async function postInstagramCarousel(
  instagramId: string,
  accessToken: string,
  caption: string,
  items: InstagramCarouselItem[]
): Promise<SocialPostResult> {
  const validationError = validateInstagramCarouselItems(items);
  if (validationError) return { success: false, error: validationError };

  // Step 1: create one child container per item with is_carousel_item=true.
  const childrenIds: string[] = [];
  for (const item of items) {
    const params = new URLSearchParams({
      is_carousel_item: 'true',
      access_token: accessToken,
    });
    if (item.imageUrl) {
      params.set('image_url', item.imageUrl);
    } else {
      params.set('media_type', 'VIDEO');
      params.set('video_url', item.videoUrl!);
    }
    if (item.altText && item.imageUrl && isInstagramAltTextEnabled()) {
      params.set('alt_text', item.altText.slice(0, 500));
    }
    const res = await fetch(`${GRAPH_BASE}/${instagramId}/media?${params}`, { method: 'POST' });
    if (!res.ok) {
      return { success: false, error: await formatSocialApiError('Instagram', res) };
    }
    const data = await res.json();
    if (data.error) {
      logger.warn(`[Instagram] carousel child container error:`, data.error?.message || JSON.stringify(data.error));
      return { success: false, error: interpretSocialApiError('Instagram', data.error?.code || 400, data.error?.message || 'Error creando container del carrusel') };
    }
    childrenIds.push(String(data.id));
  }

  // Step 2: wait for every child container to finish processing.
  for (const childId of childrenIds) {
    const poll = await pollInstagramContainerStatus(childId, accessToken);
    if (!poll.success) return { success: false, error: poll.error };
  }

  // Step 3: create the parent container with media_type=CAROUSEL.
  const parentParams = new URLSearchParams({
    media_type: 'CAROUSEL',
    children: childrenIds.join(','),
    caption,
    access_token: accessToken,
  });
  const parentRes = await fetch(`${GRAPH_BASE}/${instagramId}/media?${parentParams}`, { method: 'POST' });
  if (!parentRes.ok) {
    return { success: false, error: await formatSocialApiError('Instagram', parentRes) };
  }
  const parentData = await parentRes.json();
  if (parentData.error) {
    logger.warn(`[Instagram] carousel parent container error:`, parentData.error?.message || JSON.stringify(parentData.error));
    return { success: false, error: interpretSocialApiError('Instagram', parentData.error?.code || 400, parentData.error?.message || 'Error creando container padre del carrusel') };
  }
  const parentId = String(parentData.id);

  // Step 4: poll the parent container and publish it.
  const parentPoll = await pollInstagramContainerStatus(parentId, accessToken);
  if (!parentPoll.success) return { success: false, error: parentPoll.error };
  return await publishInstagramContainer(instagramId, parentId, accessToken);
}

/**
 * @summary Publish a photo post to an Instagram Business account.
 * @param account - Account with instagram_id and access_token.
 * @param caption - Post caption text.
 * @param imageUrl - Optional public image URL.
 * @param imagePath - Optional local image path (requires public URL resolution).
 * @param videoUrl - Optional public video URL; published as REELS only with the
 *   instagram_resumable_video toggle ON (CW-113). With the toggle OFF the
 *   video is never silently skipped: an explicit error is returned (S1).
 * @param altText - Optional accessibility alt text for the photo; sent only with
 *   the instagram_alt_text toggle ON (CW-113).
 * @param videoPath - Optional local video file path; uploaded via the Resumable
 *   Upload API as REELS only with the instagram_resumable_video toggle ON (S1).
 *   With the toggle OFF an explicit error is returned, never a silent skip.
 * @param carouselItems - Optional carousel items (2-10) published as CAROUSEL
 *   with the instagram_carousel toggle ON. Photo/Reels parameters are ignored
 *   when carousel items are provided.
 * @returns Standard social post result.
 * @example
 *   await postToInstagram(account, '¡Hola!', 'https://cdn.example.com/image.webp');
 */
export async function postToInstagram(
  account: { instagram_id: string | null; access_token: string | null; page_id?: string | null },
  caption: string,
  imageUrl?: string,
  imagePath?: string,
  videoUrl?: string,
  altText?: string,
  videoPath?: string,
  carouselItems?: InstagramCarouselItem[]
): Promise<SocialPostResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  try {
    if (!account.instagram_id || !account.access_token) {
      return { success: false, error: 'Cuenta de Instagram no configurada' };
    }

    // Carrusel (2-10 items): containers hijos con is_carousel_item, container
    // padre CAROUSEL con children. Opt-in con el toggle instagram_carousel.
    if (carouselItems && carouselItems.length > 0) {
      if (!isInstagramCarouselEnabled()) {
        return { success: false, error: 'El carrusel de Instagram requiere activar el módulo "Carrusel en Instagram" desde Módulos → Redes' };
      }
      return await postInstagramCarousel(account.instagram_id, account.access_token, caption, carouselItems);
    }

    // S1: un video nunca se omite en silencio. Sin el toggle activo se
    // devuelve un error explícito; con el toggle, el video local se sube
    // por la Resumable Upload API y el video por URL pública se publica
    // como REELS (CW-113).
    if (videoPath || videoUrl) {
      if (!isInstagramResumableVideoEnabled()) {
        return { success: false, error: 'Video para Instagram requiere activar la carga resumible en configuración' };
      }
      if (videoPath) {
        return await postInstagramVideoResumable(account, caption, videoPath, altText);
      }
      const params = new URLSearchParams({
        media_type: 'REELS',
        video_url: videoUrl!,
        caption,
        access_token: account.access_token,
      });
      const containerRes = await fetch(`${GRAPH_BASE}/${account.instagram_id}/media?${params}`, { method: 'POST' });
      if (!containerRes.ok) {
        return { success: false, error: await formatSocialApiError('Instagram', containerRes) };
      }
      const containerData = await containerRes.json();
      if (containerData.error) {
        logger.warn(`[Instagram] container error:`, containerData.error?.message || JSON.stringify(containerData.error));
        return { success: false, error: interpretSocialApiError('Instagram', containerData.error?.code || 400, containerData.error?.message || 'Error creando container') };
      }
      const poll = await pollInstagramContainerStatus(String(containerData.id), account.access_token);
      if (!poll.success) return { success: false, error: poll.error };
      return await publishInstagramContainer(account.instagram_id, String(containerData.id), account.access_token);
    }

    // Instagram Basic Display/Business API requires a publicly reachable image URL.
    const image = await resolveInstagramImageUrl(imageUrl, imagePath);
    if (!image.success) {
      return { success: false, error: image.error };
    }

    // Step 1: create a media container with the image URL and caption.
    const containerParams = new URLSearchParams({
      image_url: image.url!,
      caption,
      access_token: account.access_token,
    });
    // CW-113: alt_text de accesibilidad (solo con el toggle activo).
    if (altText && isInstagramAltTextEnabled()) {
      containerParams.set('alt_text', altText.slice(0, 500));
    }
    const containerRes = await fetch(`${GRAPH_BASE}/${account.instagram_id}/media?${containerParams}`, { method: 'POST' });
    if (!containerRes.ok) {
      return { success: false, error: await formatSocialApiError('Instagram', containerRes) };
    }
    const containerData = await containerRes.json();
    if (containerData.error) {
      logger.warn(`[Instagram] container error:`, containerData.error?.message || JSON.stringify(containerData.error));
      return { success: false, error: interpretSocialApiError('Instagram', containerData.error?.code || 400, containerData.error?.message || 'Error creando container') };
    }
    const creationId = containerData.id;

    // Step 2: poll the container status until it finishes processing or errors.
    const poll = await pollInstagramContainerStatus(String(creationId), account.access_token);
    if (!poll.success) return { success: false, error: poll.error };

    // Step 3: publish the container.
    return await publishInstagramContainer(account.instagram_id, String(creationId), account.access_token);
  } catch (err: any) {
    logger.warn('[Instagram] post error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Insights metrics supported per Instagram media type. Requesting a metric
 * that does not apply to the media type makes the whole Graph API call fail,
 * so the metric list is chosen from the media_type returned by the API.
 */
const INSTAGRAM_INSIGHT_METRICS_BY_MEDIA_TYPE: Record<string, string[]> = {
  IMAGE: ['impressions', 'reach', 'shares', 'saves'],
  VIDEO: ['reach', 'shares', 'saves', 'video_views', 'watch_time', 'average_watch_time'],
  REELS: ['reach', 'shares', 'saves', 'video_views', 'watch_time', 'average_watch_time'],
  CAROUSEL_ALBUM: [
    'carousel_album_impressions', 'carousel_album_reach', 'carousel_album_shares',
    'carousel_album_saves', 'carousel_album_video_views',
    'carousel_album_watch_time', 'carousel_album_average_watch_time',
  ],
};

/**
 * Carousel album insights are reported with carousel_album_* names; map them
 * back to the generic field names.
 */
const INSTAGRAM_CAROUSEL_METRIC_ALIASES: Record<string, string> = {
  carousel_album_impressions: 'impressions',
  carousel_album_reach: 'reach',
  carousel_album_shares: 'shares',
  carousel_album_saves: 'saves',
  carousel_album_video_views: 'video_views',
  carousel_album_watch_time: 'watch_time',
  carousel_album_average_watch_time: 'average_watch_time',
};

/**
 * @summary Fetch metrics for a single Instagram media object.
 *
 * CW-185 métricas enriquecidas: además de likes/comments/impressions/reach
 * devuelve shares y saves para todos los media, y para video (VIDEO/REELS y
 * carrusel con video) watch_time y avg_watch_time según media_type.
 * @param mediaId - Instagram media id.
 * @param accessToken - Access token.
 * @returns Likes, comments, impressions, reach, shares, saves, watch time, or error.
 * @example
 *   const metrics = await getInstagramMediaMetrics(mediaId, token);
 */
export async function getInstagramMediaMetrics(
  mediaId: string,
  accessToken: string
): Promise<{
  success: boolean;
  likes?: number;
  comments?: number;
  impressions?: number;
  reach?: number;
  shares?: number;
  saves?: number;
  videoViews?: number;
  watchTime?: number;
  avgWatchTime?: number;
  mediaType?: string;
  error?: string;
}> {
  try {
    // Step 1: fetch media_type plus public counts. media_type drives the
    // insights metric list because unsupported metrics fail the whole call.
    const mediaRes = await fetch(`${GRAPH_BASE}/${mediaId}?fields=media_type,like_count,comments_count&access_token=${encodeURIComponent(accessToken)}`);
    const mediaData = await mediaRes.json();
    if (!mediaRes.ok || mediaData.error) {
      logger.warn(`[Instagram] metrics HTTP ${mediaRes.status}:`, mediaData.error?.message || mediaRes.statusText);
      return { success: false, error: mediaData.error?.message || `HTTP ${mediaRes.status}` };
    }
    const mediaType: string = mediaData.media_type || 'IMAGE';
    const base = { success: true as const, likes: mediaData.like_count, comments: mediaData.comments_count, mediaType };

    // Step 2: fetch insights with the metric list valid for this media type.
    const metrics = INSTAGRAM_INSIGHT_METRICS_BY_MEDIA_TYPE[mediaType]
      || INSTAGRAM_INSIGHT_METRICS_BY_MEDIA_TYPE.IMAGE;
    const insightsRes = await fetch(`${GRAPH_BASE}/${mediaId}/insights?metric=${metrics.join(',')}&access_token=${encodeURIComponent(accessToken)}`);
    const insightsData = await insightsRes.json();
    if (!insightsRes.ok || insightsData.error) {
      // Los insights pueden no existir (media muy reciente o permisos): se
      // devuelven las métricas públicas igual y se loguea el detalle.
      logger.warn(`[Instagram] insights HTTP ${insightsRes.status}:`, insightsData.error?.message || insightsRes.statusText);
      return base;
    }
    const values: Record<string, number> = {};
    for (const m of insightsData.data || []) {
      const name = INSTAGRAM_CAROUSEL_METRIC_ALIASES[m.name] || m.name;
      values[name] = m.values?.[0]?.value ?? m.total_value?.value;
    }
    return {
      ...base,
      impressions: values.impressions,
      reach: values.reach,
      shares: values.shares,
      saves: values.saves,
      videoViews: values.video_views,
      watchTime: values.watch_time,
      avgWatchTime: values.average_watch_time,
    };
  } catch (err: any) {
    logger.warn('[Instagram] metrics error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Persisted audience insights for an Instagram Business account. Stored in
 * the instagram_accounts.metadata JSON (key audienceInsights) to feed the
 * real best-time module and the boost targeting (CW-185).
 */
export interface InstagramAudienceInsights {
  fetchedAt: string;
  /** Followers online per hour of the week (168 slots, starting Monday 00:00). */
  onlineFollowers?: number[];
  /** follower_demographics total_value breakdowns (country/age/gender). */
  demographics?: {
    country?: Record<string, number>;
    ageGender?: Record<string, number>;
  };
}

/**
 * @summary Fetch audience insights from the Instagram Graph API (CW-185).
 *
 * Queries online_followers (followers online per hour of the week) and
 * follower_demographics (total_value breakdowns by country and age/gender)
 * to feed the real best-time module and the boost targeting.
 * @param instagramId - Instagram Business account id.
 * @param accessToken - Access token.
 * @returns Audience insights or error. Partial results are returned when one
 *   of the two metrics is unavailable (e.g. account under Meta's threshold).
 * @example
 *   const insights = await fetchInstagramAudienceInsights(instagramId, token);
 */
export async function fetchInstagramAudienceInsights(
  instagramId: string,
  accessToken: string
): Promise<{ success: boolean; insights?: InstagramAudienceInsights; error?: string }> {
  try {
    const result: InstagramAudienceInsights = { fetchedAt: new Date().toISOString() };
    let lastError: string | undefined;

    // online_followers: seguidores en línea por hora de la semana (168 slots).
    try {
      const res = await fetch(`${GRAPH_BASE}/${instagramId}/insights?${new URLSearchParams({
        metric: 'online_followers',
        period: 'lifetime',
        access_token: accessToken,
      })}`);
      const data = await res.json();
      if (res.ok && !data.error) {
        const value = data.data?.find((m: any) => m.name === 'online_followers')?.values?.[0]?.value;
        if (Array.isArray(value)) result.onlineFollowers = value;
      } else {
        lastError = data.error?.message || `HTTP ${res.status}`;
        logger.warn('[Instagram] online_followers error:', lastError);
      }
    } catch (err: any) {
      lastError = err.message;
      logger.warn('[Instagram] online_followers error:', err.message);
    }

    // follower_demographics: desglose total_value por país y edad/género.
    try {
      const res = await fetch(`${GRAPH_BASE}/${instagramId}/insights?${new URLSearchParams({
        metric: 'follower_demographics',
        period: 'lifetime',
        metric_type: 'total_value',
        breakdown: 'country,age,gender',
        access_token: accessToken,
      })}`);
      const data = await res.json();
      if (res.ok && !data.error) {
        const breakdowns: any[] = data.data?.find((m: any) => m.name === 'follower_demographics')?.total_value?.breakdowns || [];
        const demographics: InstagramAudienceInsights['demographics'] = {};
        for (const b of breakdowns) {
          const entries: Array<{ dimension_values: string[]; value: number }> = b.results || [];
          if (b.dimension === 'country') {
            demographics.country = {};
            for (const e of entries) demographics.country[e.dimension_values[0]] = e.value;
          }
          if (b.dimension === 'age,gender') {
            demographics.ageGender = {};
            for (const e of entries) demographics.ageGender[e.dimension_values.join(',')] = e.value;
          }
        }
        if (Object.keys(demographics).length > 0) result.demographics = demographics;
      } else {
        lastError = data.error?.message || `HTTP ${res.status}`;
        logger.warn('[Instagram] follower_demographics error:', lastError);
      }
    } catch (err: any) {
      lastError = err.message;
      logger.warn('[Instagram] follower_demographics error:', err.message);
    }

    if (!result.onlineFollowers && !result.demographics) {
      return { success: false, error: lastError || 'Instagram no devolvió insights de audiencia' };
    }
    return { success: true, insights: result };
  } catch (err: any) {
    logger.warn('[Instagram] audience insights error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Refresh and persist audience insights for an Instagram account (CW-185).
 *
 * Calls fetchInstagramAudienceInsights with the stored account token and saves
 * the result under metadata.audienceInsights of the instagram_accounts row, so
 * the best-time module and the boost targeting can read local data instead of
 * hitting the Graph API on every request.
 * @param accountId - Local instagram_accounts row id.
 * @returns The persisted insights or error.
 * @example
 *   const { insights } = await refreshInstagramAudienceInsights(accountId);
 */
export async function refreshInstagramAudienceInsights(
  accountId: number
): Promise<{ success: boolean; insights?: InstagramAudienceInsights; error?: string }> {
  const account = getInstagramAccountById(accountId);
  if (!account) return { success: false, error: 'Cuenta de Instagram no encontrada' };
  if (!account.instagram_id || !account.access_token) {
    return { success: false, error: 'Cuenta de Instagram no configurada' };
  }
  const fetched = await fetchInstagramAudienceInsights(account.instagram_id, account.access_token);
  if (!fetched.success || !fetched.insights) {
    return { success: false, error: fetched.error };
  }
  let metadata: Record<string, any> = {};
  try {
    metadata = JSON.parse(account.metadata || '{}');
  } catch {
    metadata = {};
  }
  metadata.audienceInsights = fetched.insights;
  // El helper serializa metadata con JSON.stringify; el tipo declara string
  // (columna cruda) pero acepta el objeto parcial.
  updateInstagramAccount(accountId, { metadata } as any);
  return { success: true, insights: fetched.insights };
}

/**
 * @summary Read the persisted audience insights for an Instagram account.
 * @param account - Instagram account row (metadata JSON string).
 * @returns The persisted insights, or undefined when never fetched.
 */
export function getStoredInstagramAudienceInsights(
  account: { metadata?: string | null }
): InstagramAudienceInsights | undefined {
  try {
    const metadata = JSON.parse(account.metadata || '{}');
    return metadata.audienceInsights as InstagramAudienceInsights | undefined;
  } catch {
    return undefined;
  }
}

/**
 * @summary Deprecated alias for getInstagramMediaMetrics.
 * @deprecated Usar getInstagramMediaMetrics(mediaId, accessToken).
 * @param account - Instagram account.
 * @param mediaId - Instagram media id.
 * @returns Media metrics or error.
 */
export async function getInstagramMetrics(
  account: { instagram_id: string | null; access_token: string | null },
  mediaId?: string
): Promise<{ success: boolean; likes?: number; comments?: number; impressions?: number; reach?: number; error?: string }> {
  if (!account.access_token) return { success: false, error: 'Cuenta de Instagram no configurada' };
  if (!mediaId) return { success: false, error: 'Se requiere mediaId para métricas de Instagram' };
  return getInstagramMediaMetrics(mediaId, account.access_token);
}
