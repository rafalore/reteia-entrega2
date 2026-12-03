import { config } from './config';
import { logger } from './logger';
import { getFeatureOverride } from './db';

const THREADS_OAUTH_BASE = 'https://www.threads.net/oauth_authorize';
const THREADS_TOKEN_URL = 'https://graph.threads.net/oauth/access_token';
const THREADS_API_BASE = 'https://graph.threads.net/v1.0';

const DEFAULT_SCOPES = 'threads_basic,threads_content_publish';

// CW-117: toggles DEFAULT_OFF para cross-post a Instagram, polls y carruseles.
export function isThreadsCrosspostInstagramEnabled(): boolean {
  return getFeatureOverride('threads_crosspost_instagram') === true;
}

export function isThreadsPollsEnabled(): boolean {
  return getFeatureOverride('threads_polls') === true;
}

export function isThreadsCarouselsEnabled(): boolean {
  return getFeatureOverride('threads_carousels') === true;
}

export interface ThreadsUser {
  id: string;
  username: string;
  threads_profile_picture_url?: string;
  threads_biography?: string;
}

export interface ThreadsPublishResult {
  success: boolean;
  id?: string;
  url?: string;
  error?: string;
}

export interface ThreadsInsightsResult {
  success: boolean;
  likes?: number;
  replies?: number;
  quotes?: number;
  reposts?: number;
  views?: number;
  raw?: any;
  error?: string;
}

export function getThreadsAuthUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.threads.clientId,
    redirect_uri: config.threads.redirectUri,
    scope: config.threads.scope || DEFAULT_SCOPES,
    state,
  });
  return `${THREADS_OAUTH_BASE}?${params.toString()}`;
}

