import { assertAgentEnabled } from './agent-killswitch';
/**
 * twitch.ts - Twitch connector (EventSub + Clip API)
 *
 * Handles Twitch OAuth, channel information, stream status, EventSub
 * subscriptions, clip creation and chat-message publishing for the Reteia
 * social panel. All remote calls return a result object and never throw.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { config } from './config';
import { logger } from './logger';
import { getFeatureOverride, createSocialInboxItem, getSocialInboxItemById, updateSocialInboxItem } from './db';
import type { TwitchAccount } from './db';

const TWITCH_AUTH_BASE = 'https://id.twitch.tv/oauth2';
const TWITCH_API_BASE = 'https://api.twitch.tv/helix';

/**
 * Standard result shape returned by Twitch API helpers.
 */
export interface TwitchResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * OAuth token response from Twitch.
 */
export interface TwitchTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string[];
  token_type: string;
}

/**
 * Twitch user object returned by /helix/users.
 */
export interface TwitchUser {
  id: string;
  login: string;
  display_name: string;
  broadcaster_type: string;
  profile_image_url: string;
  email?: string;
}

/**
 * Twitch channel object returned by /helix/channels.
 */
export interface TwitchChannel {
  broadcaster_id: string;
  broadcaster_login: string;
  broadcaster_name: string;
  game_name: string;
  title: string;
  language: string;
  is_live?: boolean;
}

/**
 * Twitch stream object returned by /helix/streams.
 */
export interface TwitchStream {
  id: string;
  user_id: string;
  user_login: string;
  user_name: string;
  game_name: string;
  title: string;
  viewer_count: number;
  started_at: string;
  language: string;
  thumbnail_url: string;
}

/**
 * Twitch clip object returned by /helix/clips.
 */
export interface TwitchClip {
  id: string;
  url: string;
  embed_url: string;
  broadcaster_id: string;
  creator_id: string;
  title: string;
}

/**
 * Build the Twitch OAuth authorization URL.
 * @param state - CSRF/state token.
 * @param scopes - Space-separated scopes (defaults to config).
 * @returns Fully qualified Twitch authorization URL.
 */
export function getTwitchAuthUrl(
  state: string,
  scopes = config.twitch.scope,
  clientId = config.twitch.clientId,
  redirectUri = config.twitch.redirectUri
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes,
    state,
  });
  return `${TWITCH_AUTH_BASE}/authorize?${params.toString()}`;
}

/**
 * Exchange an OAuth authorization code for tokens.
 * @param code - Authorization code from Twitch callback.
 * @param clientId - Twitch application client id.
 * @param clientSecret - Twitch application client secret.
 * @param redirectUri - Registered redirect URI.
 * @returns Token response or error.
 */
export async function exchangeTwitchCode(
  code: string,
  clientId = config.twitch.clientId,
  clientSecret = config.twitch.clientSecret,
  redirectUri = config.twitch.redirectUri
): Promise<TwitchResult<TwitchTokenResponse>> {
  return tokenRequest({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
  });
}

/**
 * Refresh an OAuth access token using a refresh token.
 * @param refreshToken - Valid refresh token.
 * @param clientId - Twitch application client id.
 * @param clientSecret - Twitch application client secret.
 * @returns New token response or error.
 */
export async function refreshTwitchToken(
  refreshToken: string,
  clientId = config.twitch.clientId,
  clientSecret = config.twitch.clientSecret
): Promise<TwitchResult<TwitchTokenResponse>> {
  return tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  });
}

/**
 * Internal helper to call the Twitch OAuth token endpoint.
 */
