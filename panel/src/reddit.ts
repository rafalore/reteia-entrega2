/*
 * reddit.ts - Reddit social connector for the Reteia panel.
 *
 * Implements the installed-app OAuth 2.0 flow (client_id in the URL, no
 * client_secret for token exchange), identity verification, publishing to
 * subreddits or user profiles, and inbox fetching. All user-facing strings
 * are rendered by the caller; this module only returns structured results.
 *
 * Related files:
 *   - panel/src/config.ts             Reddit OAuth defaults.
 *   - panel/src/db.ts                 RedditAccount persistence helpers.
 *   - panel/src/reddit-routes.ts      HTTP routes that call these functions.
 */

import { config } from './config';
import { logger } from './logger';
import { getFeatureOverride } from './db';
import { createHmac, timingSafeEqual } from 'crypto';

const REDDIT_OAUTH_BASE = 'https://www.reddit.com/api/v1';
const REDDIT_API_BASE = 'https://oauth.reddit.com';

// CW-119: toggle DEFAULT_OFF para la modalidad Devvit (opt-in; la app
// clásica OAuth sigue siendo el default por Responsible Builder Policy).
export function isRedditDevvitEnabled(): boolean {
  return getFeatureOverride('reddit_devvit_runtime') === true;
}

/**
 * Devvit trigger events accepted by the panel's runtime scaffolding (CW-119).
 * Mirrors the events available to a Devvit app running on Reddit's infra.
 */
export const DEVVIT_TRIGGER_EVENTS = [
  'PostSubmit',
  'CommentSubmit',
  'PostDelete',
  'CommentDelete',
  'PostEdit',
  'CommentEdit',
  'AppInstall',
  'AppUpgrade',
] as const;

export type DevvitTriggerEvent = (typeof DEVVIT_TRIGGER_EVENTS)[number];

export interface DevvitTriggerSpec {
  name: string;
  event: DevvitTriggerEvent;
  executor: string;
}

export interface DevvitScheduledJob {
  name: string;
  cron: string;
  executor: string;
}

export interface DevvitWebhookPayload {
  type: string;
  data?: Record<string, any>;
}

/**
 * @summary Register a Devvit trigger spec (CW-119).
 *
 * Devvit apps run on Reddit's infrastructure; the panel cannot install
 * triggers remotely, so this validates and normalizes the spec that the
 * Devvit app (generated separately) consumes via `Devvit.addTrigger`.
 */
export function registerDevvitTrigger(spec: {
  name?: string;
  event: string;
  executor: string;
}): { success: boolean; trigger?: DevvitTriggerSpec; error?: string } {
  if (!isRedditDevvitEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Runtime Devvit para Reddit".' };
  }
  const event = String(spec?.event || '') as DevvitTriggerEvent;
  if (!DEVVIT_TRIGGER_EVENTS.includes(event)) {
    return { success: false, error: `Evento Devvit no soportado: ${event || '(vacío)'}` };
  }
  const executor = String(spec?.executor || '').trim();
  if (!executor) {
    return { success: false, error: 'El trigger Devvit requiere un executor (handler)' };
  }
  return {
    success: true,
    trigger: { name: String(spec?.name || '').trim() || `${event}Trigger`, event, executor },
  };
}

/**
 * @summary Validate a Devvit scheduled job (cron + executor) (CW-119).
 *
 * Devvit runs scheduled jobs on its own scheduler; the panel only validates
 * and packages the job descriptor for the Devvit app to register.
 */
export function scheduleDevvitJob(
  name: string,
  cronExpression: string,
  executor: string
): { success: boolean; job?: DevvitScheduledJob; error?: string } {
  if (!isRedditDevvitEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Runtime Devvit para Reddit".' };
  }
  const jobName = String(name || '').trim();
  if (!jobName) {
    return { success: false, error: 'El job programado de Devvit requiere un nombre' };
  }
  const cron = String(cronExpression || '').trim();
  const fields = cron.split(/\s+/);
  if (fields.length !== 5 || fields.some(f => !f)) {
    return { success: false, error: 'El cron de Devvit debe tener 5 campos (minuto hora día mes día-de-semana)' };
  }
  const handler = String(executor || '').trim();
  if (!handler) {
    return { success: false, error: 'El job programado de Devvit requiere un executor (handler)' };
  }
  return { success: true, job: { name: jobName, cron, executor: handler } };
}

/**
 * @summary Verify the HMAC-SHA256 signature of an incoming Devvit webhook (CW-119).
 *
 * @param rawBody - Raw request body as received.
 * @param signature - Value of the `X-Devvit-Signature` header (hex).
 * @param secret - Shared secret configured in the Devvit app.
 */
export function verifyDevvitWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string
): { success: boolean; valid: boolean; error?: string } {
  if (!isRedditDevvitEnabled()) {
    return { success: false, valid: false, error: 'Activalo desde Módulos → Redes: "Runtime Devvit para Reddit".' };
  }
  if (!secret) {
    return { success: false, valid: false, error: 'Falta el secreto del webhook Devvit' };
  }
  const expected = createHmac('sha256', secret).update(String(rawBody)).digest('hex');
  const provided = String(signature || '').replace(/^sha256=/, '').trim();
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  const valid = a.length === b.length && timingSafeEqual(a, b);
  return { success: true, valid };
}

