import { assertAgentEnabled } from './agent-killswitch';
/*
 * panel/src/twitter.ts
 *
 * X (formerly Twitter) API v2 social connector.
 *
 * Purpose:
 *   Link X accounts via OAuth 2.0 PKCE, exchange authorization codes for
 *   access/refresh tokens, publish tweets with optional media, and fetch
 *   engagement metrics.
 *
 * Responsibilities:
 *   - Build OAuth 2.0 authorization URLs with PKCE.
 *   - Exchange authorization codes and refresh tokens.
 *   - Upload images to Twitter's legacy media upload endpoint.
 *   - Publish text/image tweets through API v2.
 *   - Retrieve public and non-public tweet metrics.
 *
 * Related files:
 *   - panel/src/social-utils.ts   Shared error formatting and result types.
 *   - panel/src/config.ts         Twitter client credentials and redirect URI.
 *   - panel/src/logger.ts         Structured logging.
 *   - panel/src/social-routes.ts  HTTP routes that call these functions.
 */

import { config } from './config';
import { logger } from './logger';
import { readFileSync } from 'fs';
import { createSocialInboxItem, getFeatureOverride, getSocialInboxItemById, updateSocialInboxItem } from './db';
import { formatSocialApiError, type SocialPostResult } from './social-utils';

const TWITTER_API_BASE = 'https://api.twitter.com/2';
const TWITTER_UPLOAD_BASE = 'https://upload.twitter.com/1.1';
const TWITTER_OAUTH_BASE = 'https://twitter.com/i/oauth2/authorize';
const TWITTER_TOKEN_URL = 'https://api.twitter.com/2/oauth2/token';

// CW-118: ventana de edición de tuits (primera hora desde la publicación).
const TWITTER_EDIT_WINDOW_MS = 60 * 60 * 1000;

// CW-118: toggles DEFAULT_OFF para paid label, edición de tuits y Owned Reads.
export function isTwitterPaidLabelEnabled(): boolean {
  return getFeatureOverride('twitter_paid_label') === true;
}

export function isTwitterTweetEditingEnabled(): boolean {
  return getFeatureOverride('twitter_tweet_editing') === true;
}

export function isTwitterOwnedReadsEnabled(): boolean {
  return getFeatureOverride('twitter_owned_reads') === true;
}

// CW-121: toggle DEFAULT_OFF para artículos largos (longform) y posts de comunidad.
export function isTwitterArticlesEnabled(): boolean {
  return getFeatureOverride('twitter_articles') === true;
}

/**
 * Hash a code verifier with SHA-256 and base64url-encode it.
 * @param input - Plaintext code verifier.
 * @returns PKCE code challenge.
 */
async function sha256Base64Url(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Generate a random PKCE code verifier.
 * @returns 64-character verifier string.
 */
function generateCodeVerifier(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map(b => b.toString(36).padStart(2, '0'))
    .join('');
}

/**
 * @summary Build the X OAuth 2.0 authorization URL with PKCE.
 * @returns Authorization URL, code verifier, and state.
 * @example
 *   const { url, codeVerifier, state } = await getTwitterAuthUrl();
 *   // redirect user to url
 */
export async function getTwitterAuthUrl(): Promise<{ url: string; codeVerifier: string; state: string }> {
  const verifier = generateCodeVerifier();
  const challenge = await sha256Base64Url(verifier);
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  // OAuth 2.0 PKCE flow: request offline.access so we receive a refresh token.
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.twitter.clientId,
    redirect_uri: config.twitter.redirectUri,
    scope: 'tweet.read tweet.write users.read offline.access media.write',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });

  return { url: `${TWITTER_OAUTH_BASE}?${params.toString()}`, codeVerifier: verifier, state };
}

/**
 * @summary Exchange an OAuth authorization code for access/refresh tokens.
 * @param code - Authorization code returned by X.
 * @param codeVerifier - PKCE verifier generated in getTwitterAuthUrl.
 * @returns Tokens, expiration, user info, or error.
 * @throws Never throws; errors are returned in the result object.
 * @example
 *   const tokens = await exchangeTwitterCode(code, verifier);
 */
