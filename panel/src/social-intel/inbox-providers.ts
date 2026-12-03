/**
 * inbox-providers.ts - API-layer inbox fetchers for each social network.
 *
 * Every function here performs REAL HTTP calls against the network's official
 * API using the access tokens the panel already stores, and maps the response
 * to a neutral RawInboxEntry shape. No DB access happens in this module;
 * persistence and dedupe live in inbox-fetcher.ts (saveInboxItems).
 *
 * Platforms whose public API does NOT expose inbox/messages/comments with
 * the credentials the panel holds are NOT faked: they throw
 * InboxUnsupportedError with a human-readable explanation (Spanish, shown in
 * the UI via the fetch results), or the caller attaches a `note` explaining
 * which item types are covered and which are not available via API.
 *
 * Networks covered:
 * - Bluesky: app.bsky.notification.listNotifications (mentions/replies/quotes)
 * - X/Twitter: /2/users/me + /2/users/:id/mentions (mentions)
 * - Facebook Page: /{page}/posts comments + /{page}/conversations (DMs,
 *   requires pages_messaging; degrades gracefully when the permission is
 *   missing)
 * - Instagram: /{ig-user}/media comments (DMs are not available via API
 *   without Meta advanced approval)
 * - LinkedIn: Comments API on the account's recent publications (DMs need
 *   the Community Management product, not generally approved)
 * - Google Business: reviews via Google Reviews API (GBP has no messaging here)
 * - TikTok / Pinterest: NOT supported by their public APIs (no comments/DMs
 *   without special approval) -> InboxUnsupportedError.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { listLinkedInComments } from '../linkedin';
import { logger } from '../logger';

/**
 * RawInboxEntry - Neutral shape for one inbound item fetched from a network.
 */
export interface RawInboxEntry {
  externalItemId: string;
  itemType: 'comment' | 'mention' | 'dm' | 'review';
  authorName: string | null;
  authorHandle: string | null;
  content: string | null;
  url: string | null;
  rawJson: string | null;
}

/**
 * InboxUnsupportedError - Marker for "the API of this platform does not
 * expose inbox/messages with the credentials we have". Callers must surface
 * the message to the user instead of pretending an empty inbox.
 */
export class InboxUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InboxUnsupportedError';
  }
}

/**
 * Explanations (Spanish, user-facing) for item types a platform does not
 * expose via its available API. Used as `note` in the fetch results.
 */
export const INBOX_NOTES = {
  linkedin: 'LinkedIn no habilita mensajes privados por API sin el producto "Community Management" (aprobación de LinkedIn). Se traen solo comentarios de tus publicaciones recientes.',
  twitter: 'X no da acceso a mensajes privados por API en el plan estándar (requiere aprobación especial para DMs). Se traen solo menciones.',
  instagram: 'Los mensajes privados de Instagram no están disponibles por API sin aprobación avanzada de Meta. Se traen solo comentarios de tus publicaciones.',
  facebook: 'Los mensajes privados de la página requieren el permiso pages_messaging. Se traen comentarios y, si el permiso está concedido, también mensajes.',
  google_business: 'Google Business no expone mensajes privados en la API estándar. Se traen solo reseñas de la ubicación.',
  tiktok: 'TikTok no expone comentarios ni mensajes directos en su API pública: requiere aprobación especial del programa de la plataforma (Research/Display API con permisos adicionales). Hasta que TikTok lo apruebe, el inbox de TikTok no se puede integrar.',
  pinterest: 'Pinterest no expone inbox ni mensajes directos en su API v5: solo permite publicar pins, tableros y métricas. No hay forma de leer mensajes con las credenciales actuales.',
} as const;

const GRAPH_BASE = 'https://graph.facebook.com/v18.0';
const TWITTER_API_BASE = 'https://api.twitter.com/2';
// Google Reviews API: standalone ACTIVE API that Google kept under the
// mybusiness.googleapis.com/v4 host (unlike accounts/locations, which moved
// to the v1 Account Management / Business Information APIs).
const GOOGLE_REVIEWS_API_BASE = 'https://mybusiness.googleapis.com/v4';
const GOOGLE_BUSINESS_ACCOUNT = 'accounts/-';

function jsonResponse(res: Response): Promise<any> {
  return res.json().catch(() => ({}));
}

async function ensureOk(res: Response, platform: string): Promise<any> {
  const data = await jsonResponse(res);
  if (!res.ok || data?.error) {
    const detail = data?.error?.message || data?.message || data?.error || res.statusText;
    throw new Error(`${platform} respondió HTTP ${res.status}: ${detail}`);
  }
  return data;
}

function toEntry(partial: Omit<RawInboxEntry, 'rawJson'> & { raw?: any }): RawInboxEntry {
  return { ...partial, rawJson: partial.raw === undefined ? null : JSON.stringify(partial.raw) };
}

