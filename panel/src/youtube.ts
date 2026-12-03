import { config } from './config';
import { logger } from './logger';
import { db, getFeatureOverride } from './db';
import { readFileSync, statSync } from 'fs';

const GOOGLE_OAUTH_BASE = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YOUTUBE_UPLOAD_BASE = 'https://www.googleapis.com/upload/youtube/v3';
const YOUTUBE_ANALYTICS_BASE = 'https://youtubeanalytics.googleapis.com/v2';

/**
 * Cuota que consume cada llamada a `videos.insert` (upload) segun la
 * documentacion oficial de cuotas de YouTube Data API v3.
 */
export const YOUTUBE_QUOTA_VIDEOS_INSERT = 1600;

/** Porcentaje de cuota usada al que se emite la alerta diaria (una sola vez). */
export const YOUTUBE_QUOTA_ALERT_PCT = 80;

/** Maximo de video IDs por consulta batch de analytics (filtro de la API). */
export const YOUTUBE_BATCH_STATS_MAX_IDS = 200;

const DEFAULT_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube',
].join(' ');

export interface YouTubeChannel {
  id: string;
  title: string;
  description: string;
  thumbnails: Record<string, { url: string; width?: number; height?: number }>;
}

export interface YouTubeUploadResult {
  success: boolean;
  videoId?: string;
  url?: string;
  error?: string;
}

export interface YouTubeVideoMetadata {
  title: string;
  description: string;
  tags?: string[];
  categoryId?: string;
  privacyStatus?: 'public' | 'unlisted' | 'private';
  scheduledStartTime?: string;
  /**
   * Marca el video como generado por IA. El flag `containsSyntheticMedia` solo
   * se envia a YouTube cuando este campo es true Y el modulo
   * `youtube_synthetic_media` esta activo (toggle en Módulos, OFF por defecto).
   */
  generatedByAi?: boolean;
}

export interface YouTubeBatchVideoStats {
  videoId: string;
  views: number;
  estimatedMinutesWatched: number;
  likes: number;
  comments: number;
  shares: number;
}

export interface YouTubeBatchStatsResult {
  success: boolean;
  videos?: YouTubeBatchVideoStats[];
  error?: string;
}

export interface YouTubeQuotaStatus {
  /** Fecha (ISO, UTC) del dia que se esta midiendo. */
  day: string;
  used: number;
  limit: number;
  remaining: number;
  /** Porcentaje usado (0-100). */
  pct: number;
}

/**
 * @summary Estado del toggle de etiqueta de contenido sintético.
 * @returns true solo con un override ON explicito del modulo
 *   `youtube_synthetic_media` (DEFAULT_OFF: sin override queda apagado).
 */
export function isYouTubeSyntheticMediaEnabled(): boolean {
  return getFeatureOverride('youtube_synthetic_media') === true;
}

export interface YouTubeAnalyticsResult {
  success: boolean;
  views?: number;
  estimatedMinutesWatched?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  raw?: any;
  error?: string;
}

export function getYouTubeAuthUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.youtube.clientId,
    redirect_uri: config.youtube.redirectUri,
    state,
    scope: config.youtube.scope || DEFAULT_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
  });

  return `${GOOGLE_OAUTH_BASE}?${params.toString()}`;
}

