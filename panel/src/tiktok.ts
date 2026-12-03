import { assertAgentEnabled } from './agent-killswitch';
/*
 * panel/src/tiktok.ts
 *
 * TikTok social connector.
 *
 * Purpose:
 *   Link TikTok accounts via OAuth 2.0, refresh access tokens, fetch profile
 *   and video lists, publish videos (by URL pull or direct file upload), and
 *   retrieve video metrics.
 *
 * Responsibilities:
 *   - Build TikTok OAuth authorization URLs.
 *   - Exchange authorization codes and refresh tokens.
 *   - Fetch user info and published videos.
 *   - Publish videos via Content Posting API v2 (PULL_FROM_URL, FILE_UPLOAD,
 *     PHOTO_MODE para fotos) con DIRECT_POST.
 *   - Queue failed drafts into the social inbox (toggle tiktok_draft_inbox).
 *   - Handle TikTok app-approval errors (video.publish scope).
 *   - Fetch video-level metrics (views, likes, comments, shares).
 *
 * Related files:
 *   - panel/src/social-utils.ts   Shared error formatting and result types.
 *   - panel/src/config.ts         TikTok client key, secret, scopes and redirect URI.
 *   - panel/src/logger.ts         Structured logging.
 *   - panel/src/social-routes.ts  HTTP routes that call these functions.
 */

import { config } from './config';
import { logger } from './logger';
import { readFileSync } from 'fs';
import { createSocialInboxItem, getFeatureOverride } from './db';
import { formatSocialApiError, type SocialPostResult } from './social-utils';

const TIKTOK_AUTH_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TIKTOK_TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const TIKTOK_API_BASE = 'https://open.tiktokapis.com/v2';

/**
 * @summary Build the TikTok OAuth authorization URL.
 * @param state - CSRF/state value to round-trip.
 * @returns Full authorization URL.
 * @example
 *   const url = getTiktokAuthUrl(state);
 */
export function getTiktokAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_key: config.tiktok.clientKey,
    scope: config.tiktok.scope,
    redirect_uri: config.tiktok.redirectUri,
    state,
    response_type: 'code',
  });
  return `${TIKTOK_AUTH_URL}?${params.toString()}`;
}

/**
 * @summary Exchange an OAuth authorization code for TikTok tokens.
 * @param code - Authorization code returned by TikTok.
 * @returns Access token, refresh token, expiry, open_id, scope, or error.
 * @throws Never throws; errors are returned in the result object.
 * @example
 *   const tokens = await exchangeTiktokCode(code);
 */