// ============================================================================
// Bluesky (AT Protocol)
// ============================================================================

export interface BlueskyInboxCredentials {
  accessToken: string;
  did: string | null;
  service: string;
}

/**
 * fetchBlueskyInboxEntries - Lists notifications of the authenticated user
 * and keeps mention/reply/quote reasons as inbox items.
 */
export async function fetchBlueskyInboxEntries(
  creds: BlueskyInboxCredentials,
  limit = 50,
): Promise<RawInboxEntry[]> {
  const service = (creds.service || 'https://bsky.social').replace(/\/$/, '');
  const res = await fetch(`${service}/xrpc/app.bsky.notification.listNotifications?limit=${limit}`, {
    headers: { Authorization: `Bearer ${creds.accessToken}` },
  });
  const data = await ensureOk(res, 'Bluesky');
  const notifications = Array.isArray(data.notifications) ? data.notifications : [];

  const entries: RawInboxEntry[] = [];
  for (const n of notifications) {
    if (!['mention', 'reply', 'quote'].includes(n.reason)) continue;
    if (!n.uri || typeof n.uri !== 'string') continue;
    const rkey = n.uri.split('/').pop();
    const authorDid = n.author?.did || null;
    entries.push(toEntry({
      externalItemId: `bsky_${n.uri}`,
      itemType: 'mention',
      authorName: n.author?.displayName || null,
      authorHandle: n.author?.handle || authorDid,
      content: n.record?.text || null,
      url: rkey && authorDid ? `https://bsky.app/profile/${authorDid}/post/${rkey}` : null,
      raw: n,
    }));
  }
  return entries;
}

// ============================================================================
// X / Twitter
// ============================================================================

/**
 * fetchTwitterMentionEntries - Fetches the authenticated user's id and then
 * its mentions timeline (requires tweet.read + users.read scopes).
 */
export async function fetchTwitterMentionEntries(accessToken: string, limit = 25): Promise<RawInboxEntry[]> {
  const meRes = await fetch(`${TWITTER_API_BASE}/users/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const me = await ensureOk(meRes, 'X/Twitter');
  const userId = me?.data?.id;
  if (!userId) throw new Error('X/Twitter no devolvió el id del usuario autenticado.');

  const url = `${TWITTER_API_BASE}/users/${userId}/mentions?max_results=${Math.min(limit, 100)}&tweet.fields=created_at&expansions=author_id&user.fields=username,name`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  const data = await ensureOk(res, 'X/Twitter');

  const usersById = new Map<string, any>();
  for (const u of data?.includes?.users || []) usersById.set(u.id, u);

  const tweets = Array.isArray(data?.data) ? data.data : [];
  return tweets.map((t: any) => {
    const author = usersById.get(t.author_id);
    const username = author?.username || null;
    return toEntry({
      externalItemId: `tw_${t.id}`,
      itemType: 'mention',
      authorName: author?.name || null,
      authorHandle: username,
      content: t.text || null,
      url: username ? `https://x.com/${username}/status/${t.id}` : null,
      raw: t,
    });
  });
}

// ============================================================================
// Facebook Page
// ============================================================================

/**
 * fetchFacebookPageCommentEntries - Comments on the page's recent posts
 * (requires pages_read_engagement with a page access token).
 */
export async function fetchFacebookPageCommentEntries(
  pageAccessToken: string,
  pageId: string,
  postLimit = 10,
): Promise<RawInboxEntry[]> {
  const fields = encodeURIComponent('id,message,created_time,comments{id,message,from{name,id},created_time}');
  const res = await fetch(`${GRAPH_BASE}/${pageId}/posts?fields=${fields}&limit=${postLimit}`, {
    headers: { Authorization: `Bearer ${pageAccessToken}` },
  });
  const data = await ensureOk(res, 'Facebook');
  const posts = Array.isArray(data?.data) ? data.data : [];

  const entries: RawInboxEntry[] = [];
  for (const post of posts) {
    const comments = Array.isArray(post.comments?.data) ? post.comments.data : [];
    for (const c of comments) {
      entries.push(toEntry({
        externalItemId: `fb_${c.id}`,
        itemType: 'comment',
        authorName: c.from?.name || null,
        authorHandle: c.from?.id ? String(c.from.id) : null,
        content: c.message || null,
        url: `https://www.facebook.com/${c.id}`,
        raw: c,
      }));
    }
  }
  return entries;
}

/**
 * fetchFacebookConversationEntries - Private messages of the page (requires
 * pages_messaging). Throws if the permission is not granted; callers treat
 * this as non-fatal and keep the comments.
 */