export async function exchangeThreadsCode(code: string): Promise<{
  success: boolean;
  accessToken?: string;
  expiresIn?: number;
  scopes?: string;
  error?: string;
}> {
  try {
    if (!config.threads.clientId || !config.threads.clientSecret) {
      return { success: false, error: 'Credenciales de Threads no configuradas' };
    }
    const res = await fetch(THREADS_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.threads.redirectUri,
        client_id: config.threads.clientId,
        client_secret: config.threads.clientSecret,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error_message || data.error || `HTTP ${res.status}` };
    }
    return {
      success: true,
      accessToken: data.access_token,
      expiresIn: data.expires_in,
      scopes: data.scope,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function getThreadsUser(accessToken: string): Promise<{
  success: boolean;
  user?: ThreadsUser;
  error?: string;
}> {
  try {
    const res = await fetch(`${THREADS_API_BASE}/me?fields=id,username,threads_profile_picture_url,threads_biography`, {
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
        threads_profile_picture_url: data.threads_profile_picture_url,
        threads_biography: data.threads_biography,
      },
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

async function createThreadsContainer(
  accessToken: string,
  userId: string,
  mediaType: 'TEXT' | 'IMAGE' | 'VIDEO' | 'CAROUSEL',
  content: string,
  mediaUrl?: string,
  extraFields?: Record<string, any>
): Promise<{ success: boolean; creationId?: string; error?: string }> {
  try {
    const body: Record<string, any> = { media_type: mediaType };
    if (mediaType === 'TEXT') {
      body.text = content;
    } else if (mediaType === 'CAROUSEL') {
      if (content) body.text = content;
    } else {
      if (!mediaUrl) {
        return { success: false, error: `Se requiere una URL pública de ${mediaType.toLowerCase()} para Threads` };
      }
      body.url = mediaUrl;
      if (content) body.text = content;
    }
    if (extraFields) Object.assign(body, extraFields);

    const res = await fetch(`${THREADS_API_BASE}/${userId}/threads`, {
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
    if (!data.id) {
      return { success: false, error: 'Threads no devolvió ID de container' };
    }
    return { success: true, creationId: String(data.id) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

async function publishThreadsContainer(
  accessToken: string,
  userId: string,
  creationId: string
): Promise<{ success: boolean; mediaId?: string; error?: string }> {
  try {
    const res = await fetch(`${THREADS_API_BASE}/${userId}/threads_publish`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ creation_id: creationId }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    if (!data.id) {
      return { success: false, error: 'Threads no devolvió ID de publicación' };
    }
    return { success: true, mediaId: String(data.id) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function publishThreadsPost(
  accessToken: string,
  threadsUserId: string,
  content: string,
  options: { imageUrl?: string; videoUrl?: string; crosspostToInstagram?: boolean; pollOptions?: string[] } = {}
): Promise<ThreadsPublishResult> {
  try {
    let mediaType: 'TEXT' | 'IMAGE' | 'VIDEO' = 'TEXT';
    let mediaUrl: string | undefined;
    if (options.videoUrl !== undefined) {
      mediaType = 'VIDEO';
      mediaUrl = options.videoUrl.trim();
      if (!mediaUrl) {
        return { success: false, error: 'Se requiere una URL pública de video para Threads' };
      }
    } else if (options.imageUrl !== undefined) {
      mediaType = 'IMAGE';
      mediaUrl = options.imageUrl.trim();
      if (!mediaUrl) {
        return { success: false, error: 'Se requiere una URL pública de imagen para Threads' };
      }
    }

    const extra: Record<string, any> = {};
    if (options.crosspostToInstagram) {
      if (!isThreadsCrosspostInstagramEnabled()) {
        return { success: false, error: 'Activalo desde Módulos → Redes: "Cross-post a Instagram desde Threads".' };
      }
      extra.is_feed_add = true;
    }
    if (options.pollOptions !== undefined) {
      if (!isThreadsPollsEnabled()) {
        return { success: false, error: 'Activalo desde Módulos → Redes: "Encuestas (polls) en Threads".' };
      }
      const pollOptions = options.pollOptions.map(o => String(o || '').trim()).filter(Boolean);
      if (pollOptions.length < 2 || pollOptions.length > 4) {
        return { success: false, error: 'Las encuestas de Threads requieren entre 2 y 4 opciones' };
      }
      if (mediaType !== 'TEXT') {
        return { success: false, error: 'Las encuestas de Threads solo se permiten en hilos de texto' };
      }
      extra.poll = pollOptions.map(text => ({ text }));
    }

    const container = await createThreadsContainer(accessToken, threadsUserId, mediaType, content, mediaUrl, extra);
    if (!container.success) {
      return { success: false, error: container.error };
    }

    const published = await publishThreadsContainer(accessToken, threadsUserId, container.creationId!);
    if (!published.success) {
      return { success: false, error: published.error };
    }

    return {
      success: true,
      id: published.mediaId,
      url: `https://www.threads.net/@${threadsUserId}`,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Publish a carousel (2-10 images) to Threads (CW-117).
 * Requires the `threads_carousels` toggle: child IMAGE containers are created
 * with is_carousel_item, then a CAROUSEL parent container with their ids.
 * @param accessToken - Valid Threads access token.
 * @param threadsUserId - Threads user id.
 * @param items - Carousel items with public image URLs and optional captions.
 * @param content - Text of the parent post.
 * @param options - crosspostToInstagram also publishes the carousel to IG feed.
 * @returns Standard publish result.
 */
export async function publishThreadsCarousel(
  accessToken: string,
  threadsUserId: string,
  items: { imageUrl: string; text?: string }[],
  content: string,
  options: { crosspostToInstagram?: boolean } = {}
): Promise<ThreadsPublishResult> {
  try {
    if (!isThreadsCarouselsEnabled()) {
      return { success: false, error: 'Activalo desde Módulos → Redes: "Carruseles en Threads".' };
    }
    const clean = (items || []).map(i => ({ imageUrl: String(i.imageUrl || '').trim(), text: i.text }));
    if (clean.length < 2 || clean.length > 10) {
      return { success: false, error: 'Los carruseles de Threads requieren entre 2 y 10 imágenes' };
    }
    if (clean.some(i => !i.imageUrl)) {
      return { success: false, error: 'Se requiere una URL pública de imagen para cada ítem del carrusel' };
    }
    const extra: Record<string, any> = {};
    if (options.crosspostToInstagram) {
      if (!isThreadsCrosspostInstagramEnabled()) {
        return { success: false, error: 'Activalo desde Módulos → Redes: "Cross-post a Instagram desde Threads".' };
      }
      extra.is_feed_add = true;
    }

    const childIds: string[] = [];
    for (const item of clean) {
      const child = await createThreadsContainer(accessToken, threadsUserId, 'IMAGE', item.text || '', item.imageUrl, { is_carousel_item: true });
      if (!child.success) return { success: false, error: child.error };
      childIds.push(child.creationId!);
    }

    const parent = await createThreadsContainer(accessToken, threadsUserId, 'CAROUSEL', content, undefined, {
      children: childIds.join(','),
      ...extra,
    });
    if (!parent.success) return { success: false, error: parent.error };

    const published = await publishThreadsContainer(accessToken, threadsUserId, parent.creationId!);
    if (!published.success) return { success: false, error: published.error };

    return {
      success: true,
      id: published.mediaId,
      url: `https://www.threads.net/@${threadsUserId}`,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function fetchThreadsInsights(
  accessToken: string,
  mediaId: string
): Promise<ThreadsInsightsResult> {
  try {
    const res = await fetch(`${THREADS_API_BASE}/${mediaId}/insights?metric=likes,replies,quotes,reposts,views`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }

    const metrics: Record<string, number> = {};
    for (const item of data.data || []) {
      const values = item.values || [];
      const value = values.length ? Number(values[0].value) || 0 : 0;
      metrics[item.name] = value;
    }

    return {
      success: true,
      likes: metrics.likes,
      replies: metrics.replies,
      quotes: metrics.quotes,
      reposts: metrics.reposts,
      views: metrics.views,
      raw: data,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function testThreadsConnection(account: {
  access_token: string;
  threads_id?: string | null;
}): Promise<{ success: boolean; message: string; error?: string }> {
  if (!config.threads.clientId || !config.threads.clientSecret) {
    return { success: false, message: 'App no configurada', error: 'Faltan THREADS_CLIENT_ID / THREADS_CLIENT_SECRET' };
  }

  try {
    const user = await getThreadsUser(account.access_token);
    if (!user.success) {
      return { success: false, message: 'No se pudo leer el perfil de Threads', error: user.error };
    }
    return { success: true, message: `Conexión OK · @${user.user?.username || account.threads_id || 'cuenta'}` };
  } catch (err: any) {
    return { success: false, message: 'Error de conexión con Threads', error: err.message };
  }
}

function formatApiError(data: any, status: number): string {
  if (data?.error?.message) return `Threads API error ${status}: ${data.error.message}`;
  if (data?.error_description) return `Threads API error ${status}: ${data.error_description}`;
  if (data?.error) return `Threads API error ${status}: ${typeof data.error === 'string' ? data.error : JSON.stringify(data.error)}`;
  return `Threads API error ${status}`;
}