/**
 * @summary Parse and allowlist-filter an incoming Devvit webhook payload (CW-119).
 *
 * @param rawBody - Raw request body (JSON string).
 * @param allowedTypes - Explicit allowlist of accepted `type` values.
 */
export function parseDevvitWebhook(
  rawBody: string,
  allowedTypes: string[]
): { success: boolean; payload?: DevvitWebhookPayload; error?: string } {
  if (!isRedditDevvitEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Runtime Devvit para Reddit".' };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(String(rawBody));
  } catch {
    return { success: false, error: 'El webhook Devvit no era JSON válido' };
  }
  const type = String(parsed?.type || '');
  const allowlist = Array.isArray(allowedTypes) ? allowedTypes.map(String) : [];
  if (!type || !allowlist.includes(type)) {
    return { success: false, error: `Tipo de webhook Devvit rechazado por allowlist: ${type || '(vacío)'}` };
  }
  return { success: true, payload: { type, data: parsed?.data } };
}

/**
 * @summary Build the descriptor of an interactive (Blocks) post for Devvit (CW-119).
 *
 * The Devvit app renders the actual Blocks UI on Reddit; the panel packages
 * the post descriptor (title + description payload) for the app to submit.
 */
export function buildDevvitInteractivePost(options: {
  title: string;
  description?: string;
}): { success: boolean; post?: { kind: 'devvit_blocks'; title: string; description: string }; error?: string } {
  if (!isRedditDevvitEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Runtime Devvit para Reddit".' };
  }
  const title = String(options?.title || '').trim();
  if (!title) {
    return { success: false, error: 'El post interactivo de Devvit requiere un título' };
  }
  return {
    success: true,
    post: {
      kind: 'devvit_blocks',
      title,
      description: String(options?.description || '').trim(),
    },
  };
}

/**
 * Reddit API user identity shape returned by /api/v1/me.
 */
export interface RedditUser {
  id: string;
  name: string;
  username: string;
  icon_img?: string;
  url?: string;
}

/**
 * Result of a publish operation to Reddit.
 */
export interface RedditPublishResult {
  success: boolean;
  id?: string;
  url?: string;
  error?: string;
}

/**
 * Normalized Reddit inbox item.
 */
export interface RedditInboxItem {
  id: string;
  kind: string;
  author: string;
  subject: string;
  body: string;
  createdUtc: number;
  url?: string;
}

/**
 * Inbox fetch result.
 */
export interface RedditInboxResult {
  success: boolean;
  items?: RedditInboxItem[];
  error?: string;
}

/**
 * Build a Basic Authorization header for the installed-app flow.
 * Reddit requires the client_id as the username and an empty password.
 */
function basicAuthHeader(clientId: string): string {
  return `Basic ${Buffer.from(`${clientId}:`, 'utf8').toString('base64')}`;
}

/**
 * Default headers required by Reddit for all OAuth API calls.
 */
function redditHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    'User-Agent': config.reddit.userAgent,
    Accept: 'application/json',
  };
}

/**
 * Format a Reddit API error into a single readable string.
 */
export function formatRedditApiError(data: any, status: number): string {
  if (data?.message && typeof data.message === 'string') {
    return `Reddit API error ${status}: ${data.message}`;
  }
  if (data?.error && typeof data.error === 'string') {
    return `Reddit API error ${status}: ${data.error}`;
  }
  if (data?.reason && typeof data.reason === 'string') {
    return `Reddit API error ${status}: ${data.reason}`;
  }
  return `Reddit API error ${status}`;
}

/**
 * Build the Reddit OAuth authorization URL for the installed-app flow.
 */
export function getRedditAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.reddit.clientId,
    response_type: 'code',
    state,
    redirect_uri: config.reddit.redirectUri,
    duration: 'permanent',
    scope: config.reddit.scope,
  });
  return `${REDDIT_OAUTH_BASE}/authorize?${params.toString()}`;
}

/**
 * Exchange an OAuth authorization code for access/refresh tokens.
 */
