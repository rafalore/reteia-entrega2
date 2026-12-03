import { assertAgentEnabled } from './agent-killswitch';
/*
 * panel/src/pinterest.ts
 *
 * Pinterest social connector.
 *
 * Purpose:
 *   Link Pinterest accounts via OAuth 2.0, refresh access tokens, list boards,
 *   publish pins with images (URL or base64), and fetch pin metrics.
 *
 * Responsibilities:
 *   - Build Pinterest OAuth authorization URLs.
 *   - Exchange authorization codes and refresh tokens.
 *   - Fetch user account info and boards.
 *   - Create pins with title, description, link and image.
 *   - Retrieve pin-level metrics (impressions, saves, clicks).
 *
 * Related files:
 *   - panel/src/social-utils.ts   Shared error formatting and result types.
 *   - panel/src/config.ts         Pinterest app id, secret, scope and redirect URI.
 *   - panel/src/logger.ts         Structured logging.
 *   - panel/src/social-routes.ts  HTTP routes that call these functions.
 */

import { config } from './config';
import { logger } from './logger';
import { readFileSync } from 'fs';
import { getFeatureOverride } from './db';
import { formatSocialApiError, type SocialPostResult } from './social-utils';

const PINTEREST_AUTH_URL = 'https://www.pinterest.com/oauth/';
const PINTEREST_TOKEN_URL = 'https://api.pinterest.com/v5/oauth/token';
const PINTEREST_API_BASE = 'https://api.pinterest.com/v5';

/**
 * Check whether the Pinterest Trends API (v5) ideas feature is enabled.
 * Toggle pinterest_trends_api, DEFAULT_OFF (CW-115).
 */
export function isPinterestTrendsApiEnabled(): boolean {
  return getFeatureOverride('pinterest_trends_api') === true;
}

/**
 * Check whether the Pinterest Catalogs (Shopping) read feature is enabled.
 * Toggle pinterest_catalogs, DEFAULT_OFF (CW-123).
 */
export function isPinterestCatalogsEnabled(): boolean {
  return getFeatureOverride('pinterest_catalogs') === true;
}

/**
 * @summary Build the Pinterest OAuth authorization URL.
 * @param state - CSRF/state value to round-trip.
 * @returns Full authorization URL.
 * @example
 *   const url = getPinterestAuthUrl(state);
 */
export function getPinterestAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.pinterest.appId,
    redirect_uri: config.pinterest.redirectUri,
    response_type: 'code',
    scope: config.pinterest.scope,
    state,
  });
  return `${PINTEREST_AUTH_URL}?${params.toString()}`;
}

/**
 * @summary Exchange an OAuth authorization code for Pinterest tokens.
 * @param code - Authorization code returned by Pinterest.
 * @returns Access token, refresh token, expiry, or error.
 * @throws Never throws; errors are returned in the result object.
 * @example
 *   const tokens = await exchangePinterestCode(code);
 */