export async function fetchFacebookConversationEntries(
  pageAccessToken: string,
  pageId: string,
  conversationLimit = 10,
): Promise<RawInboxEntry[]> {
  const fields = encodeURIComponent('id,updated_time,messages{id,message,from{id,name},created_time}');
  const res = await fetch(`${GRAPH_BASE}/${pageId}/conversations?fields=${fields}&limit=${conversationLimit}`, {
    headers: { Authorization: `Bearer ${pageAccessToken}` },
  });
  const data = await ensureOk(res, 'Facebook');
  const conversations = Array.isArray(data?.data) ? data.data : [];

  const entries: RawInboxEntry[] = [];
  for (const conv of conversations) {
    const messages = Array.isArray(conv.messages?.data) ? conv.messages.data : [];
    for (const m of messages) {
      // Skip messages sent by the page itself.
      if (m.from?.id === pageId) continue;
      entries.push(toEntry({
        externalItemId: `fb_dm_${m.id}`,
        itemType: 'dm',
        authorName: m.from?.name || null,
        authorHandle: m.from?.id ? String(m.from.id) : null,
        content: m.message || null,
        url: null,
        raw: m,
      }));
    }
  }
  return entries;
}

// ============================================================================
// Instagram (via Instagram Business/Creator API on Graph)
// ============================================================================

/**
 * fetchInstagramCommentEntries - Comments on the IG business user's recent
 * media (requires instagram_basic / instagram_manage_comments).
 */
export async function fetchInstagramCommentEntries(
  accessToken: string,
  instagramUserId: string,
  mediaLimit = 15,
): Promise<RawInboxEntry[]> {
  const fields = encodeURIComponent('id,caption,comments{id,text,username,timestamp}');
  const res = await fetch(`${GRAPH_BASE}/${instagramUserId}/media?fields=${fields}&limit=${mediaLimit}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await ensureOk(res, 'Instagram');
  const media = Array.isArray(data?.data) ? data.data : [];

  const entries: RawInboxEntry[] = [];
  for (const m of media) {
    const comments = Array.isArray(m.comments?.data) ? m.comments.data : [];
    for (const c of comments) {
      entries.push(toEntry({
        externalItemId: `ig_${c.id}`,
        itemType: 'comment',
        authorName: c.username || null,
        authorHandle: c.username || null,
        content: c.text || null,
        url: null,
        raw: c,
      }));
    }
  }
  return entries;
}

// ============================================================================
// LinkedIn (Comments API on recent publications)
// ============================================================================

/**
 * fetchLinkedInPostCommentEntries - Comments of one LinkedIn post (URN).
 * Reuses the panel's connector (listLinkedInComments).
 */
export async function fetchLinkedInPostCommentEntries(accessToken: string, postUrn: string): Promise<RawInboxEntry[]> {
  const comments = await listLinkedInComments(accessToken, postUrn);
  return comments.map(c => toEntry({
    externalItemId: `li_${c.urn}`,
    itemType: 'comment',
    authorName: null,
    authorHandle: c.actor || null,
    content: c.text || null,
    url: null,
    raw: c,
  }));
}

// ============================================================================
// Google Business (reviews)
// ============================================================================

/**
 * fetchGoogleBusinessReviewEntries - Reviews of the location via the Google
 * Reviews API (active standalone API under the mybusiness v4 host; not the
 * legacy monolith, which was sunset in 2022). Performs the HTTP call
 * directly (like every other provider here) instead of delegating to the
 * ../google-business connector, so tests of this module only depend on
 * globalThis.fetch and are not affected by mock.module('../google-business')
 * registered by other test files.
 */
export async function fetchGoogleBusinessReviewEntries(
  accessToken: string,
  locationId: string,
): Promise<RawInboxEntry[]> {
  const res = await fetch(
    `${GOOGLE_REVIEWS_API_BASE}/${GOOGLE_BUSINESS_ACCOUNT}/locations/${encodeURIComponent(locationId)}/reviews`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const data = await ensureOk(res, 'Google Business');
  const reviews = Array.isArray(data.reviews) ? data.reviews : [];
  return reviews.map((r: any) => toEntry({
    externalItemId: `gmb_${r.reviewId}`,
    itemType: 'review',
    authorName: r.reviewer?.displayName || null,
    authorHandle: r.reviewer?.displayName || null,
    content: r.comment || null,
    url: null,
    raw: r,
  }));
}

// ============================================================================
// TikTok / Pinterest — not supported by their public APIs
// ============================================================================

/**
 * tiktokInboxUnsupported - Throws the canonical "not supported" error for
 * TikTok. Kept as a function so the fetcher reads intentionally.
 */
export function tiktokInboxUnsupported(): never {
  logger.info('[InboxFetcher] TikTok inbox fetch no soportado por la API.');
  throw new InboxUnsupportedError(INBOX_NOTES.tiktok);
}

/**
 * pinterestInboxUnsupported - Throws the canonical "not supported" error for
 * Pinterest.
 */
export function pinterestInboxUnsupported(): never {
  logger.info('[InboxFetcher] Pinterest inbox fetch no soportado por la API.');
  throw new InboxUnsupportedError(INBOX_NOTES.pinterest);
}
