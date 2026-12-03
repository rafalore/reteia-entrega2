import { assertAgentEnabled } from './agent-killswitch';
/*
 * panel/src/facebook.ts
 *
 * Facebook Pages social connector.
 *
 * Purpose:
 *   Link Facebook accounts via OAuth 2.0, list managed pages, obtain page
 *   access tokens, publish posts/photos to a page feed, and read page/post
 *   metrics.
 *
 * Responsibilities:
 *   - Build Facebook OAuth dialog URLs.
 *   - Exchange short-lived codes for access tokens and extend them to long-lived tokens.
 *   - List pages the user administers and resolve page access tokens.
 *   - Publish text/link posts and photo posts to a page.
 *   - Fetch post reactions, comments, shares, impressions and page fan/follower counts.
 *   - Refresh stored Facebook tokens by exchanging for long-lived tokens.
 *
 * Related files:
 *   - panel/src/social-utils.ts   Shared error formatting/interpretation and result types.
 *   - panel/src/config.ts         Facebook app id, secret, scopes and redirect URI.
 *   - panel/src/logger.ts         Structured logging.
 *   - panel/src/social-routes.ts  HTTP routes that call these functions.
 */

import { config } from './config';
import { logger } from './logger';
import { readFileSync } from 'fs';
import { formatSocialApiError, interpretSocialApiError, type SocialPostResult } from './social-utils';

const GRAPH_BASE = 'https://graph.facebook.com/v18.0';

/**
 * @summary Build the Facebook OAuth dialog URL.
 * @param state - CSRF/state value to round-trip.
 * @returns Full OAuth dialog URL.
 * @example
 *   const url = getFacebookAuthUrl(state);
 */
export function getFacebookAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.facebook.appId,
    redirect_uri: config.facebook.redirectUri,
    scope: config.facebook.scope,
    response_type: 'code',
    state,
  });
  return `https://www.facebook.com/v18.0/dialog/oauth?${params.toString()}`;
}

/**
 * @summary Exchange an OAuth authorization code for a short-lived access token.
 * @param code - Authorization code returned by Facebook.
 * @returns Access token, expiry, or error.
 * @throws Never throws; errors are returned in the result object.
 * @example
 *   const tokens = await exchangeFacebookCode(code);
 */
