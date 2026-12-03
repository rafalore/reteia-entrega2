import { config } from './config';
import { logger } from './logger';

const GOOGLE_OAUTH_BASE = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
// Account Management API (v1): replaces the legacy v4 `accounts` resource.
const GBP_ACCOUNTS_API_BASE = 'https://mybusinessaccountmanagement.googleapis.com/v1';
// Business Information API (v1): replaces the legacy v4 `locations` resource.
// Requires a readMask on reads; v4 fields were renamed (locationName -> title,
// websiteUrl -> websiteUri, primaryPhone -> phoneNumbers.primaryPhone).
const GBP_INFO_API_BASE = 'https://mybusinessbusinessinformation.googleapis.com/v1';
// Reviews API and Local Posts API: Google never migrated these off the
// mybusiness.googleapis.com/v4 host; they are standalone ACTIVE APIs (not the
// legacy monolith, which was sunset in 2022). The My Business Media API
// (photo upload) WAS sunset and has no replacement, so image upload degrades.
const GBP_REVIEWS_API_BASE = 'https://mybusiness.googleapis.com/v4';
const GBP_POSTS_API_BASE = 'https://mybusiness.googleapis.com/v4';
const GBP_ACCOUNT = 'accounts/-';
const LOCATION_READ_MASK = 'name,title,storeCode,websiteUri,phoneNumbers';

export interface GoogleBusinessLocation {
  name: string;
  locationName?: string;
  storeCode?: string;
  title?: string;
  websiteUrl?: string;
  primaryPhone?: string;
}

export interface GoogleBusinessReview {
  reviewId: string;
  reviewer: { displayName?: string; profilePhotoUrl?: string };
  starRating?: 'ONE' | 'TWO' | 'THREE' | 'FOUR' | 'FIVE';
  comment?: string;
  createTime?: string;
  updateTime?: string;
  reviewReply?: { comment?: string; updateTime?: string };
}

export interface GoogleBusinessPostResult {
  success: boolean;
  id?: string;
  url?: string;
  error?: string;
}

export function getGoogleBusinessAuthUrl(state: string): string {
  // business.manage is the single scope shared by every Business Profile API
  // (Account Management, Business Information, Reviews, Local Posts...). The
  // old plus.business.manage scope belonged to the dead Google+ API and was
  // removed.
  const scope = 'https://www.googleapis.com/auth/business.manage';

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.googleBusiness.clientId,
    redirect_uri: config.googleBusiness.redirectUri,
    state,
    scope,
    access_type: 'offline',
    prompt: 'consent',
  });

  return `${GOOGLE_OAUTH_BASE}?${params.toString()}`;
}