async function tokenRequest(body: Record<string, string>): Promise<TwitchResult<TwitchTokenResponse>> {
  try {
    const res = await fetch(`${TWITCH_AUTH_BASE}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatTwitchError(data, res.status) };
    }
    return {
      success: true,
      data: {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_in: data.expires_in,
        scope: Array.isArray(data.scope) ? data.scope : String(data.scope || '').split(' '),
        token_type: data.token_type || 'bearer',
      },
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Resolve a Twitch user by login or access token.
 * @param accessToken - Valid user access token.
 * @param clientId - Twitch application client id.
 * @param login - Optional login to lookup (defaults to token owner).
 * @returns User profile or error.
 */
export async function getTwitchUser(
  accessToken: string,
  clientId = config.twitch.clientId,
  login?: string
): Promise<TwitchResult<TwitchUser>> {
  const qs = login ? `?login=${encodeURIComponent(login)}` : '';
  const result = await helixGet<TwitchUser[]>(`${TWITCH_API_BASE}/users${qs}`, accessToken, clientId);
  if (!result.success) return { success: false, error: result.error };
  const user = result.data?.[0];
  if (!user) return { success: false, error: 'Usuario de Twitch no encontrado' };
  return { success: true, data: user };
}

/**
 * Fetch broadcaster information from /helix/channels.
 * @param accessToken - Valid user access token.
 * @param clientId - Twitch application client id.
 * @param broadcasterId - Twitch broadcaster id.
 * @returns Channel info or error.
 */
export async function getTwitchChannelInfo(
  accessToken: string,
  clientId = config.twitch.clientId,
  broadcasterId?: string
): Promise<TwitchResult<TwitchChannel>> {
  const id = broadcasterId || config.twitch.botLogin;
  if (!id) return { success: false, error: 'Falta broadcaster_id de Twitch' };
  const result = await helixGet<TwitchChannel[]>(
    `${TWITCH_API_BASE}/channels?broadcaster_id=${encodeURIComponent(id)}`,
    accessToken,
    clientId
  );
  if (!result.success) return { success: false, error: result.error };
  const channel = result.data?.[0];
  if (!channel) return { success: false, error: 'Canal de Twitch no encontrado' };
  return { success: true, data: channel };
}

/**
 * Fetch current stream status for a broadcaster.
 * @param accessToken - Valid user access token.
 * @param clientId - Twitch application client id.
 * @param broadcasterId - Twitch broadcaster id.
 * @returns Stream info or error.
 */
export async function fetchTwitchStreamStatus(
  accessToken: string,
  clientId = config.twitch.clientId,
  broadcasterId?: string
): Promise<TwitchResult<TwitchStream | null>> {
  const id = broadcasterId || config.twitch.botLogin;
  if (!id) return { success: false, error: 'Falta broadcaster_id de Twitch' };
  const result = await helixGet<TwitchStream[]>(
    `${TWITCH_API_BASE}/streams?user_id=${encodeURIComponent(id)}`,
    accessToken,
    clientId
  );
  if (!result.success) return { success: false, error: result.error };
  return { success: true, data: result.data?.[0] || null };
}

/**
 * Create a clip for a live broadcaster.
 * @param accessToken - Valid user access token with channel:manage:clips.
 * @param clientId - Twitch application client id.
 * @param broadcasterId - Twitch broadcaster id.
 * @param hasDelay - Include a small delay before clip capture.
 * @returns Created clip or error.
 */
export async function createTwitchClip(
  accessToken: string,
  clientId = config.twitch.clientId,
  broadcasterId?: string,
  hasDelay = false
): Promise<TwitchResult<TwitchClip>> {
  const id = broadcasterId || config.twitch.botLogin;
  if (!id) return { success: false, error: 'Falta broadcaster_id de Twitch' };
  const result = await helixPost<TwitchClip[]>(
    `${TWITCH_API_BASE}/clips?broadcaster_id=${encodeURIComponent(id)}&has_delay=${hasDelay}`,
    accessToken,
    clientId
  );
  if (!result.success) return { success: false, error: result.error };
  const clip = result.data?.[0];
  if (!clip) return { success: false, error: 'Twitch no devolvió el clip' };
  return { success: true, data: clip };
}

/**
 * Send a chat message to a Twitch channel using the Helix chat messages API.
 * Falls back to a clip share link when chat:write permission is unavailable.
 * @param account - Linked Twitch account.
 * @param message - Message text to send.
 * @returns Result with sent flag or clip URL fallback.
 */
export async function publishToTwitch(
  account: Pick<TwitchAccount, 'access_token' | 'client_id' | 'broadcaster_id' | 'login' | 'scopes'>,
  message: string
): Promise<TwitchResult<{ sent?: boolean; clipUrl?: string }>> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  const accessToken = account.access_token;
  if (!accessToken) return { success: false, error: 'Cuenta de Twitch no autenticada' };

  const clientId = account.client_id || config.twitch.clientId;
  const broadcasterId = account.broadcaster_id || config.twitch.botLogin;
  if (!broadcasterId) return { success: false, error: 'Falta broadcaster_id de Twitch' };

  const scopes = String(account.scopes || '').split(' ');
  const canWriteChat = scopes.includes('chat:edit') || scopes.includes('chat:write');

  if (canWriteChat) {
    const sender = await getTwitchUser(accessToken, clientId, account.login || undefined);
    if (!sender.success) return { success: false, error: sender.error };

    const result = await helixPost(
      `${TWITCH_API_BASE}/chat/messages`,
      accessToken,
      clientId,
      {
        broadcaster_id: broadcasterId,
        sender_id: sender.data!.id,
        message: message.slice(0, 500),
      }
    );
    if (!result.success) {
      logger.warn('[Twitch] send chat message failed:', result.error);
      return { success: false, error: result.error };
    }
    return { success: true, data: { sent: true } };
  }

  // Fallback: create a clip and return its share URL.
  const clip = await createTwitchClip(accessToken, clientId, broadcasterId);
  if (!clip.success) return { success: false, error: clip.error };
  return { success: true, data: { clipUrl: clip.data!.url } };
}

/**
 * CW-116: Clip factory desde VOD con aprobación humana (HITL).
 *
 * Con el toggle `twitch_clip_factory` activo, las propuestas de clips generadas
 * desde los VODs del canal no se crean directo: se encolan como ítems `review`
 * pending en `social_inbox_items` y el clip solo se crea cuando una persona lo
 * aprueba desde el panel (`approveTwitchClip`). Con el toggle OFF el módulo no
 * opera y el comportamiento del conector es el histórico.
 */
export function isTwitchClipFactoryEnabled(): boolean {
  return getFeatureOverride('twitch_clip_factory') === true;
}

/**
 * A Twitch VOD (past broadcast) with a normalized duration in seconds.
 */
export interface TwitchVod {
  id: string;
  title: string;
  url: string;
  durationSec: number;
  created_at?: string;
  view_count?: number;
  raw?: any;
}

/**
 * Parse a Twitch duration ("1h30m10s", "45m", "90" seconds) into seconds.
 * @param d - Duration as returned by /helix/videos or a plain seconds number.
 * @returns Duration in whole seconds (0 when unknown).
 */
export function parseTwitchDuration(d: string | number | null | undefined): number {
  if (typeof d === 'number' && Number.isFinite(d)) return Math.max(0, Math.floor(d));
  const s = String(d || '').trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  let total = 0;
  const h = /(\d+)h/.exec(s);
  const m = /(\d+)m/.exec(s);
  const sec = /(\d+)s/.exec(s);
  if (h) total += parseInt(h[1], 10) * 3600;
  if (m) total += parseInt(m[1], 10) * 60;
  if (sec) total += parseInt(sec[1], 10);
  return total;
}

/**
 * List the archived VODs (past broadcasts) of a broadcaster.
 * @param accessToken - Valid user or app access token.
 * @param opts - Client id, broadcaster/user id and page size (max 100).
 * @returns VODs with normalized duration, or error.
 */
export async function listTwitchVods(
  accessToken: string,
  opts: { clientId?: string; userId?: string; limit?: number } = {}
): Promise<TwitchResult<TwitchVod[]>> {
  const id = opts.userId || config.twitch.botLogin;
  if (!id) return { success: false, error: 'Falta user_id/broadcaster_id de Twitch' };
  const params = new URLSearchParams({ user_id: id, type: 'archive' });
  if (opts.limit) params.set('first', String(Math.min(Math.max(1, opts.limit), 100)));
  const result = await helixGet<any[]>(`${TWITCH_API_BASE}/videos?${params.toString()}`, accessToken, opts.clientId || config.twitch.clientId);
  if (!result.success) return { success: false, error: result.error };
  const vods = (result.data || []).map((v: any) => ({
    id: String(v.id || ''),
    title: String(v.title || ''),
    url: String(v.url || ''),
    durationSec: parseTwitchDuration(v.duration),
    created_at: v.created_at ? String(v.created_at) : undefined,
    view_count: typeof v.view_count === 'number' ? v.view_count : undefined,
    raw: v,
  })).filter((v: TwitchVod) => v.id);
  return { success: true, data: vods };
}

/**
 * A proposed clip segment cut from a VOD, pending human approval.
 */
export interface TwitchClipProposal {
  vodId: string;
  vodTitle: string;
  startSec: number;
  endSec: number;
  title: string;
}

/**
 * Format seconds as a compact Twitch-style timestamp (12m30s, 1h02m).
 */
function formatClipTimestamp(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/**
 * Propose evenly-spaced clip segments from a VOD for the clip factory.
 * @param vod - VOD with a known duration.
 * @param opts - Proposal count (default 3) and clip length in seconds (default 60).
 * @returns Non-overlapping proposals inside a 5% margin, or empty when the VOD is too short.
 */
export function proposeTwitchVodClips(
  vod: TwitchVod,
  opts: { count?: number; clipDurationSec?: number } = {}
): TwitchClipProposal[] {
  const clipLen = Math.max(10, Math.floor(opts.clipDurationSec ?? 60));
  const count = Math.max(1, Math.floor(opts.count ?? 3));
  const duration = vod.durationSec || 0;
  if (duration < clipLen) return [];

  const proposals: TwitchClipProposal[] = [];
  if (duration < clipLen * count) {
    // VOD too short for all proposals: offer a single centered clip.
    const startSec = Math.max(0, Math.floor((duration - clipLen) / 2));
    proposals.push({
      vodId: vod.id,
      vodTitle: vod.title,
      startSec,
      endSec: Math.min(duration, startSec + clipLen),
      title: `${vod.title} · clip (${formatClipTimestamp(startSec)})`,
    });
    return proposals;
  }

  const margin = Math.floor(duration * 0.05);
  const usable = duration - margin * 2;
  const step = count > 1 ? Math.floor((usable - clipLen) / (count - 1)) : 0;
  for (let i = 0; i < count; i++) {
    const startSec = margin + i * step;
    proposals.push({
      vodId: vod.id,
      vodTitle: vod.title,
      startSec,
      endSec: Math.min(duration, startSec + clipLen),
      title: `${vod.title} · clip ${i + 1} (${formatClipTimestamp(startSec)})`,
    });
  }
  return proposals;
}

/**
 * HITL step 1: queue a clip proposal as a pending review item in the unified inbox.
 * The clip is NOT created here; a person must approve it with `approveTwitchClip`.
 * @param account - Linked Twitch account (id + tokens).
 * @param vod - Source VOD.
 * @param proposal - Proposed segment.
 * @returns The created review item id, or error.
 */
export async function requestTwitchClipApproval(
  account: Pick<TwitchAccount, 'id' | 'access_token' | 'client_id' | 'broadcaster_id'>,
  vod: TwitchVod,
  proposal: TwitchClipProposal
): Promise<TwitchResult<{ reviewItemId: number }>> {
  if (!isTwitchClipFactoryEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Clip factory desde VOD con aprobación (HITL)".' };
  }
  if (!account.access_token) return { success: false, error: 'Cuenta de Twitch no autenticada' };
  try {
    const item = createSocialInboxItem({
      channel: 'twitch',
      account_id: Number(account.id),
      external_item_id: `clip:${vod.id}:${proposal.startSec}`,
      item_type: 'review',
      status: 'pending',
      content: proposal.title,
      url: vod.url,
      author_name: null,
      author_handle: null,
      replied_with_publication_id: null,
      raw_json: JSON.stringify({ vod, proposal }),
      sentiment: null,
      sentiment_score: null,
      priority: null,
      suggested_reply: null,
    });
    logger.info(`[Twitch] Propuesta de clip del VOD ${vod.id} encolada para aprobación HITL (item #${item.id})`);
    return { success: true, data: { reviewItemId: item.id } };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * HITL step 2: a human approved the proposal — create the actual clip.
 * @param account - Linked Twitch account (tokens).
 * @param reviewItemId - Pending review item created by `requestTwitchClipApproval`.
 * @returns The created clip, or error.
 */
export async function approveTwitchClip(
  account: Pick<TwitchAccount, 'access_token' | 'client_id' | 'broadcaster_id'>,
  reviewItemId: number
): Promise<TwitchResult<TwitchClip>> {
  if (!isTwitchClipFactoryEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Clip factory desde VOD con aprobación (HITL)".' };
  }
  if (!account.access_token) return { success: false, error: 'Cuenta de Twitch no autenticada' };
  const item = getSocialInboxItemById(reviewItemId);
  if (!item || item.channel !== 'twitch' || item.item_type !== 'review') {
    return { success: false, error: 'Solicitud de clip no encontrada' };
  }
  if (item.status !== 'pending') {
    return { success: false, error: 'La solicitud ya fue procesada' };
  }
  const clip = await createTwitchClip(
    account.access_token,
    account.client_id ?? undefined,
    account.broadcaster_id ?? undefined
  );
  if (!clip.success) return { success: false, error: clip.error };
  updateSocialInboxItem(reviewItemId, { status: 'replied' });
  logger.info(`[Twitch] Clip aprobado creado para el item #${reviewItemId}: ${clip.data!.url}`);
  return { success: true, data: clip.data };
}

/**
 * Fetch current EventSub subscriptions.
 * @param accessToken - Valid user or app access token.
 * @param clientId - Twitch application client id.
 * @returns List of subscriptions or error.
 */
export async function fetchTwitchEventSubSubscriptions(
  accessToken: string,
  clientId = config.twitch.clientId
): Promise<TwitchResult<{ id: string; type: string; status: string; condition: Record<string, string> }[]>> {
  return helixGet(`${TWITCH_API_BASE}/eventsub/subscriptions`, accessToken, clientId);
}

/**
 * Subscribe to channel chat messages via EventSub.
 * @param accessToken - Valid user access token.
 * @param clientId - Twitch application client id.
 * @param broadcasterId - Twitch broadcaster id.
 * @param sessionId - EventSub WebSocket session id.
 * @returns Subscription or error.
 */
export async function subscribeTwitchChatMessages(
  accessToken: string,
  clientId = config.twitch.clientId,
  broadcasterId?: string,
  sessionId?: string
): Promise<TwitchResult<{ id: string; status: string }>> {
  const id = broadcasterId || config.twitch.botLogin;
  if (!id) return { success: false, error: 'Falta broadcaster_id de Twitch' };
  if (!sessionId) return { success: false, error: 'Falta session_id de EventSub' };

  return helixPost(`${TWITCH_API_BASE}/eventsub/subscriptions`, accessToken, clientId, {
    type: 'channel.chat.message',
    version: '1',
    condition: { broadcaster_user_id: id, user_id: id },
    transport: { method: 'websocket', session_id: sessionId },
  });
}

/**
 * Test whether a stored Twitch account can authenticate and read its channel.
 * @param account - Stored Twitch account.
 * @returns Connection test result.
 */
export async function testTwitchConnection(
  account: Pick<TwitchAccount, 'access_token' | 'client_id' | 'broadcaster_id' | 'login'>
): Promise<{ success: boolean; message: string; error?: string }> {
  const accessToken = account.access_token;
  if (!accessToken) return { success: false, message: 'Cuenta de Twitch no autenticada', error: 'MISSING_ACCESS_TOKEN' };

  const clientId = account.client_id || config.twitch.clientId;
  const user = await getTwitchUser(accessToken, clientId, account.login || undefined);
  if (!user.success) return { success: false, message: 'No se pudo leer la cuenta de Twitch', error: user.error };

  return {
    success: true,
    message: `Conexión OK · ${user.data!.display_name} (@${user.data!.login})`,
  };
}

/**
 * Internal helper for authenticated Helix GET requests.
 */
async function helixGet<T>(url: string, accessToken: string, clientId: string): Promise<TwitchResult<T>> {
  try {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Client-Id': clientId,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      return { success: false, error: formatTwitchError(data, res.status) };
    }
    return { success: true, data: data.data as T };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Internal helper for authenticated Helix POST requests.
 */
async function helixPost<T>(
  url: string,
  accessToken: string,
  clientId: string,
  body?: Record<string, any>
): Promise<TwitchResult<T>> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Client-Id': clientId,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      return { success: false, error: formatTwitchError(data, res.status) };
    }
    return { success: true, data: data.data as T };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Format a Twitch API error response into a human-readable string.
 */
export function formatTwitchError(data: any, status: number): string {
  if (data?.message) return `Twitch API error ${status}: ${data.message}`;
  if (data?.error_description) return `Twitch API error ${status}: ${data.error_description}`;
  if (data?.error) return `Twitch API error ${status}: ${typeof data.error === 'string' ? data.error : JSON.stringify(data.error)}`;
  return `Twitch API error ${status}`;
}
