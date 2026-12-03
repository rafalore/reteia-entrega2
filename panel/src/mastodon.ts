import { config } from './config';
import { logger } from './logger';
import { readFileSync, statSync } from 'fs';
import { getFeatureOverride } from './db';

const DEFAULT_SCOPES = 'read write';

/**
 * Check whether Mastodon native scheduling is enabled.
 * Toggle mastodon_scheduled_statuses, DEFAULT_OFF (CW-114).
 */
export function isMastodonScheduledStatusesEnabled(): boolean {
  return getFeatureOverride('mastodon_scheduled_statuses') === true;
}

export interface MastodonUser {
  id: string;
  username: string;
  display_name: string;
  acct: string;
  url: string;
  avatar: string;
}

export interface MastodonPublishResult {
  success: boolean;
  id?: string;
  url?: string;
  error?: string;
}

export interface MastodonStatusMetrics {
  success: boolean;
  favourites?: number;
  reblogs?: number;
  replies?: number;
  raw?: any;
  error?: string;
}

function normalizeInstanceUrl(instanceUrl: string): string {
  let url = instanceUrl.trim();
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    url = `https://${url}`;
  }
  return url.replace(/\/$/, '');
}

export async function registerMastodonApp(
  instanceUrl: string
): Promise<{ success: boolean; clientId?: string; clientSecret?: string; error?: string }> {
  try {
    const base = normalizeInstanceUrl(instanceUrl);
    const res = await fetch(`${base}/api/v1/apps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_name: config.mastodon.clientName,
        redirect_uris: config.mastodon.redirectUri,
        scopes: config.mastodon.scope || DEFAULT_SCOPES,
        website: config.brand.websiteUrl || config.panelUrl,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    if (!data.client_id || !data.client_secret) {
      return { success: false, error: 'Mastodon no devolvió client_id/client_secret' };
    }
    return { success: true, clientId: data.client_id, clientSecret: data.client_secret };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export function getMastodonAuthUrl(instanceUrl: string, state: string, clientId: string): string {
  const base = normalizeInstanceUrl(instanceUrl);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: config.mastodon.redirectUri,
    scope: config.mastodon.scope || DEFAULT_SCOPES,
    state,
  });
  return `${base}/oauth/authorize?${params.toString()}`;
}

export async function exchangeMastodonCode(
  instanceUrl: string,
  code: string,
  clientId: string,
  clientSecret: string
): Promise<{
  success: boolean;
  accessToken?: string;
  scopes?: string;
  error?: string;
}> {
  try {
    const base = normalizeInstanceUrl(instanceUrl);
    const res = await fetch(`${base}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: config.mastodon.redirectUri,
        scope: config.mastodon.scope || DEFAULT_SCOPES,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return {
      success: true,
      accessToken: data.access_token,
      scopes: data.scope,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function getMastodonAccount(
  accessToken: string,
  instanceUrl: string
): Promise<{ success: boolean; user?: MastodonUser; error?: string }> {
  try {
    const base = normalizeInstanceUrl(instanceUrl);
    const res = await fetch(`${base}/api/v1/accounts/verify_credentials`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return {
      success: true,
      user: {
        id: String(data.id || ''),
        username: String(data.username || ''),
        display_name: String(data.display_name || ''),
        acct: String(data.acct || ''),
        url: String(data.url || ''),
        avatar: String(data.avatar || ''),
      },
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function uploadMastodonMedia(
  accessToken: string,
  instanceUrl: string,
  filePath: string
): Promise<{ success: boolean; mediaId?: string; error?: string }> {
  try {
    const base = normalizeInstanceUrl(instanceUrl);
    const stat = statSync(filePath);
    if (!stat.isFile()) {
      return { success: false, error: 'El archivo no existe' };
    }

    const file = Bun.file(filePath);
    const form = new FormData();
    form.append('file', new Blob([await file.arrayBuffer()], { type: file.type || 'application/octet-stream' }), file.name || 'attachment');

    const res = await fetch(`${base}/api/v2/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    if (!data.id) {
      return { success: false, error: 'Mastodon no devolvió ID de medio' };
    }
    return { success: true, mediaId: String(data.id) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function publishMastodonStatus(
  accessToken: string,
  instanceUrl: string,
  content: string,
  options: {
    visibility?: 'public' | 'unlisted' | 'private' | 'direct';
    spoilerText?: string;
    mediaIds?: string[];
    filePath?: string;
  } = {}
): Promise<MastodonPublishResult> {
  try {
    const base = normalizeInstanceUrl(instanceUrl);
    const mediaIds: string[] = [...(options.mediaIds || [])];

    if (options.filePath) {
      const upload = await uploadMastodonMedia(accessToken, instanceUrl, options.filePath);
      if (!upload.success) {
        return { success: false, error: upload.error };
      }
      if (upload.mediaId) mediaIds.push(upload.mediaId);
    }

    const body: Record<string, any> = {
      status: content,
      visibility: options.visibility || 'public',
    };
    if (options.spoilerText) body.spoiler_text = options.spoilerText;
    if (mediaIds.length) body.media_ids = mediaIds;

    const res = await fetch(`${base}/api/v1/statuses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return {
      success: true,
      id: String(data.id || ''),
      url: String(data.url || ''),
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Schedule a toot natively on the Mastodon instance (CW-114).
 * @param accessToken - Access token.
 * @param instanceUrl - Instance base URL.
 * @param content - Toot text.
 * @param options - scheduledAt (ISO 8601, at least 5 min in the future),
 *   visibility, spoiler text and optional media ids.
 * @returns Scheduled status id, or error (the caller may fall back to its own queue).
 */
export async function scheduleMastodonStatus(
  accessToken: string,
  instanceUrl: string,
  content: string,
  options: {
    scheduledAt: string;
    visibility?: 'public' | 'unlisted' | 'private' | 'direct';
    spoilerText?: string;
    mediaIds?: string[];
  }
): Promise<{ success: boolean; id?: string; scheduledAt?: string; error?: string }> {
  try {
    const base = normalizeInstanceUrl(instanceUrl);
    const when = new Date(options.scheduledAt);
    if (isNaN(when.getTime())) {
      return { success: false, error: 'Fecha de programación inválida' };
    }
    // Mastodon rechaza scheduled_at a menos de 5 minutos en el futuro.
    if (when.getTime() < Date.now() + 5 * 60 * 1000) {
      return { success: false, error: 'La fecha de programación debe ser al menos 5 minutos en el futuro' };
    }
    const body: Record<string, any> = {
      status: content,
      visibility: options.visibility || 'public',
      scheduled_at: when.toISOString(),
    };
    if (options.spoilerText) body.spoiler_text = options.spoilerText;
    if (options.mediaIds?.length) body.media_ids = options.mediaIds;
    const res = await fetch(`${base}/api/v1/statuses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    // Mastodon devuelve un ScheduledStatus: {id, scheduled_at, params}.
    if (!data.id || !data.scheduled_at) {
      return { success: false, error: 'Mastodon no devolvió el scheduled status' };
    }
    return { success: true, id: String(data.id), scheduledAt: String(data.scheduled_at) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary List native scheduled statuses on the instance (CW-114).
 * @param accessToken - Access token.
 * @param instanceUrl - Instance base URL.
 * @returns Scheduled items with id, date and text, or error.
 */
export async function listMastodonScheduledStatuses(
  accessToken: string,
  instanceUrl: string
): Promise<{ success: boolean; items?: { id: string; scheduledAt: string; text: string }[]; error?: string }> {
  try {
    const base = normalizeInstanceUrl(instanceUrl);
    const res = await fetch(`${base}/api/v1/scheduled_statuses`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    const items = (Array.isArray(data) ? data : []).map((s: any) => ({
      id: String(s.id || ''),
      scheduledAt: String(s.scheduled_at || ''),
      text: String(s.params?.text || s.params?.status || ''),
    }));
    return { success: true, items };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function fetchMastodonStatusMetrics(
  accessToken: string,
  instanceUrl: string,
  statusId: string
): Promise<MastodonStatusMetrics> {  try {
    const base = normalizeInstanceUrl(instanceUrl);
    const res = await fetch(`${base}/api/v1/statuses/${encodeURIComponent(statusId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return {
      success: true,
      favourites: Number(data.favourites_count) || 0,
      reblogs: Number(data.reblogs_count) || 0,
      replies: Number(data.replies_count) || 0,
      raw: data,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function testMastodonConnection(account: {
  access_token: string;
  instance_url: string;
}): Promise<{ success: boolean; message: string; error?: string }> {
  if (!config.mastodon.enabled) {
    return { success: false, message: 'Conector Mastodon deshabilitado', error: 'MASTODON_ENABLED=false' };
  }

  try {
    const user = await getMastodonAccount(account.access_token, account.instance_url);
    if (!user.success) {
      return { success: false, message: 'No se pudo leer la cuenta de Mastodon', error: user.error };
    }
    return { success: true, message: `Conexión OK · @${user.user?.acct || user.user?.username || 'cuenta'}` };
  } catch (err: any) {
    return { success: false, message: 'Error de conexión con Mastodon', error: err.message };
  }
}

function formatApiError(data: any, status: number): string {
  if (data?.error_description) return `Mastodon API error ${status}: ${data.error_description}`;
  if (data?.error) return `Mastodon API error ${status}: ${typeof data.error === 'string' ? data.error : JSON.stringify(data.error)}`;
  if (data?.details) return `Mastodon API error ${status}: ${typeof data.details === 'string' ? data.details : JSON.stringify(data.details)}`;
  return `Mastodon API error ${status}`;
}
