/*
 * panel/src/instagram-comments.ts
 *
 * Instagram comments moderation connector (bandeja HITL).
 *
 * Purpose:
 *   Back the Instagram comments inbox (/admin/instagram/comments) with the
 *   Meta Graph API: list recent media of a business/creator account, list
 *   comments of one media, reply to a comment, and hide (moderate) a comment.
 *
 * Responsibilities:
 *   - List recent media of an IG business user (to pick a post).
 *   - List comments of one media (with hidden flag and nested replies).
 *   - Reply to a comment via POST /{comment-id}/replies (message).
 *   - Hide a comment via POST /{comment-id} (hide=true).
 *
 * Scope note:
 *   Requires the instagram_manage_comments scope on the connected account.
 *   Every action is a manual operator click from the bandeja; nothing here is
 *   automatic (same HITL contract as the LinkedIn comments bandeja CW-110).
 *
 * Related files:
 *   - panel/src/instagram.ts     Publishing/metrics connector (untouched here).
 *   - panel/src/index.ts        Routes of the bandeja (/admin/instagram/comments).
 *   - panel/src/views.ts        instagramCommentsPage view.
 *   - panel/src/logger.ts       Structured logging.
 */

import { logger } from './logger';

const GRAPH_BASE = 'https://graph.facebook.com/v18.0';

/**
 * @summary Shape of one Instagram comment as normalized for the bandeja.
 */
export interface InstagramComment {
  id: string;
  username?: string;
  text: string;
  created?: string;
  hidden?: boolean;
  replies?: InstagramComment[];
}

/**
 * @summary Shape of one Instagram media entry used to pick a post.
 */
export interface InstagramMediaOption {
  id: string;
  caption?: string;
  mediaType?: string;
  permalink?: string;
  timestamp?: string;
}

/**
 * Build a typed Error from a failed Graph API response, logging the body.
 */
async function instagramCommentsHttpError(action: string, res: Response): Promise<Error> {
  const body = await res.text().catch(() => '');
  let message = `HTTP ${res.status}`;
  try {
    const parsed = JSON.parse(body);
    message = parsed?.error?.message || message;
  } catch { /* keep the HTTP status message */ }
  logger.warn(`[Instagram comments] ${action} error ${res.status}: ${body}`);
  return new Error(`Instagram: ${message}`);
}

/**
 * Throw if the Graph payload carries a top-level error object.
 */
function throwIfGraphError(data: any, action: string): void {
  if (data?.error) {
    logger.warn(`[Instagram comments] ${action} error:`, data.error?.message || JSON.stringify(data.error));
    throw new Error(`Instagram: ${data.error.message || 'Error de la API de Instagram'}`);
  }
}

/**
 * @summary List recent media of an Instagram Business/Creator account.
 * @param accessToken - Valid access token (instagram_manage_comments scope).
 * @param instagramId - Instagram Business account id.
 * @param limit - Max media entries to fetch. Defaults to 15.
 * @returns Media options (id, caption, media_type, permalink, timestamp).
 * @throws Throws when instagramId is missing or on HTTP/Graph errors.
 * @example
 *   const media = await listInstagramMedia(token, '1784...');
 */
export async function listInstagramMedia(
  accessToken: string,
  instagramId: string,
  limit = 15,
): Promise<InstagramMediaOption[]> {
  if (!instagramId) {
    throw new Error('Falta el ID de la cuenta de Instagram.');
  }
  const fields = encodeURIComponent('id,caption,media_type,permalink,timestamp');
  const res = await fetch(`${GRAPH_BASE}/${instagramId}/media?fields=${fields}&limit=${limit}&access_token=${encodeURIComponent(accessToken)}`);
  if (!res.ok) throw await instagramCommentsHttpError('list media', res);
  const data = await res.json();
  throwIfGraphError(data, 'list media');
  const media = Array.isArray(data?.data) ? data.data : [];
  return media.map((m: any) => ({
    id: String(m.id || ''),
    caption: m.caption || undefined,
    mediaType: m.media_type || undefined,
    permalink: m.permalink || undefined,
    timestamp: m.timestamp || undefined,
  })).filter((m: InstagramMediaOption) => m.id);
}