export async function exchangeYouTubeCode(code: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  scopes?: string;
  error?: string;
}> {
  try {
    if (!config.youtube.clientId || !config.youtube.clientSecret) {
      return { success: false, error: 'Credenciales de YouTube no configuradas' };
    }
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.youtube.redirectUri,
        client_id: config.youtube.clientId,
        client_secret: config.youtube.clientSecret,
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

export async function refreshYouTubeToken(refreshToken: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  error?: string;
}> {
  try {
    if (!config.youtube.clientId || !config.youtube.clientSecret) {
      return { success: false, error: 'Credenciales de YouTube no configuradas' };
    }
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: config.youtube.clientId,
        client_secret: config.youtube.clientSecret,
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

export async function getYouTubeChannel(accessToken: string): Promise<{
  success: boolean;
  channel?: YouTubeChannel;
  error?: string;
}> {
  try {
    const res = await fetch(`${YOUTUBE_API_BASE}/channels?part=snippet&mine=true&maxResults=1`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    const item = (data.items || [])[0];
    if (!item) {
      return { success: false, error: 'No se encontró ningún canal de YouTube' };
    }
    return {
      success: true,
      channel: {
        id: item.id,
        title: item.snippet?.title || '',
        description: item.snippet?.description || '',
        thumbnails: item.snippet?.thumbnails || {},
      },
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function uploadYouTubeVideo(
  accessToken: string,
  filePath: string,
  metadata: YouTubeVideoMetadata
): Promise<YouTubeUploadResult> {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) {
      return { success: false, error: 'El archivo de video no existe' };
    }

    // Tracker de cuota: videos.insert consume 1600 unidades; si no alcanzan,
    // evitamos el gasto y avisamos con un error claro.
    const quota = getYouTubeQuotaStatus();
    if (quota.remaining < YOUTUBE_QUOTA_VIDEOS_INSERT) {
      return {
        success: false,
        error: `Cuota diaria de YouTube agotada: usaste ${quota.used} de ${quota.limit} unidades. Probá mañana o subí el tope con la variable YOUTUBE_DAILY_QUOTA_LIMIT.`,
      };
    }

    const snippet: Record<string, any> = {
      title: metadata.title || 'Video',
      description: metadata.description || '',
    };
    if (metadata.tags && metadata.tags.length) snippet.tags = metadata.tags.slice(0, 128);
    if (metadata.categoryId) snippet.categoryId = metadata.categoryId;

    const status: Record<string, any> = {
      privacyStatus: metadata.privacyStatus || 'private',
    };
    if (metadata.generatedByAi && isYouTubeSyntheticMediaEnabled()) {
      status.containsSyntheticMedia = true;
    }

    const body: Record<string, any> = { snippet, status };

    if (metadata.scheduledStartTime) {
      status.publishAt = metadata.scheduledStartTime;
      // Programación requiere que el video se suba como privado y luego se programe.
    }

    const initRes = await fetch(`${YOUTUBE_UPLOAD_BASE}/videos?uploadType=resumable&part=snippet,status,contentDetails`, {
      method: 'POST',
      headers: {
        ...authHeaders(accessToken),
        'X-Upload-Content-Length': String(stat.size),
      } as Record<string, string>,
      body: JSON.stringify(body),
    });

    // La cuota se consume al llamar a videos.insert, incluso si la subida falla.
    recordYouTubeQuota(YOUTUBE_QUOTA_VIDEOS_INSERT);

    if (!initRes.ok) {
      const data = await initRes.json().catch(() => ({}));
      return { success: false, error: formatApiError(data, initRes.status) };
    }

    const uploadUrl = initRes.headers.get('location');
    if (!uploadUrl) {
      return { success: false, error: 'YouTube no devolvió URL de upload resumable' };
    }

    const videoBuffer = readFileSync(filePath);
    const uploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'video/*',
        'Content-Length': String(stat.size),
      },
      body: videoBuffer,
    });

    const uploadData = await uploadRes.json().catch(() => ({}));
    if (!uploadRes.ok || uploadData.error) {
      return { success: false, error: formatApiError(uploadData, uploadRes.status) };
    }

    const videoId = uploadData.id;
    return {
      success: true,
      videoId,
      url: videoId ? `https://www.youtube.com/watch?v=${videoId}` : undefined,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function fetchYouTubeAnalytics(
  accessToken: string,
  videoId: string,
  startDate: string,
  endDate: string
): Promise<YouTubeAnalyticsResult> {
  try {
    const params = new URLSearchParams({
      ids: 'channel==MINE',
      startDate,
      endDate,
      metrics: 'views,estimatedMinutesWatched,likes,comments,shares',
      filters: `video==${videoId}`,
    });

    const res = await fetch(`${YOUTUBE_ANALYTICS_BASE}/reports?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }

    const headers: string[] = (data.columnHeaders || []).map((h: any) => h.name);
    const row = (data.rows || [])[0] || [];
    const get = (name: string) => {
      const idx = headers.indexOf(name);
      return idx >= 0 ? Number(row[idx]) || 0 : 0;
    };

    return {
      success: true,
      views: get('views'),
      estimatedMinutesWatched: get('estimatedMinutesWatched'),
      likes: get('likes'),
      comments: get('comments'),
      shares: get('shares'),
      raw: data,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Registra consumo de cuota diaria de YouTube Data API.
 * @param units - Unidades consumidas por la llamada (p. ej. 1600 por videos.insert).
 *
 * Al cruzar el 80% del tope configurado emite un logger.warn una sola vez
 * por dia. Falla silenciosa: un error de persistencia nunca rompe el flujo.
 */
export function recordYouTubeQuota(units: number): void {
  try {
    const day = new Date().toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO youtube_quota_usage (day, units) VALUES (?, ?)
       ON CONFLICT(day) DO UPDATE SET units = units + excluded.units`
    ).run(day, units);
    const status = getYouTubeQuotaStatus();
    if (status.pct >= YOUTUBE_QUOTA_ALERT_PCT) {
      const row = db.prepare('SELECT alerted FROM youtube_quota_usage WHERE day = ?').get(day) as { alerted: number } | undefined;
      if (row && !row.alerted) {
        logger.warn(
          `[youtube] Usaste ${status.pct}% de la cuota diaria de YouTube (${status.used}/${status.limit} unidades).`
        );
        db.prepare('UPDATE youtube_quota_usage SET alerted = 1 WHERE day = ?').run(day);
      }
    }
  } catch (err: any) {
    logger.warn(`[youtube] No se pudo registrar el uso de cuota: ${err?.message}`);
  }
}

/**
 * @summary Estado de la cuota diaria de YouTube Data API (videos.insert).
 * @returns Unidades usadas hoy, tope configurado y porcentaje consumido.
 *   Si la lectura falla devuelve cuota libre para no bloquear subidas.
 */
export function getYouTubeQuotaStatus(): YouTubeQuotaStatus {
  const day = new Date().toISOString().slice(0, 10);
  const limit = config.youtube.dailyQuotaLimit;
  try {
    const row = db.prepare('SELECT units FROM youtube_quota_usage WHERE day = ?').get(day) as { units: number } | undefined;
    const used = row?.units || 0;
    return { day, used, limit, remaining: Math.max(0, limit - used), pct: limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100 };
  } catch {
    return { day, used: 0, limit, remaining: limit, pct: 0 };
  }
}

/**
 * @summary Analytics batch de varios videos en una sola llamada.
 * @param accessToken - Token OAuth con scope youtube.readonly.
 * @param videoIds - IDs de video (hasta 200, separados por coma en el filtro).
 * @param startDate - Inicio del rango (YYYY-MM-DD).
 * @param endDate - Fin del rango (YYYY-MM-DD).
 * @returns Metricas por video (una fila por ID con datos en el rango).
 *
 * Usa YouTube Analytics API `reports` con `dimensions=video` y
 * `filters=video==id1,id2,...`: es la forma multi-video real de la API
 * (equivale al batch de stats del pedido; la Data API no tiene batch).
 */
export async function fetchYouTubeBatchStats(
  accessToken: string,
  videoIds: string[],
  startDate: string,
  endDate: string
): Promise<YouTubeBatchStatsResult> {
  try {
    const ids = videoIds.map(id => id.trim()).filter(Boolean).slice(0, YOUTUBE_BATCH_STATS_MAX_IDS);
    if (!ids.length) {
      return { success: false, error: 'Indicá al menos un Video ID para consultar' };
    }
    const params = new URLSearchParams({
      ids: 'channel==MINE',
      startDate,
      endDate,
      metrics: 'views,estimatedMinutesWatched,likes,comments,shares',
      dimensions: 'video',
      filters: `video==${ids.join(',')}`,
    });

    const res = await fetch(`${YOUTUBE_ANALYTICS_BASE}/reports?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }

    const headers: string[] = (data.columnHeaders || []).map((h: any) => h.name);
    const videoIdx = headers.indexOf('video');
    const videos: YouTubeBatchVideoStats[] = (data.rows || []).map((row: any[]) => {
      const get = (name: string) => {
        const idx = headers.indexOf(name);
        return idx >= 0 ? Number(row[idx]) || 0 : 0;
      };
      return {
        videoId: videoIdx >= 0 ? String(row[videoIdx]) : '',
        views: get('views'),
        estimatedMinutesWatched: get('estimatedMinutesWatched'),
        likes: get('likes'),
        comments: get('comments'),
        shares: get('shares'),
      };
    });

    return { success: true, videos };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function testYouTubeConnection(account: {
  access_token: string;
  refresh_token?: string | null;
  expires_at?: string | null;
}): Promise<{ success: boolean; message: string; error?: string }> {
  if (!config.youtube.clientId || !config.youtube.clientSecret) {
    return { success: false, message: 'App no configurada', error: 'Faltan YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET' };
  }

  let accessToken = account.access_token;
  try {
    const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
    const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
    if (needsRefresh && account.refresh_token) {
      const refresh = await refreshYouTubeToken(account.refresh_token);
      if (refresh.success && refresh.accessToken) {
        accessToken = refresh.accessToken;
      }
    }

    const channel = await getYouTubeChannel(accessToken);
    if (!channel.success) {
      return { success: false, message: 'No se pudo leer el canal', error: channel.error };
    }
    return { success: true, message: `Canal OK · ${channel.channel?.title || 'YouTube'}` };
  } catch (err: any) {
    return { success: false, message: 'Error de conexión con YouTube', error: err.message };
  }
}

function formatApiError(data: any, status: number): string {
  if (data?.error?.message) return `YouTube API error ${status}: ${data.error.message}`;
  if (data?.error_description) return `YouTube API error ${status}: ${data.error_description}`;
  if (data?.error) return `YouTube API error ${status}: ${typeof data.error === 'string' ? data.error : JSON.stringify(data.error)}`;
  return `YouTube API error ${status}`;
}