export async function exchangeTiktokCode(code: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  openId?: string;
  scope?: string;
  error?: string;
}> {
  try {
    if (!config.tiktok.clientKey || !config.tiktok.clientSecret) {
      return { success: false, error: 'TikTok credentials no configuradas' };
    }
    const res = await fetch(TIKTOK_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: config.tiktok.clientKey,
        client_secret: config.tiktok.clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: config.tiktok.redirectUri,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error_description || data.error || `HTTP ${res.status}` };
    }
    return {
      success: true,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      openId: data.open_id,
      scope: data.scope,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Refresh a TikTok access token.
 * @param refreshToken - Refresh token obtained during initial exchange.
 * @returns New access token, refresh token and expiry, or error.
 * @example
 *   const tokens = await refreshTiktokToken(refreshToken);
 */
export async function refreshTiktokToken(refreshToken: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  try {
    if (!config.tiktok.clientKey || !config.tiktok.clientSecret) {
      return { success: false, error: 'TikTok credentials no configuradas' };
    }
    const res = await fetch(TIKTOK_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: config.tiktok.clientKey,
        client_secret: config.tiktok.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error_description || data.error || `HTTP ${res.status}` };
    }
    return {
      success: true,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Fetch the authenticated TikTok user's profile.
 * @param accessToken - Valid access token.
 * @returns open_id, username, display name, or error.
 * @example
 *   const profile = await getTiktokProfile(token);
 */
export async function getTiktokProfile(accessToken: string): Promise<{
  success: boolean;
  openId?: string;
  username?: string;
  displayName?: string;
  error?: string;
}> {
  try {
    const res = await fetch(`${TIKTOK_API_BASE}/user/info/?fields=open_id,username,display_name`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error_description || data.error || `HTTP ${res.status}` };
    }
    const user = data.data?.user || {};
    return {
      success: true,
      openId: user.open_id,
      username: user.username,
      displayName: user.display_name,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary List recent videos published by the authenticated user.
 * @param accessToken - Valid access token.
 * @returns Array of video objects or error.
 * @example
 *   const { videos } = await listTiktokVideos(token);
 */
export async function listTiktokVideos(accessToken: string): Promise<{
  success: boolean;
  videos?: any[];
  error?: string;
}> {
  try {
    const res = await fetch(`${TIKTOK_API_BASE}/video/list/?fields=videos(video_id,title,duration,create_time)`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ max_count: 10 }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error_description || data.error || `HTTP ${res.status}` };
    }
    return { success: true, videos: data.data?.videos || [] };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Detect whether an error response indicates missing TikTok app approval.
 * @param status - HTTP status code.
 * @param body - Response body text.
 * @returns True if the error is approval/scope related.
 */
function isTiktokApprovalError(status: number, body: string): boolean {
  if (status === 403) return true;
  const lower = body.toLowerCase();
  return lower.includes('not authorized') || lower.includes('unauthorized') || lower.includes('scope') || lower.includes('permission') || lower.includes('access denied');
}

/**
 * @summary Initialize a TikTok video publish via Content Posting API v2.
 * @param accessToken - Valid access token.
 * @param opts - Title plus either a file size (FILE_UPLOAD) or a public URL (PULL_FROM_URL).
 * @returns uploadUrl (FILE_UPLOAD only), publishId, or error.
 *
 * CW-111: los endpoints legacy /video/init/ + /video/publish/ quedaron
 * reemplazados por /post/publish/video/init/ con DIRECT_POST (default): el
 * post_info (título, privacidad) viaja en el init y el video queda publicado
 * al terminar la subida, sin llamada extra.
 */
async function initTiktokVideoPost(
  accessToken: string,
  opts: { title: string; size?: number; videoUrl?: string }
): Promise<{ success: boolean; uploadUrl?: string; publishId?: string; error?: string }> {
  const sourceInfo = opts.videoUrl
    ? { source: 'PULL_FROM_URL', url: opts.videoUrl }
    : { source: 'FILE_UPLOAD', video_size: opts.size, chunk_size: opts.size, total_chunk_count: 1 };
  const res = await fetch(`${TIKTOK_API_BASE}/post/publish/video/init/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      post_info: {
        title: opts.title.slice(0, 2200),
        privacy_level: 'PUBLIC_TO_EVERYONE',
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
      },
      source_info: sourceInfo,
    }),
  });
  if (!res.ok) {
    return { success: false, error: await formatSocialApiError('TikTok', res) };
  }
  const data = await res.json();
  if (data.error) {
    const body = JSON.stringify(data);
    if (isTiktokApprovalError(data.error?.code || 400, body)) {
      return { success: false, error: 'Publicación de video a TikTok requiere aprobación de la app (scope video.publish). Solicitala en TikTok for Developers.' };
    }
    return { success: false, error: data.error_description || data.error.message || 'Error iniciando publicación en TikTok' };
  }
  const uploadUrl = data.data?.upload_url;
  const publishId = data.data?.publish_id;
  if (!publishId) {
    return { success: false, error: 'TikTok no devolvió publish_id' };
  }
  return { success: true, uploadUrl, publishId };
}

/**
 * @summary Initialize a TikTok photo post (PHOTO_MODE) via Content Posting API v2.
 * @param accessToken - Valid access token.
 * @param title - Post caption (max 2200 chars).
 * @param photoUrls - Public URLs of the photos (1 or more).
 * @returns Publish id or error.
 */
async function initTiktokPhotoPost(accessToken: string, title: string, photoUrls: string[]): Promise<{ success: boolean; publishId?: string; error?: string }> {
  const res = await fetch(`${TIKTOK_API_BASE}/post/publish/content/init/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      post_info: {
        title: title.slice(0, 2200),
        privacy_level: 'PUBLIC_TO_EVERYONE',
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
      },
      post_mode: 'PHOTO_MODE',
      source_info: {
        source: 'PULL_FROM_URL',
        photo_cover_index: 0,
        photo_images: photoUrls,
      },
    }),
  });
  if (!res.ok) {
    return { success: false, error: await formatSocialApiError('TikTok', res) };
  }
  const data = await res.json();
  if (data.error) {
    const body = JSON.stringify(data);
    if (isTiktokApprovalError(data.error?.code || 400, body)) {
      return { success: false, error: 'Publicación de fotos a TikTok requiere aprobación de la app (scope video.publish). Solicitala en TikTok for Developers.' };
    }
    return { success: false, error: data.error_description || data.error.message || 'Error iniciando publicación de fotos en TikTok' };
  }
  const publishId = data.data?.publish_id;
  if (!publishId) {
    return { success: false, error: 'TikTok no devolvió publish_id' };
  }
  return { success: true, publishId };
}

/**
 * @summary Upload video bytes to a TikTok upload URL.
 * @param uploadUrl - Pre-signed upload URL from initTiktokVideoPost.
 * @param buffer - Raw video bytes.
 * @returns Success flag or error.
 */
async function uploadTiktokVideo(uploadUrl: string, buffer: Buffer): Promise<{ success: boolean; error?: string }> {
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes 0-${buffer.length - 1}/${buffer.length}` },
    body: new Uint8Array(buffer),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return { success: false, error: `Error subiendo video a TikTok: HTTP ${res.status} ${text}` };
  }
  return { success: true };
}

/**
 * @summary Fetch the publish status of TikTok posts (Content Posting API v2).
 * @param accessToken - Valid access token.
 * @param publishIds - Publish ids returned by init (1 a 20).
 * @returns Map publish_id -> status, or error.
 * @example
 *   const status = await fetchTiktokPublishStatus(token, ['pub_1']);
 */
export async function fetchTiktokPublishStatus(
  accessToken: string,
  publishIds: string[]
): Promise<{ success: boolean; statuses?: Record<string, string>; error?: string }> {
  try {
    if (!publishIds.length) return { success: false, error: 'Se requiere al menos un publish_id' };
    const res = await fetch(`${TIKTOK_API_BASE}/post/publish/status/fetch/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ publish_ids: publishIds.slice(0, 20) }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error_description || data.error?.message || `HTTP ${res.status}` };
    }
    const statuses: Record<string, string> = {};
    for (const entry of data.data || []) {
      if (entry?.publish_id) statuses[entry.publish_id] = entry.status || 'UNKNOWN';
    }
    return { success: true, statuses };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Publish a video to TikTok via Content Posting API v2.
 * @param account - Linked account with access_token and open_id.
 * @param text - Video title/caption.
 * @param videoPath - Optional local video path for FILE_UPLOAD.
 * @param videoUrl - Optional public video URL for PULL_FROM_URL.
 * @param photoUrls - Optional public photo URLs for PHOTO_MODE (CW-111).
 * @returns Standard social post result.
 * @example
 *   await postToTiktok(account, '¡Mirá esto!', null, 'https://cdn.example.com/video.mp4');
 */
export async function postToTiktok(
  account: { access_token: string | null; open_id: string | null; name?: string | null },
  text: string,
  videoPath?: string,
  videoUrl?: string,
  photoUrls?: string[]
): Promise<SocialPostResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  try {
    if (!account.access_token) return { success: false, error: 'Cuenta de TikTok no configurada' };

    // PHOTO_MODE: carrusel de fotos con URL pública (Content Posting API v2).
    if (photoUrls && photoUrls.length) {
      const init = await initTiktokPhotoPost(account.access_token, text, photoUrls);
      if (!init.success) return { success: false, error: init.error };
      return { success: true, id: init.publishId, url: buildTiktokUrl(init.publishId, account.name) };
    }

    if (!videoPath && !videoUrl) {
      return { success: false, error: 'TikTok no permite publicar texto sin video. Adjuntá un video, una URL pública de video o fotos.' };
    }

    // PULL_FROM_URL direct publish via Content Posting API v2.
    if (videoUrl) {
      const init = await initTiktokVideoPost(account.access_token, { title: text, videoUrl });
      if (!init.success) return { success: false, error: init.error };
      return { success: true, id: init.publishId, url: buildTiktokUrl(init.publishId, account.name) };
    }

    // FILE_UPLOAD flow: initialize, upload binary; DIRECT_POST publica al terminar.
    if (videoPath) {
      const buffer = readFileSync(videoPath);
      const init = await initTiktokVideoPost(account.access_token, { title: text, size: buffer.length });
      if (!init.success) return { success: false, error: init.error };
      const upload = await uploadTiktokVideo(init.uploadUrl!, buffer);
      if (!upload.success) return { success: false, error: upload.error };
      return { success: true, id: init.publishId, url: buildTiktokUrl(init.publishId, account.name) };
    }

    return { success: false, error: 'TikTok no permite publicar texto sin video.' };
  } catch (err: any) {
    logger.warn('[TikTok] post error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Build a canonical TikTok video URL from id and username.
 * @param id - Video id.
 * @param username - Optional username/handle.
 * @returns Canonical URL or undefined.
 */
function buildTiktokUrl(id?: string, username?: string | null): string | undefined {
  if (!id) return undefined;
  const handle = username?.startsWith('@') ? username.slice(1) : username;
  if (handle && /^[a-zA-Z0-9_.]+$/.test(handle)) {
    return `https://www.tiktok.com/@${handle}/video/${id}`;
  }
  return undefined;
}

/**
 * @summary Fetch metrics for a TikTok video.
 * @param videoId - TikTok video id.
 * @param accessToken - Valid access token.
 * @returns Views, likes, comments, shares, or error.
 * @example
 *   const metrics = await getTiktokVideoMetrics(videoId, token);
 */
export async function getTiktokVideoMetrics(
  videoId: string,
  accessToken: string
): Promise<{ success: boolean; views?: number; likes?: number; comments?: number; shares?: number; error?: string }> {
  try {
    const res = await fetch(`${TIKTOK_API_BASE}/video/query/?fields=view_count,like_count,comment_count,share_count`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ filters: { video_ids: [videoId] } }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      logger.warn(`[TikTok] metrics HTTP ${res.status}:`, data.error_description || data.error || res.statusText);
      return { success: false, error: data.error_description || data.error || `HTTP ${res.status}` };
    }
    const video = data.data?.videos?.[0] || {};
    return {
      success: true,
      views: video.view_count,
      likes: video.like_count,
      comments: video.comment_count,
      shares: video.share_count,
    };
  } catch (err: any) {
    logger.warn('[TikTok] metrics error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Deprecated alias for getTiktokVideoMetrics.
 * @deprecated Usar getTiktokVideoMetrics(videoId, accessToken).
 * @param account - TikTok account.
 * @param videoId - TikTok video id.
 * @returns Video metrics or error.
 */
export async function getTiktokMetrics(
  account: { access_token: string | null },
  videoId?: string
): Promise<{ success: boolean; views?: number; likes?: number; comments?: number; shares?: number; error?: string }> {
  if (!account.access_token) return { success: false, error: 'Cuenta de TikTok no configurada' };
  if (!videoId) return { success: false, error: 'Se requiere videoId para métricas de TikTok' };
  return getTiktokVideoMetrics(videoId, account.access_token);
}

/**
 * @summary Check whether the TikTok draft-to-inbox queue is enabled.
 * @returns True only when the tiktok_draft_inbox feature override is on.
 */
export function isTiktokDraftInboxEnabled(): boolean {
  return getFeatureOverride('tiktok_draft_inbox') === true;
}

/**
 * @summary Queue a failed TikTok draft into the social inbox for manual review.
 * @param account - TikTok account (needs id).
 * @param draft - Draft with id and content.
 * @param reason - Why the draft could not be published (error message).
 * @returns Inbox item id, or null when the toggle is off or creation failed.
 *
 * CW-111: con el toggle tiktok_draft_inbox activo, un borrador que no se pudo
 * publicar (falta de video, app sin aprobar u otro error) queda en la bandeja
 * de revisión para publicarlo a mano. Viene apagado por defecto.
 */
export function queueTiktokDraftToInbox(
  account: { id: number | string },
  draft: { id?: number | string; content?: string | null },
  reason: string
): number | null {
  if (!isTiktokDraftInboxEnabled()) return null;
  try {
    const item = createSocialInboxItem({
      channel: 'tiktok',
      account_id: Number(account.id),
      external_item_id: `draft:${draft.id ?? Date.now()}`,
      item_type: 'review',
      status: 'pending',
      content: draft.content ?? null,
      url: null,
      author_name: null,
      author_handle: null,
      replied_with_publication_id: null,
      raw_json: JSON.stringify({ draft_id: draft.id ?? null, reason }),
      sentiment: null,
      sentiment_score: null,
      priority: null,
      suggested_reply: null,
    });
    logger.info(`[TikTok] Borrador ${draft.id ?? 'nuevo'} encolado en bandeja de revisión (item #${item.id})`);
    return item.id;
  } catch (err: any) {
    logger.warn('[TikTok] No se pudo encolar el borrador en la bandeja:', err.message);
    return null;
  }
}