export async function exchangeFacebookCode(code: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  try {
    if (!config.facebook.appId || !config.facebook.appSecret) {
      return { success: false, error: 'Facebook app credentials no configuradas' };
    }
    const res = await fetch(`${GRAPH_BASE}/oauth/access_token?${new URLSearchParams({
      client_id: config.facebook.appId,
      client_secret: config.facebook.appSecret,
      redirect_uri: config.facebook.redirectUri,
      code,
    })}`);
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error?.message || `HTTP ${res.status}` };
    }
    return {
      success: true,
      accessToken: data.access_token,
      expiresIn: data.expires_in,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Convert a short-lived user token into a long-lived token.
 * @param shortLivedToken - Token obtained from code exchange.
 * @returns Long-lived token and expiry, or error.
 * @example
 *   const longLived = await getLongLivedFacebookToken(shortToken);
 */
export async function getLongLivedFacebookToken(shortLivedToken: string): Promise<{
  success: boolean;
  accessToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  try {
    if (!config.facebook.appId || !config.facebook.appSecret) {
      return { success: false, error: 'Facebook app credentials no configuradas' };
    }
    const res = await fetch(`${GRAPH_BASE}/oauth/access_token?${new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: config.facebook.appId,
      client_secret: config.facebook.appSecret,
      fb_exchange_token: shortLivedToken,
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
 * @summary List Facebook pages administered by the user.
 * @param accessToken - User access token.
 * @returns Array of pages with id, name and optional page access token, or error.
 * @example
 *   const { pages } = await listFacebookPages(token);
 */
export async function listFacebookPages(accessToken: string): Promise<{
  success: boolean;
  pages?: { id: string; name: string; access_token?: string }[];
  error?: string;
}> {
  try {
    const res = await fetch(`${GRAPH_BASE}/me/accounts?access_token=${encodeURIComponent(accessToken)}`);
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error?.message || `HTTP ${res.status}` };
    }
    return { success: true, pages: (data.data || []).map((p: any) => ({ id: p.id, name: p.name, access_token: p.access_token })) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Resolve the page access token for a specific page.
 * @param pageId - Facebook page id.
 * @param userAccessToken - User access token with pages_read_engagement permission.
 * @returns Page access token or error.
 * @example
 *   const { token } = await getPageAccessToken(pageId, userToken);
 */
export async function getPageAccessToken(pageId: string, userAccessToken: string): Promise<{
  success: boolean;
  token?: string;
  error?: string;
}> {
  const pages = await listFacebookPages(userAccessToken);
  if (!pages.success) return { success: false, error: pages.error };
  const page = pages.pages?.find(p => p.id === pageId);
  if (!page?.access_token) return { success: false, error: 'No se encontró token de página' };
  return { success: true, token: page.access_token };
}

/**
 * @summary Fetch the public profile of a Facebook page.
 * @param pageAccessToken - Page access token.
 * @returns Page id and name, or error.
 * @example
 *   const profile = await getFacebookPageProfile(pageToken);
 */
export async function getFacebookPageProfile(pageAccessToken: string): Promise<{
  success: boolean;
  id?: string;
  name?: string;
  error?: string;
}> {
  try {
    const res = await fetch(`${GRAPH_BASE}/me?fields=id,name&access_token=${encodeURIComponent(pageAccessToken)}`);
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error?.message || `HTTP ${res.status}` };
    }
    return { success: true, id: data.id, name: data.name };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Publish a text, link or photo post to a Facebook page.
 * @param account - Page credentials (page token, page id, fallback user token).
 * @param text - Post message.
 * @param link - Optional link to share.
 * @param imagePath - Optional local image path to upload as a photo.
 * @param videoPath - Optional local video path to upload as a native video.
 *   Takes precedence over imagePath when both are provided.
 * @returns Standard social post result.
 * @example
 *   await postToFacebookPage(account, '¡Hola!', null, '/tmp/image.webp');
 */
export async function postToFacebookPage(
  account: { page_access_token: string | null; page_id: string | null; user_access_token: string | null },
  text: string,
  link?: string,
  imagePath?: string,
  videoPath?: string
): Promise<SocialPostResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  try {
    // Resolve page access token if only user token + page id are available.
    let token = account.page_access_token;
    if (!token && account.page_id && account.user_access_token) {
      const t = await getPageAccessToken(account.page_id, account.user_access_token);
      if (!t.success) return { success: false, error: t.error };
      token = t.token ?? null;
    }
    if (!token) return { success: false, error: 'No hay token de página de Facebook' };
    if (!account.page_id) return { success: false, error: 'No hay page_id configurado' };

    // Native video posts go to /{page_id}/videos with multipart form data.
    // Tiene prioridad sobre la foto: un draft con video no debe caer al
    // branch de photos (CW-177 / crosspost con video).
    if (videoPath) {
      const buffer = readFileSync(videoPath);
      const form = new FormData();
      form.append('description', text);
      form.append('source', new Blob([buffer], { type: 'video/mp4' }), 'video.mp4');
      const res = await fetch(`${GRAPH_BASE}/${account.page_id}/videos?access_token=${encodeURIComponent(token)}`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        return { success: false, error: await formatSocialApiError('Facebook', res) };
      }
      const data = await res.json();
      if (data.error) {
        logger.warn(`[Facebook] video upload error:`, data.error?.message || JSON.stringify(data.error));
        return { success: false, error: interpretSocialApiError('Facebook', data.error?.code || 400, data.error?.message || 'Error publicando video') };
      }
      return { success: true, id: data.post_id || data.id, url: `https://www.facebook.com/${data.post_id || data.id}` };
    }

    // Photo posts are published to /{page_id}/photos with multipart form data.
    if (imagePath) {
      const buffer = readFileSync(imagePath);
      const form = new FormData();
      form.append('caption', text);
      form.append('source', new Blob([buffer], { type: 'image/webp' }), 'image.webp');
      form.append('published', 'true');
      if (link) form.append('link', link);
      const res = await fetch(`${GRAPH_BASE}/${account.page_id}/photos?access_token=${encodeURIComponent(token)}`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        return { success: false, error: await formatSocialApiError('Facebook', res) };
      }
      const data = await res.json();
      if (data.error) {
        logger.warn(`[Facebook] photo upload error:`, data.error?.message || JSON.stringify(data.error));
        return { success: false, error: interpretSocialApiError('Facebook', data.error?.code || 400, data.error?.message || 'Error publicando foto') };
      }
      return { success: true, id: data.post_id || data.id, url: `https://www.facebook.com/${data.post_id || data.id}` };
    }

    // Text/link posts go to /{page_id}/feed.
    const body: Record<string, any> = { message: text };
    if (link) body.link = link;
    const res = await fetch(`${GRAPH_BASE}/${account.page_id}/feed?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      return { success: false, error: await formatSocialApiError('Facebook', res) };
    }
    const data = await res.json();
    if (data.error) {
      logger.warn(`[Facebook] feed post error:`, data.error?.message || JSON.stringify(data.error));
      return { success: false, error: interpretSocialApiError('Facebook', data.error?.code || 400, data.error?.message || 'Error publicando post') };
    }
    return { success: true, id: data.id, url: `https://www.facebook.com/${data.id}` };
  } catch (err: any) {
    logger.warn('[Facebook] post error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Fetch engagement metrics for a Facebook post.
 * @param postId - Facebook post id.
 * @param accessToken - Page or user access token.
 * @returns Reactions, comments, shares, impressions, or error.
 * @example
 *   const metrics = await getFacebookPostMetrics(postId, token);
 */
export async function getFacebookPostMetrics(
  postId: string,
  accessToken: string
): Promise<{ success: boolean; reactions?: number; comments?: number; shares?: number; impressions?: number; error?: string }> {
  try {
    const res = await fetch(`${GRAPH_BASE}/${postId}?fields=likes.summary(true),comments.summary(true),shares,insights.metric(post_impressions)&access_token=${encodeURIComponent(accessToken)}`);
    const data = await res.json();
    if (!res.ok || data.error) {
      logger.warn(`[Facebook] metrics HTTP ${res.status}:`, data.error?.message || res.statusText);
      return { success: false, error: data.error?.message || `HTTP ${res.status}` };
    }
    const reactions = data.likes?.summary?.total_count ?? 0;
    const comments = data.comments?.summary?.total_count ?? 0;
    const shares = data.shares?.count ?? 0;
    const impressions = data.insights?.data?.find((m: any) => m.name === 'post_impressions')?.values?.[0]?.value;
    return { success: true, reactions, comments, shares, impressions };
  } catch (err: any) {
    logger.warn('[Facebook] metrics error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Fetch follower/fan counts for a Facebook page.
 * @param account - Page credentials.
 * @returns Followers and likes, or error.
 * @example
 *   const counts = await getFacebookPageMetrics(account);
 */
export async function getFacebookPageMetrics(
  account: { page_access_token: string | null; page_id: string | null; user_access_token: string | null }
): Promise<{ success: boolean; followers?: number; likes?: number; error?: string }> {
  try {
    let token = account.page_access_token;
    if (!token && account.page_id && account.user_access_token) {
      const t = await getPageAccessToken(account.page_id, account.user_access_token);
      if (!t.success) return { success: false, error: t.error };
      token = t.token ?? null;
    }
    if (!token || !account.page_id) return { success: false, error: 'Faltan credenciales de página' };
    const res = await fetch(`${GRAPH_BASE}/${account.page_id}?fields=fan_count,followers_count&access_token=${encodeURIComponent(token)}`);
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error?.message || `HTTP ${res.status}` };
    }
    return { success: true, likes: data.fan_count, followers: data.followers_count };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Refresh a stored Facebook account by exchanging its token for a long-lived token.
 * @param account - Stored account with user token and optional page id.
 * @returns New user/page tokens and expiry, or error.
 * @example
 *   const refreshed = await refreshFacebookAccount(account);
 */
export async function refreshFacebookAccount(account: { user_access_token?: string | null; page_id?: string | null }): Promise<{
  success: boolean;
  userAccessToken?: string;
  pageAccessToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  if (!account.user_access_token) return { success: false, error: 'No hay user token para refrescar' };
  const longLived = await getLongLivedFacebookToken(account.user_access_token);
  if (!longLived.success) return { success: false, error: longLived.error };
  let pageToken: string | undefined;
  if (account.page_id) {
    const pt = await getPageAccessToken(account.page_id, longLived.accessToken!);
    if (!pt.success) return { success: false, error: pt.error };
    pageToken = pt.token;
  }
  return { success: true, userAccessToken: longLived.accessToken, pageAccessToken: pageToken, expiresIn: longLived.expiresIn };
}