export async function exchangeGoogleBusinessCode(code: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  scopes?: string;
  error?: string;
}> {
  try {
    if (!config.googleBusiness.clientId || !config.googleBusiness.clientSecret) {
      return { success: false, error: 'Credenciales de Google no configuradas' };
    }
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.googleBusiness.redirectUri,
        client_id: config.googleBusiness.clientId,
        client_secret: config.googleBusiness.clientSecret,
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
      scopes: data.scope,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function refreshGoogleBusinessToken(refreshToken: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  try {
    if (!config.googleBusiness.clientId || !config.googleBusiness.clientSecret) {
      return { success: false, error: 'Credenciales de Google no configuradas' };
    }
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: config.googleBusiness.clientId,
        client_secret: config.googleBusiness.clientSecret,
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

function authHeaders(accessToken: string) {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
}

export async function listGoogleBusinessAccounts(accessToken: string): Promise<{
  success: boolean;
  accounts?: { name: string; accountName?: string }[];
  error?: string;
}> {
  try {
    // Account Management API v1 (replaces legacy v4 GET /v4/accounts).
    const res = await fetch(`${GBP_ACCOUNTS_API_BASE}/accounts`, { headers: authHeaders(accessToken) });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return { success: true, accounts: (data.accounts || []).map((a: any) => ({ name: a.name, accountName: a.accountName })) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function listGoogleBusinessLocations(accessToken: string, accountName?: string): Promise<{
  success: boolean;
  locations?: GoogleBusinessLocation[];
  error?: string;
}> {
  try {
    // Primero obtenemos la cuenta si no se especificó.
    let account = accountName;
    if (!account) {
      const accountsRes = await listGoogleBusinessAccounts(accessToken);
      if (!accountsRes.success) return { success: false, error: accountsRes.error };
      account = accountsRes.accounts?.[0]?.name;
      if (!account) return { success: false, error: 'No se encontró ninguna cuenta de Google Business' };
    }

    // Business Information API v1 (replaces legacy v4
    // GET /v4/{account}/locations). readMask is mandatory; pageToken-based
    // pagination is available via data.nextPageToken if ever needed.
    const url = `${GBP_INFO_API_BASE}/${account}/locations?pageSize=100&readMask=${LOCATION_READ_MASK}`;
    const res = await fetch(url, { headers: authHeaders(accessToken) });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return { success: true, locations: (data.locations || []).map(mapLocation) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

function mapLocation(loc: any): GoogleBusinessLocation {
  return {
    name: loc.name,
    // Business Information API v1 renamed locationName -> title.
    locationName: loc.title ?? loc.locationName,
    storeCode: loc.storeCode,
    title: loc.title ?? loc.locationName,
    // v1 renamed websiteUrl -> websiteUri.
    websiteUrl: loc.websiteUri ?? loc.websiteUrl,
    // v1 nests the phone under phoneNumbers.primaryPhone.
    primaryPhone: loc.phoneNumbers?.primaryPhone ?? loc.primaryPhone,
  };
}

export async function getGoogleBusinessLocation(accessToken: string, locationId: string): Promise<{
  success: boolean;
  location?: GoogleBusinessLocation;
  error?: string;
}> {
  try {
    // Business Information API v1 (replaces legacy v4 locations.get). The
    // accounts/- wildcard is still supported for locations.get.
    const res = await fetch(
      `${GBP_INFO_API_BASE}/${GBP_ACCOUNT}/locations/${encodeURIComponent(locationId)}?readMask=${LOCATION_READ_MASK}`,
      { headers: authHeaders(accessToken) },
    );
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return { success: true, location: mapLocation(data) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export type GoogleBusinessPostType = 'UPDATE' | 'EVENT' | 'OFFER';

export interface GoogleBusinessPostOptions {
  summary?: string;
  imagePath?: string;
  eventTitle?: string;
  eventStartTime?: string;
  eventEndTime?: string;
  offerTitle?: string;
  offerTerms?: string;
  couponCode?: string;
}

/**
 * Media upload degradation - The My Business Media API was sunset with the
 * legacy v4 monolith and Google shipped no v1 replacement: photos can only be
 * added from the Business Profile UI or via partner apps. The Local Posts API
 * accepts only photos already hosted at a public sourceUrl (media.sourceUrl),
 * which a local imagePath is not. So when the caller asks for an image we
 * publish without it and surface a clear Spanish message instead of failing.
 */
function warnImageDegraded(): void {
  logger.warn(
    '[Google Business] Google descontinuó la subida de fotos por API: el post se publica sin imagen. ' +
    'Subí la foto desde el perfil de Google Business o desde google.com/business.',
  );
}

export async function publishGoogleBusinessPost(
  accessToken: string,
  locationId: string,
  postType: GoogleBusinessPostType,
  content: string,
  options: GoogleBusinessPostOptions = {}
): Promise<GoogleBusinessPostResult> {
  try {
    const body: Record<string, any> = {
      languageCode: 'es',
      topicType: postType,
    };

    if (postType === 'UPDATE') {
      body.summary = content;
      if (options.summary) body.summary = options.summary;
    } else if (postType === 'EVENT') {
      body.event = {
        title: options.eventTitle || 'Evento',
        description: content,
        schedule: {
          startDate: {
            year: Number(options.eventStartTime?.slice(0, 4)),
            month: Number(options.eventStartTime?.slice(5, 7)),
            day: Number(options.eventStartTime?.slice(8, 10)),
          },
          startTime: {
            hours: Number(options.eventStartTime?.slice(11, 13)),
            minutes: Number(options.eventStartTime?.slice(14, 16)),
            seconds: 0,
            nanos: 0,
          },
          endDate: {
            year: Number(options.eventEndTime?.slice(0, 4)),
            month: Number(options.eventEndTime?.slice(5, 7)),
            day: Number(options.eventEndTime?.slice(8, 10)),
          },
          endTime: {
            hours: Number(options.eventEndTime?.slice(11, 13)),
            minutes: Number(options.eventEndTime?.slice(14, 16)),
            seconds: 0,
            nanos: 0,
          },
        },
      };
    } else if (postType === 'OFFER') {
      body.offer = {
        couponCode: options.couponCode || '',
        termsConditions: options.offerTerms || '',
        redeemOnlineUrl: '',
      };
      body.summary = content;
      if (options.offerTitle) body.title = options.offerTitle;
    }

    if (options.imagePath) {
      warnImageDegraded();
    }

    // Local Posts API: Google kept this resource under the v4 host as a
    // standalone active API (same request/response shape as legacy).
    const res = await fetch(`${GBP_POSTS_API_BASE}/${GBP_ACCOUNT}/locations/${encodeURIComponent(locationId)}/localPosts`, {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return { success: true, id: data.name, url: data.searchUrl || `https://business.google.com/posts/l/${locationId}` };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function fetchGoogleBusinessReviews(accessToken: string, locationId: string): Promise<{
  success: boolean;
  reviews?: GoogleBusinessReview[];
  error?: string;
}> {
  try {
    // Reviews API: standalone active API still hosted at mybusiness v4.
    const res = await fetch(`${GBP_REVIEWS_API_BASE}/${GBP_ACCOUNT}/locations/${encodeURIComponent(locationId)}/reviews`, {
      headers: authHeaders(accessToken),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return { success: true, reviews: (data.reviews || []).map((r: any) => ({
      reviewId: r.reviewId,
      reviewer: r.reviewer || {},
      starRating: r.starRating,
      comment: r.comment,
      createTime: r.createTime,
      updateTime: r.updateTime,
      reviewReply: r.reviewReply,
    })) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function replyToGoogleBusinessReview(
  accessToken: string,
  locationId: string,
  reviewId: string,
  replyText: string
): Promise<{ success: boolean; error?: string }> {
  try {
    // Reviews API: standalone active API still hosted at mybusiness v4.
    const res = await fetch(`${GBP_REVIEWS_API_BASE}/${GBP_ACCOUNT}/locations/${encodeURIComponent(locationId)}/reviews/${encodeURIComponent(reviewId)}/reply`, {
      method: 'PUT',
      headers: authHeaders(accessToken),
      body: JSON.stringify({ comment: replyText }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function testGoogleBusinessConnection(account: {
  access_token: string;
  refresh_token?: string | null;
  expires_at?: string | null;
  location_id?: string | null;
}): Promise<{ success: boolean; message: string; error?: string }> {
  if (!config.googleBusiness.clientId || !config.googleBusiness.clientSecret) {
    return { success: false, message: 'App no configurada', error: 'Faltan GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET' };
  }

  let accessToken = account.access_token;
  try {
    const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
    const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
    if (needsRefresh && account.refresh_token) {
      const refresh = await refreshGoogleBusinessToken(account.refresh_token);
      if (refresh.success && refresh.accessToken) {
        accessToken = refresh.accessToken;
      }
    }

    if (account.location_id) {
      const location = await getGoogleBusinessLocation(accessToken, account.location_id);
      if (!location.success) {
        return { success: false, message: 'No se pudo leer la ubicación', error: location.error };
      }
      return { success: true, message: `Ubicación OK · ${location.location?.locationName || account.location_id}` };
    }

    const accounts = await listGoogleBusinessAccounts(accessToken);
    if (!accounts.success) {
      return { success: false, message: 'No se pudieron listar las cuentas', error: accounts.error };
    }
    return { success: true, message: `Cuenta OK · ${accounts.accounts?.length || 0} cuenta(s) de GBP encontrada(s)` };
  } catch (err: any) {
    return { success: false, message: 'Error de conexión con Google Business', error: err.message };
  }
}

function formatApiError(data: any, status: number): string {
  if (data?.error?.message) return `Google Business API error ${status}: ${data.error.message}`;
  if (data?.error_description) return `Google Business API error ${status}: ${data.error_description}`;
  if (data?.error) return `Google Business API error ${status}: ${typeof data.error === 'string' ? data.error : JSON.stringify(data.error)}`;
  return `Google Business API error ${status}`;
}