export async function exchangePinterestCode(code: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  try {
    if (!config.pinterest.appId || !config.pinterest.appSecret) {
      return { success: false, error: 'Pinterest credentials no configuradas' };
    }
    const credentials = btoa(`${config.pinterest.appId}:${config.pinterest.appSecret}`);
    const res = await fetch(PINTEREST_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${credentials}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.pinterest.redirectUri,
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
 * @summary Refresh a Pinterest access token.
 * @param refreshToken - Refresh token obtained during initial exchange.
 * @returns New access token, refresh token and expiry, or error.
 * @example
 *   const tokens = await refreshPinterestToken(refreshToken);
 */
export async function refreshPinterestToken(refreshToken: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  try {
    if (!config.pinterest.appId || !config.pinterest.appSecret) {
      return { success: false, error: 'Pinterest credentials no configuradas' };
    }
    const credentials = btoa(`${config.pinterest.appId}:${config.pinterest.appSecret}`);
    const res = await fetch(PINTEREST_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${credentials}`,
      },
      body: new URLSearchParams({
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
 * @summary Fetch the authenticated Pinterest user's profile.
 * @param accessToken - Valid access token.
 * @returns User id, username and display name, or error.
 * @example
 *   const me = await getPinterestProfile(token);
 */
export async function getPinterestProfile(accessToken: string): Promise<{
  success: boolean;
  id?: string;
  username?: string;
  name?: string;
  error?: string;
}> {
  try {
    const res = await fetch(`${PINTEREST_API_BASE}/user_account`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error_description || data.error || `HTTP ${res.status}` };
    }
    return { success: true, id: data.id, username: data.username, name: data.username };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary List boards owned by the authenticated user.
 * @param accessToken - Valid access token.
 * @returns Array of boards with id and name, or error.
 * @example
 *   const { boards } = await listPinterestBoards(token);
 */
export async function listPinterestBoards(accessToken: string): Promise<{
  success: boolean;
  boards?: { id: string; name: string }[];
  error?: string;
}> {
  try {
    const res = await fetch(`${PINTEREST_API_BASE}/boards`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error_description || data.error || `HTTP ${res.status}` };
    }
    return { success: true, boards: (data.items || []).map((b: any) => ({ id: b.id, name: b.name })) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary A trending Pinterest keyword with growth percentages (CW-115).
 */
export interface PinterestTrendKeyword {
  keyword: string;
  interestId?: string;
  growth7d?: number;
  growth30d?: number;
  growth90d?: number;
  raw?: any;
}

/**
 * @summary Fetch top trending keywords from the Pinterest Trends API v5 (CW-115).
 * @param accessToken - Valid access token (may require ads account access).
 * @param opts - Region (default US), trend type (growing|top), interests and limit.
 * @returns Trending keywords with growth stats, or error.
 * @example
 *   const trends = await getTopTrendingPinterestKeywords(token, { region: 'AR', trendType: 'growing' });
 */
export async function getTopTrendingPinterestKeywords(
  accessToken: string,
  opts: {
    region?: string;
    trendType?: 'growing' | 'top';
    interests?: string[];
    limit?: number;
  } = {}
): Promise<{ success: boolean; keywords?: PinterestTrendKeyword[]; error?: string }> {
  try {
    const region = encodeURIComponent(opts.region || 'US');
    const trendType = opts.trendType === 'top' ? 'top' : 'growing';
    const params = new URLSearchParams();
    for (const interest of opts.interests || []) params.append('interests', interest);
    if (opts.limit) params.set('limit', String(opts.limit));
    const qs = params.toString();
    const res = await fetch(`${PINTEREST_API_BASE}/trends/keywords/${region}/top/${trendType}${qs ? `?${qs}` : ''}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      const message = typeof data.error === 'string' ? data.error : data.error?.message;
      return { success: false, error: message || data.error_description || `HTTP ${res.status}` };
    }
    const keywords = (data.items || []).map((item: any) => ({
      keyword: String(item.keyword || item.term || ''),
      interestId: item.interest_id ? String(item.interest_id) : undefined,
      growth7d: typeof item.pct_growth_search_7d === 'number' ? item.pct_growth_search_7d : undefined,
      growth30d: typeof item.pct_growth_search_30d === 'number' ? item.pct_growth_search_30d : undefined,
      growth90d: typeof item.pct_growth_search_90d === 'number' ? item.pct_growth_search_90d : undefined,
      raw: item,
    })).filter((k: PinterestTrendKeyword) => k.keyword);
    return { success: true, keywords };
  } catch (err: any) {
    logger.warn('[Pinterest] trends keywords error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Fetch weekly time series for specific keywords (CW-115).
 * @param accessToken - Valid access token.
 * @param opts - Region, trend type and the keywords to chart.
 * @returns One series per keyword with weekly points, or error.
 */
export async function getPinterestKeywordTrendStats(
  accessToken: string,
  opts: {
    region?: string;
    trendType?: 'growing' | 'top';
    keywords: string[];
  }
): Promise<{ success: boolean; stats?: { keyword: string; points: { date: string; value: number }[] }[]; error?: string }> {
  try {
    if (!opts.keywords?.length) {
      return { success: false, error: 'Se requiere al menos un keyword para las estadísticas de tendencia' };
    }
    const region = encodeURIComponent(opts.region || 'US');
    const trendType = opts.trendType === 'top' ? 'top' : 'growing';
    const params = new URLSearchParams();
    for (const keyword of opts.keywords) params.append('keywords', keyword);
    const res = await fetch(`${PINTEREST_API_BASE}/trends/keywords/${region}/stats/${trendType}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      const message = typeof data.error === 'string' ? data.error : data.error?.message;
      return { success: false, error: message || data.error_description || `HTTP ${res.status}` };
    }
    const stats = (Array.isArray(data) ? data : []).map((series: any) => ({
      keyword: String(series.keyword || ''),
      points: (series.points || []).map((p: any) => ({ date: String(p.date || ''), value: Number(p.value) || 0 })),
    })).filter((s: any) => s.keyword);
    return { success: true, stats };
  } catch (err: any) {
    logger.warn('[Pinterest] trends stats error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary A Pinterest catalog feed owned by the ads account (CW-123).
 */
export interface PinterestCatalogFeed {
  id: string;
  name?: string;
  format?: string;
  status?: string;
  defaultCountry?: string;
  defaultCurrency?: string;
  defaultLanguage?: string;
  raw?: any;
}

/**
 * @summary List the catalog feeds of the Pinterest ads account (CW-123).
 * @param account - Pinterest account with access_token.
 * @returns Catalog feeds with id, name, format and status, or error.
 * @example
 *   const { feeds } = await getPinterestCatalogFeeds(account);
 */
export async function getPinterestCatalogFeeds(account: { access_token: string | null }): Promise<{
  success: boolean;
  feeds?: PinterestCatalogFeed[];
  error?: string;
}> {
  if (!isPinterestCatalogsEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Catálogos de productos (Shopping) en Pinterest".' };
  }
  if (!account.access_token) return { success: false, error: 'Cuenta de Pinterest no configurada' };
  try {
    const res = await fetch(`${PINTEREST_API_BASE}/catalogs/feeds`, {
      headers: { Authorization: `Bearer ${account.access_token}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      const message = typeof data.error === 'string' ? data.error : data.error?.message;
      return { success: false, error: message || data.error_description || `HTTP ${res.status}` };
    }
    const feeds = (data.items || []).map((item: any) => ({
      id: String(item.id || ''),
      name: item.name ? String(item.name) : undefined,
      format: item.format ? String(item.format) : undefined,
      status: item.status ? String(item.status) : undefined,
      defaultCountry: item.default_country ? String(item.default_country) : undefined,
      defaultCurrency: item.default_currency ? String(item.default_currency) : undefined,
      defaultLanguage: item.default_language ? String(item.default_language) : undefined,
      raw: item,
    })).filter((f: PinterestCatalogFeed) => f.id);
    return { success: true, feeds };
  } catch (err: any) {
    logger.warn('[Pinterest] catalogs feeds error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Fetch the processing status of a Pinterest catalog feed (CW-123).
 * @param account - Pinterest account with access_token.
 * @param feedId - Catalog feed id from getPinterestCatalogFeeds.
 * @returns Last fetch status and time, or error.
 * @example
 *   const status = await getPinterestCatalogFeedStatus(account, 'feed_123');
 */
export async function getPinterestCatalogFeedStatus(
  account: { access_token: string | null },
  feedId: string
): Promise<{
  success: boolean;
  status?: string;
  lastFetchTime?: string;
  errorCount?: number;
  warningCount?: number;
  raw?: any;
  error?: string;
}> {
  if (!isPinterestCatalogsEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Catálogos de productos (Shopping) en Pinterest".' };
  }
  if (!account.access_token) return { success: false, error: 'Cuenta de Pinterest no configurada' };
  if (!feedId) return { success: false, error: 'Se requiere el id del feed de catálogo' };
  try {
    const res = await fetch(`${PINTEREST_API_BASE}/catalogs/feeds/${encodeURIComponent(feedId)}/status`, {
      headers: { Authorization: `Bearer ${account.access_token}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      const message = typeof data.error === 'string' ? data.error : data.error?.message;
      return { success: false, error: message || data.error_description || `HTTP ${res.status}` };
    }
    const item = Array.isArray(data.items) && data.items.length ? data.items[0] : data;
    return {
      success: true,
      status: item.status ? String(item.status) : undefined,
      lastFetchTime: item.last_fetch_time ? String(item.last_fetch_time) : undefined,
      errorCount: typeof item.error_count === 'number' ? item.error_count : undefined,
      warningCount: typeof item.warning_count === 'number' ? item.warning_count : undefined,
      raw: item,
    };
  } catch (err: any) {
    logger.warn('[Pinterest] catalogs feed status error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Encode a Buffer as a base64 string for Pinterest image_base64 source.
 * @param buffer - Raw image bytes.
 * @returns Base64 string.
 */
function bufferToBase64(buffer: Buffer): string {
  return buffer.toString('base64');
}

/**
 * @summary Publish a pin to Pinterest.
 * @param account - Linked account with access_token and optional board_id.
 * @param title - Pin title.
 * @param description - Pin description.
 * @param link - Destination link.
 * @param imageUrl - Optional public image URL.
 * @param imagePath - Optional local image path (encoded as base64).
 * @param _videoUrl - Unused; kept for connector signature parity.
 * @returns Standard social post result.
 * @example
 *   await postToPinterest(account, 'Título', 'Descripción', 'https://example.com', null, '/tmp/image.webp');
 */
export async function postToPinterest(
  account: { access_token: string | null; board_id: string | null },
  title: string,
  description: string,
  link: string,
  imageUrl?: string,
  imagePath?: string,
  _videoUrl?: string
): Promise<SocialPostResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  try {
    if (!account.access_token) return { success: false, error: 'Cuenta de Pinterest no configurada' };

    const body: any = {
      title,
      description,
      link,
    };
    if (account.board_id) body.board_id = account.board_id;

    // Pinterest accepts images via public URL or base64-encoded file.
    if (imagePath) {
      const buffer = readFileSync(imagePath);
      const base64 = bufferToBase64(buffer);
      body.media_source = {
        source_type: 'image_base64',
        data: base64,
        content_type: 'image/webp',
      };
    } else if (imageUrl) {
      body.media_source = {
        source_type: 'image_url',
        url: imageUrl,
      };
    }

    const res = await fetch(`${PINTEREST_API_BASE}/pins`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.access_token}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      return { success: false, error: await formatSocialApiError('Pinterest', res) };
    }
    const data = await res.json();
    if (data.error) {
      logger.warn(`[Pinterest] post pin error:`, data.error_description || data.error);
      return { success: false, error: data.error_description || data.error || 'Error publicando pin en Pinterest' };
    }
    return { success: true, id: data.id, url: data.link || `https://pinterest.com/pin/${data.id}` };
  } catch (err: any) {
    logger.warn('[Pinterest] post error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Fetch metrics for a Pinterest pin.
 * @param pinId - Pinterest pin id.
 * @param accessToken - Valid access token.
 * @returns Impressions, saves, clicks, or error.
 * @example
 *   const metrics = await getPinterestPinMetrics(pinId, token);
 */
export async function getPinterestPinMetrics(
  pinId: string,
  accessToken: string
): Promise<{ success: boolean; impressions?: number; saves?: number; clicks?: number; error?: string }> {
  try {
    const res = await fetch(`${PINTEREST_API_BASE}/pins/${pinId}?pin_metrics=true`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      logger.warn(`[Pinterest] metrics HTTP ${res.status}:`, data.error_description || data.error || res.statusText);
      return { success: false, error: data.error_description || data.error || `HTTP ${res.status}` };
    }
    const metrics = data.pin_metrics || {};
    return {
      success: true,
      impressions: metrics.impression,
      saves: metrics.save,
      clicks: metrics.outbound_click,
    };
  } catch (err: any) {
    logger.warn('[Pinterest] metrics error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Deprecated alias for getPinterestPinMetrics.
 * @deprecated Usar getPinterestPinMetrics(pinId, accessToken).
 * @param account - Pinterest account.
 * @param pinId - Pinterest pin id.
 * @returns Pin metrics or error.
 */
export async function getPinterestPinMetricsLegacy(
  account: { access_token: string | null },
  pinId: string
): Promise<{ success: boolean; impressions?: number; saves?: number; clicks?: number; error?: string }> {
  if (!account.access_token) return { success: false, error: 'Cuenta de Pinterest no configurada' };
  return getPinterestPinMetrics(pinId, account.access_token);
}