export async function exchangeTwitterCode(code: string, codeVerifier: string): Promise<{ success: boolean; accessToken?: string; refreshToken?: string; expiresIn?: number; error?: string; username?: string; name?: string }> {
  try {
    // Basic auth with client_id:client_secret as required by X token endpoint.
    const credentials = btoa(`${config.twitter.clientId}:${config.twitter.clientSecret}`);
    const response = await fetch(TWITTER_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${credentials}`,
      },
      body: new URLSearchParams({
        code,
        grant_type: 'authorization_code',
        client_id: config.twitter.clientId,
        redirect_uri: config.twitter.redirectUri,
        code_verifier: codeVerifier,
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      return { success: false, error: `HTTP ${response.status}: ${err}` };
    }

    const data = await response.json();
    const accessToken = data.access_token;
    const refreshToken = data.refresh_token;
    const expiresIn = data.expires_in;

    // Fetch the authenticated user identity to enrich the account record.
    const meResponse = await fetch(`${TWITTER_API_BASE}/users/me`, {
      headers: { 'Authorization': `Bearer ${accessToken}` },
    });
    let username = '';
    let name = '';
    if (meResponse.ok) {
      const meData = await meResponse.json();
      username = meData.data?.username || '';
      name = meData.data?.name || '';
    }

    return { success: true, accessToken, refreshToken, expiresIn, username, name };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Fetch the authenticated X user's profile.
 * @param accessToken - Valid access token.
 * @returns User id, username and display name, or error.
 * @example
 *   const me = await getTwitterProfile(token);
 */
export async function getTwitterProfile(accessToken: string): Promise<{ success: boolean; id?: string; username?: string; name?: string; error?: string }> {
  try {
    const response = await fetch(`${TWITTER_API_BASE}/users/me`, {
      headers: { 'Authorization': `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      const err = await response.text();
      return { success: false, error: `HTTP ${response.status}: ${err}` };
    }

    const data = await response.json();
    return {
      success: true,
      id: data.data?.id,
      username: data.data?.username,
      name: data.data?.name,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Upload a local image to Twitter's legacy media upload endpoint.
 * @param accessToken - Valid access token.
 * @param imagePath - Local filesystem path.
 * @returns Media id string or error.
 */
async function uploadTwitterMedia(accessToken: string, imagePath: string): Promise<{ success: boolean; mediaId?: string; error?: string }> {
  try {
    const buffer = readFileSync(imagePath);
    const form = new FormData();
    form.append('media', new Blob([buffer], { type: 'image/webp' }), 'image.webp');

    // Use upload.twitter.com 1.1 endpoint; media ids are accepted by API v2 tweets.
    const response = await fetch(`${TWITTER_UPLOAD_BASE}/media/upload.json`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
      body: form,
    });

    if (!response.ok) {
      return { success: false, error: await formatSocialApiError('X/Twitter', response) };
    }

    const data = await response.json();
    const mediaId = data.media_id_string;
    if (!mediaId) {
      return { success: false, error: 'X/Twitter no devolvió media_id' };
    }
    return { success: true, mediaId };
  } catch (err: any) {
    logger.warn('[Twitter] upload media error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Publish a plain text tweet.
 * @param accessToken - Valid access token.
 * @param text - Tweet text.
 * @returns Standard social post result.
 * @example
 *   await postToTwitter(token, '¡Hola!');
 */
export async function postToTwitter(accessToken: string, text: string): Promise<SocialPostResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  return postToTwitterWithMedia(accessToken, text);
}

/**
 * @summary Publish a tweet with optional image media.
 * @param accessToken - Valid access token.
 * @param text - Tweet text.
 * @param imagePath - Optional local image path.
 * @param _videoPath - Unused; kept for connector signature parity.
 * @param options - CW-121: optional community post fields (requires the
 *   twitter_articles toggle): post into a community and/or share with followers.
 * @returns Standard social post result.
 * @example
 *   await postToTwitterWithMedia(token, '¡Hola!', '/tmp/image.webp');
 */
export async function postToTwitterWithMedia(accessToken: string, text: string, imagePath?: string, _videoPath?: string, options?: { communityId?: string; shareWithFollowers?: boolean }): Promise<SocialPostResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  try {
    const body: Record<string, any> = { text };

    // CW-121: posts de comunidad requieren el toggle twitter_articles y
    // membership de la comunidad destino (lo valida X, no el panel).
    if (options?.communityId) {
      if (!isTwitterArticlesEnabled()) {
        return { success: false, error: 'Activalo desde Módulos → Redes: "Artículos largos (longform) y posts de comunidad en X".' };
      }
      body.community_id = options.communityId;
      if (options.shareWithFollowers !== undefined) {
        body.share_with_followers = options.shareWithFollowers;
      }
    }

    // Upload image first, then attach media_ids to the tweet payload.
    if (imagePath) {
      const upload = await uploadTwitterMedia(accessToken, imagePath);
      if (!upload.success) {
        return { success: false, error: `Error subiendo imagen a X: ${upload.error}` };
      }
      body.media = { media_ids: [upload.mediaId] };
    }

    const response = await fetch(`${TWITTER_API_BASE}/tweets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      return { success: false, error: await formatSocialApiError('X/Twitter', response) };
    }

    const data = await response.json();
    const id = data.data?.id;
    return {
      success: true,
      id,
      url: id ? `https://x.com/i/web/status/${id}` : undefined,
    };
  } catch (err: any) {
    logger.warn('[Twitter] post tweet error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Retrieve public and non-public metrics for a tweet.
 * @param tweetId - X tweet id.
 * @param accessToken - Valid access token.
 * @returns Likes, replies, retweets, impressions, or error.
 * @example
 *   const metrics = await getTwitterMetrics('1234567890', token);
 */
export async function getTwitterMetrics(tweetId: string, accessToken: string): Promise<{ success: boolean; likes?: number; replies?: number; retweets?: number; impressions?: number; error?: string }> {
  try {
    const response = await fetch(`${TWITTER_API_BASE}/tweets/${tweetId}?tweet.fields=public_metrics,non_public_metrics`, {
      headers: { 'Authorization': `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      const err = await response.text();
      logger.warn(`[Twitter] metrics HTTP ${response.status}: ${err}`);
      return { success: false, error: `HTTP ${response.status}: ${err}` };
    }

    const data = await response.json();
    const metrics = data.data?.public_metrics || {};
    const nonPublic = data.data?.non_public_metrics || {};
    return {
      success: true,
      likes: metrics.like_count ?? 0,
      replies: metrics.reply_count ?? 0,
      retweets: metrics.retweet_count ?? 0,
      impressions: metrics.impression_count ?? nonPublic.impression_count ?? 0,
    };
  } catch (err: any) {
    logger.warn('[Twitter] metrics error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Detect whether a tweet was promoted (paid) via promoted_metrics (CW-118).
 * @param tweetId - X tweet id.
 * @param accessToken - Valid access token.
 * @returns isPaid flag and paid impressions, or error. Requires the
 *   `twitter_paid_label` toggle; paid metrics only exist for ads-enabled accounts.
 * @example
 *   const label = await checkTwitterPaidLabel('1234567890', token);
 */
export async function checkTwitterPaidLabel(tweetId: string, accessToken: string): Promise<{ success: boolean; isPaid?: boolean; impressions?: number; error?: string }> {
  if (!isTwitterPaidLabelEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Etiqueta de contenido pagado en X".' };
  }
  try {
    const response = await fetch(`${TWITTER_API_BASE}/tweets/${tweetId}?tweet.fields=promoted_metrics`, {
      headers: { 'Authorization': `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      const err = await response.text();
      logger.warn(`[Twitter] paid label HTTP ${response.status}: ${err}`);
      return { success: false, error: `HTTP ${response.status}: ${err}` };
    }

    const data = await response.json();
    const promoted = data.data?.promoted_metrics || null;
    const isPaid = !!promoted && Object.values(promoted).some(v => Number(v) > 0);
    return {
      success: true,
      isPaid,
      impressions: promoted?.impression_count ?? 0,
    };
  } catch (err: any) {
    logger.warn('[Twitter] paid label error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Edit a tweet within its first hour (CW-118).
 * @param accessToken - Valid access token.
 * @param tweetId - Id of the tweet to edit.
 * @param newText - Replacement text.
 * @returns Standard social post result. Requires the `twitter_tweet_editing`
 *   toggle and X grants editing (plan dependent); rejects tweets older than 1 h.
 * @example
 *   await editTwitterTweet(token, '1234567890', 'Texto corregido');
 */
export async function editTwitterTweet(accessToken: string, tweetId: string, newText: string): Promise<SocialPostResult> {
  if (!isTwitterTweetEditingEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Edición de tuits (menos de 1 h)".' };
  }
  try {
    const trimmed = String(newText || '').trim();
    if (!trimmed) {
      return { success: false, error: 'El texto del tuit no puede estar vacío' };
    }

    // Read created_at first to enforce the edit window before calling the API.
    const lookup = await fetch(`${TWITTER_API_BASE}/tweets/${tweetId}?tweet.fields=created_at,edit_history_tweet_ids`, {
      headers: { 'Authorization': `Bearer ${accessToken}` },
    });
    if (!lookup.ok) {
      return { success: false, error: await formatSocialApiError('X/Twitter', lookup) };
    }
    const lookupData = await lookup.json();
    const createdAt = lookupData.data?.created_at;
    if (createdAt) {
      const ageMs = Date.now() - new Date(createdAt).getTime();
      if (ageMs > TWITTER_EDIT_WINDOW_MS) {
        return { success: false, error: 'Solo se puede editar un tuit dentro de la primera hora desde su publicación' };
      }
    }

    const response = await fetch(`${TWITTER_API_BASE}/tweets/${tweetId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ text: trimmed }),
    });
    if (!response.ok) {
      return { success: false, error: await formatSocialApiError('X/Twitter', response) };
    }

    const data = await response.json();
    const id = data.data?.id || tweetId;
    return {
      success: true,
      id,
      url: `https://x.com/i/web/status/${id}`,
    };
  } catch (err: any) {
    logger.warn('[Twitter] edit tweet error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Summarize own reads (impressions) from recent tweets (CW-118).
 * @param accessToken - Valid access token.
 * @param userId - X user id.
 * @returns Total impressions, tweet count and per-tweet breakdown. Requires the
 *   `twitter_owned_reads` toggle and non_public_metrics access.
 * @example
 *   const reads = await getTwitterOwnedReads(token, '12345');
 */
export async function getTwitterOwnedReads(accessToken: string, userId: string): Promise<{ success: boolean; totalImpressions?: number; tweetCount?: number; tweets?: { id: string; impressions: number; createdAt?: string }[]; error?: string }> {
  if (!isTwitterOwnedReadsEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Lecturas propias (Owned Reads) en X".' };
  }
  try {
    const response = await fetch(`${TWITTER_API_BASE}/users/${userId}/tweets?max_results=25&tweet.fields=non_public_metrics,created_at`, {
      headers: { 'Authorization': `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      const err = await response.text();
      logger.warn(`[Twitter] owned reads HTTP ${response.status}: ${err}`);
      return { success: false, error: `HTTP ${response.status}: ${err}` };
    }

    const data = await response.json();
    const tweets = (data.data || []).map((t: any) => ({
      id: String(t.id),
      impressions: Number(t.non_public_metrics?.impression_count) || 0,
      createdAt: t.created_at,
    }));
    const totalImpressions = tweets.reduce((sum: number, t: { impressions: number }) => sum + t.impressions, 0);
    return {
      success: true,
      totalImpressions,
      tweetCount: tweets.length,
      tweets,
    };
  } catch (err: any) {
    logger.warn('[Twitter] owned reads error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Create a longform Article draft on X (API v2 articles).
 * @param accessToken - Valid access token.
 * @param opts - Article title and HTML content.
 * @returns Article id and URL of the draft, or error.
 *
 * CW-121: requiere el toggle twitter_articles y una cuenta con X Premium
 * (Articles es una función de suscripción; lo valida X, no el panel).
 */
export async function createTwitterArticleDraft(
  accessToken: string,
  opts: { title: string; contentHtml: string }
): Promise<{ success: boolean; articleId?: string; url?: string; error?: string }> {
  if (!isTwitterArticlesEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Artículos largos (longform) y posts de comunidad en X".' };
  }
  if (!opts?.title?.trim() || !opts?.contentHtml?.trim()) {
    return { success: false, error: 'Se requiere title y contentHtml para el artículo' };
  }
  try {
    const response = await fetch(`${TWITTER_API_BASE}/articles`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ title: opts.title, content: opts.contentHtml }),
    });
    if (!response.ok) {
      return { success: false, error: await formatSocialApiError('X/Twitter', response) };
    }
    const data = await response.json();
    const articleId = data.data?.id;
    if (!articleId) {
      return { success: false, error: 'X no devolvió article_id del draft' };
    }
    return { success: true, articleId, url: `https://x.com/i/article/${articleId}` };
  } catch (err: any) {
    logger.warn('[Twitter] article draft error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary HITL step 1: queue an article draft for publication approval.
 *
 * CW-121: la publicación de un artículo nunca se ejecuta directo. Esta función
 * solo encola un ítem `review` en social_inbox_items; una persona lo aprueba
 * con `publishApprovedTwitterArticle`, que es quien llama a la API.
 *
 * @param account - Linked X account (needs id).
 * @param draft - Article draft (articleId + title).
 * @returns The created review item id, or error.
 */
export async function requestTwitterArticleApproval(
  account: { id: number | string },
  draft: { articleId: string; title: string }
): Promise<{ success: boolean; reviewItemId?: number; error?: string }> {
  if (!isTwitterArticlesEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Artículos largos (longform) y posts de comunidad en X".' };
  }
  if (!draft?.articleId || !draft?.title) {
    return { success: false, error: 'Se requiere articleId y title del draft' };
  }
  try {
    const item = createSocialInboxItem({
      channel: 'twitter',
      account_id: Number(account.id),
      external_item_id: `twitter:article:${draft.articleId}`,
      item_type: 'review',
      status: 'pending',
      content: `Publicación de artículo: ${draft.title}`,
      url: `https://x.com/i/article/${draft.articleId}`,
      author_name: null,
      author_handle: null,
      replied_with_publication_id: null,
      raw_json: JSON.stringify({ article_id: draft.articleId, title: draft.title }),
      sentiment: null,
      sentiment_score: null,
      priority: null,
      suggested_reply: null,
    });
    logger.info(`[Twitter] Artículo ${draft.articleId} encolado para aprobación HITL (item #${item.id})`);
    return { success: true, reviewItemId: item.id };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary HITL step 2: a human approved the article — publish it on X.
 * @param accessToken - Valid access token.
 * @param reviewItemId - Pending review item created by `requestTwitterArticleApproval`.
 * @returns Standard social post result.
 */
export async function publishApprovedTwitterArticle(
  accessToken: string,
  reviewItemId: number
): Promise<SocialPostResult> {
  if (!isTwitterArticlesEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Artículos largos (longform) y posts de comunidad en X".' };
  }
  const item = getSocialInboxItemById(reviewItemId);
  if (!item || item.channel !== 'twitter' || item.item_type !== 'review') {
    return { success: false, error: 'Solicitud de publicación de artículo no encontrada' };
  }
  if (item.status !== 'pending') {
    return { success: false, error: 'La solicitud ya fue procesada' };
  }
  let payload: { article_id?: string };
  try {
    payload = JSON.parse(item.raw_json || '{}');
  } catch {
    return { success: false, error: 'Solicitud de publicación de artículo corrupta' };
  }
  if (!payload.article_id) {
    return { success: false, error: 'Solicitud de publicación de artículo corrupta' };
  }
  try {
    const response = await fetch(`${TWITTER_API_BASE}/articles/${encodeURIComponent(payload.article_id)}/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      return { success: false, error: await formatSocialApiError('X/Twitter', response) };
    }
    updateSocialInboxItem(reviewItemId, { status: 'replied' });
    logger.info(`[Twitter] Artículo ${payload.article_id} publicado (item #${reviewItemId})`);
    return { success: true, id: payload.article_id, url: `https://x.com/i/article/${payload.article_id}` };
  } catch (err: any) {
    logger.warn('[Twitter] article publish error:', err.message);
    return { success: false, error: err.message };
  }
}