/**
 * @summary List comments of one Instagram media (with hidden flag and replies).
 * @param accessToken - Valid access token (instagram_manage_comments scope).
 * @param mediaId - Instagram media id.
 * @returns Normalized comments (newest as returned by the Graph API).
 * @throws Throws when mediaId is missing or on HTTP/Graph errors.
 * @example
 *   const comments = await listInstagramComments(token, '1790...');
 */
export async function listInstagramComments(
  accessToken: string,
  mediaId: string,
): Promise<InstagramComment[]> {
  if (!mediaId) {
    throw new Error('Falta el ID del media de Instagram.');
  }
  const fields = encodeURIComponent('id,text,username,timestamp,hidden,replies{id,text,username,timestamp}');
  const res = await fetch(`${GRAPH_BASE}/${mediaId}/comments?fields=${fields}&limit=100&access_token=${encodeURIComponent(accessToken)}`);
  if (!res.ok) throw await instagramCommentsHttpError('list comments', res);
  const data = await res.json();
  throwIfGraphError(data, 'list comments');
  const comments = Array.isArray(data?.data) ? data.data : [];
  const mapComment = (c: any): InstagramComment => ({
    id: String(c.id || ''),
    username: c.username || undefined,
    text: c.text || '',
    created: c.timestamp || undefined,
    hidden: c.hidden === true,
    replies: Array.isArray(c.replies?.data) ? c.replies.data.map(mapComment) : undefined,
  });
  return comments.map(mapComment).filter((c: InstagramComment) => c.id);
}

/**
 * @summary Reply to an Instagram comment (acción manual desde la bandeja).
 * @param accessToken - Valid access token (instagram_manage_comments scope).
 * @param commentId - Id of the comment to reply to.
 * @param message - Reply text.
 * @returns Object with the new reply comment id.
 * @throws Throws when message/commentId are missing or on HTTP/Graph errors.
 * @example
 *   await replyToInstagramComment(token, '1809...', '¡Gracias por el comentario!');
 */
export async function replyToInstagramComment(
  accessToken: string,
  commentId: string,
  message: string,
): Promise<{ id: string }> {
  if (!message || !message.trim()) {
    throw new Error('La respuesta no puede estar vacía.');
  }
  if (!commentId) {
    throw new Error('Falta el ID del comentario.');
  }
  const res = await fetch(`${GRAPH_BASE}/${commentId}/replies?${new URLSearchParams({
    message: message.trim(),
    access_token: accessToken,
  })}`, { method: 'POST' });
  if (!res.ok) throw await instagramCommentsHttpError('reply', res);
  const data = await res.json();
  throwIfGraphError(data, 'reply');
  return { id: String(data.id || '') };
}

/**
 * @summary Hide (moderate) an Instagram comment (acción manual desde la bandeja).
 * @param accessToken - Valid access token (instagram_manage_comments scope).
 * @param commentId - Id of the comment to hide.
 * @returns Object with the hidden comment id.
 * @throws Throws when commentId is missing or on HTTP/Graph errors.
 * @example
 *   await hideInstagramComment(token, '1809...');
 */
export async function hideInstagramComment(
  accessToken: string,
  commentId: string,
): Promise<{ id: string }> {
  if (!commentId) {
    throw new Error('Falta el ID del comentario.');
  }
  const res = await fetch(`${GRAPH_BASE}/${commentId}?${new URLSearchParams({
    hide: 'true',
    access_token: accessToken,
  })}`, { method: 'POST' });
  if (!res.ok) throw await instagramCommentsHttpError('hide', res);
  const data = await res.json();
  throwIfGraphError(data, 'hide');
  return { id: commentId };
}