export async function exchangeRedditCode(
  code: string
): Promise<{ success: boolean; accessToken?: string; refreshToken?: string; expiresAt?: string; scopes?: string; error?: string }> {
  try {
    const res = await fetch(`${REDDIT_OAUTH_BASE}/access_token`, {
      method: 'POST',
      headers: {
        Authorization: basicAuthHeader(config.reddit.clientId),
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': config.reddit.userAgent,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.reddit.redirectUri,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatRedditApiError(data, res.status) };
    }
    const expiresAt = data.expires_in
      ? new Date(Date.now() + Number(data.expires_in) * 1000).toISOString()
      : undefined;
    return {
      success: true,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt,
      scopes: data.scope,
    };
  } catch (err: any) {
    logger.warn('[reddit] exchangeRedditCode error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Refresh an access token using a refresh token.
 */
export async function refreshRedditToken(
  refreshToken: string
): Promise<{ success: boolean; accessToken?: string; refreshToken?: string; expiresAt?: string; scopes?: string; error?: string }> {
  try {
    const res = await fetch(`${REDDIT_OAUTH_BASE}/access_token`, {
      method: 'POST',
      headers: {
        Authorization: basicAuthHeader(config.reddit.clientId),
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': config.reddit.userAgent,
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatRedditApiError(data, res.status) };
    }
    const expiresAt = data.expires_in
      ? new Date(Date.now() + Number(data.expires_in) * 1000).toISOString()
      : undefined;
    return {
      success: true,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt,
      scopes: data.scope,
    };
  } catch (err: any) {
    logger.warn('[reddit] refreshRedditToken error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Fetch the authenticated Reddit user's identity.
 */
export async function getRedditIdentity(
  accessToken: string
): Promise<{ success: boolean; user?: RedditUser; error?: string }> {
  try {
    const res = await fetch(`${REDDIT_API_BASE}/api/v1/me`, {
      headers: redditHeaders(accessToken),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatRedditApiError(data, res.status) };
    }
    const username = String(data.name || '');
    return {
      success: true,
      user: {
        id: String(data.id || ''),
        name: username,
        username,
        icon_img: data.icon_img,
        url: data.subreddit?.url ? `https://www.reddit.com${data.subreddit.url}` : undefined,
      },
    };
  } catch (err: any) {
    logger.warn('[reddit] getRedditIdentity error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Publish a post to a subreddit or user profile.
 *
 * Supported kinds:
 *   - 'self': text post (requires text)
 *   - 'link': link post (requires url)
 *   - 'image' | 'video': media post (requires url)
 *
 * To post to a user profile use `sr: 'u_<username>'`.
 */
export async function publishRedditPost(
  accessToken: string,
  options: {
    sr: string;
    title: string;
    kind: 'self' | 'link' | 'image' | 'video';
    text?: string;
    url?: string;
    nsfw?: boolean;
    spoiler?: boolean;
  }
): Promise<RedditPublishResult> {
  try {
    const body = new URLSearchParams({
      sr: options.sr,
      title: options.title,
      kind: options.kind,
    });
    if (options.text) body.set('text', options.text);
    if (options.url) body.set('url', options.url);
    if (options.nsfw) body.set('nsfw', 'true');
    if (options.spoiler) body.set('spoiler', 'true');

    const res = await fetch(`${REDDIT_API_BASE}/api/submit`, {
      method: 'POST',
      headers: {
        ...redditHeaders(accessToken),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatRedditApiError(data, res.status) };
    }
    const postId = data.json?.data?.id ? `t3_${data.json.data.id}` : undefined;
    const url = data.json?.data?.url ? String(data.json.data.url) : undefined;
    return { success: true, id: postId, url };
  } catch (err: any) {
    logger.warn('[reddit] publishRedditPost error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Fetch the authenticated user's inbox.
 */
export async function fetchRedditInbox(
  accessToken: string,
  options: { filter?: 'inbox' | 'unread' | 'sent'; limit?: number } = {}
): Promise<RedditInboxResult> {
  try {
    const filter = options.filter || 'inbox';
    const limit = options.limit || 25;
    const res = await fetch(`${REDDIT_API_BASE}/message/${filter}.json?limit=${limit}`, {
      headers: redditHeaders(accessToken),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatRedditApiError(data, res.status) };
    }
    const children = data.data?.children || [];
    const items: RedditInboxItem[] = children.map((child: any) => {
      const d = child.data || {};
      return {
        id: String(d.name || child.kind || ''),
        kind: String(child.kind || ''),
        author: String(d.author || ''),
        subject: String(d.subject || ''),
        body: String(d.body || ''),
        createdUtc: Number(d.created_utc) || 0,
        url: d.context ? `https://www.reddit.com${d.context}` : undefined,
      };
    });
    return { success: true, items };
  } catch (err: any) {
    logger.warn('[reddit] fetchRedditInbox error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Verify that a persisted Reddit account can still reach the API.
 */
export async function testRedditConnection(account: {
  access_token: string;
}): Promise<{ success: boolean; message: string; error?: string }> {
  if (!config.reddit.enabled) {
    return { success: false, message: 'Conector Reddit deshabilitado', error: 'REDDIT_ENABLED=false' };
  }

  try {
    const identity = await getRedditIdentity(account.access_token);
    if (!identity.success) {
      return { success: false, message: 'No se pudo leer la cuenta de Reddit', error: identity.error };
    }
    return {
      success: true,
      message: `Conexión OK · /u/${identity.user?.username || 'cuenta'}`,
    };
  } catch (err: any) {
    logger.warn('[reddit] testRedditConnection error:', err.message);
    return { success: false, message: 'Error de conexión con Reddit', error: err.message };
  }
}
