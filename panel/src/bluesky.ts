import { assertAgentEnabled } from './agent-killswitch';
/*
 * panel/src/bluesky.ts
 *
 * Bluesky / AT Protocol social connector.
 *
 * Purpose:
 *   Handle Bluesky account linking, token-based session creation, profile
 *   retrieval, media uploads and post publishing through the AT Protocol
 *   (https://atproto.com).
 *
 * Responsibilities:
 *   - Build Bluesky authorization entry points.
 *   - Exchange handle + app password for access/refresh JWTs.
 *   - Resolve handles to DIDs and fetch actor profiles.
 *   - Upload images as repository blobs.
 *   - Publish posts with optional image embeds.
 *   - Fetch public engagement metrics for published posts.
 *
 * Related files:
 *   - panel/src/social-utils.ts       Shared error formatting and result types.
 *   - panel/src/config.ts             Bluesky service URL defaults.
 *   - panel/src/logger.ts             Structured logging.
 *   - panel/src/social-routes.ts      HTTP routes that call these functions.
 */

import { config } from './config';
import { logger } from './logger';
import { readFileSync } from 'fs';
import { formatSocialApiError, type SocialPostResult } from './social-utils';

/**
 * Build a fully qualified AT Protocol service URL.
 * @param service - Service hostname or full URL (e.g. "bsky.social").
 * @param path - RPC path starting with "/".
 * @returns Normalized service URL.
 */
function serviceUrl(service: string, path: string): string {
  const base = service.startsWith('http') ? service : `https://${service}`;
  return `${base.replace(/\/$/, '')}${path}`;
}

/**
 * Detect a MIME type from a local file path extension.
 * @param path - Local file path.
 * @returns Best-guess MIME type for Bluesky blob upload.
 */
function detectMimeType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/webp';
}

/**
 * @summary Return the relative panel URL used to start Bluesky account linking.
 * @returns Path to the Bluesky connect handler.
 * @example
 *   const url = getBlueskyAuthUrl(); // "/admin/bluesky/connect"
 */
export function getBlueskyAuthUrl(): string {
  return '/admin/bluesky/connect';
}

/**
 * @summary Create an authenticated Bluesky session from handle and app password.
 * @param handle - Bluesky handle (with or without @).
 * @param appPassword - App-specific password generated in Bluesky settings.
 * @param service - AT Protocol service hostname/URL (defaults to config).
 * @returns Object with success flag, DID, tokens, or error message.
 * @throws Never throws; errors are returned in the result object.
 * @example
 *   const session = await exchangeBlueskyCredentials('usuario.bsky.social', 'app-pass');
 */
export async function exchangeBlueskyCredentials(
  handle: string,
  appPassword: string,
  service = config.bluesky.service
): Promise<{
  success: boolean;
  handle?: string;
  did?: string;
  accessToken?: string;
  refreshToken?: string;
  error?: string;
}> {
  try {
    // OAuth-less flow: Bluesky uses com.atproto.server.createSession with app password.
    const res = await fetch(serviceUrl(service, '/xrpc/com.atproto.server.createSession'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: handle, password: appPassword }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.message || data.error || `HTTP ${res.status}` };
    }
    return {
      success: true,
      handle: data.handle,
      did: data.did,
      accessToken: data.accessJwt,
      refreshToken: data.refreshJwt,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Resolve a Bluesky handle to its DID.
 * @param handle - Bluesky handle.
 * @param service - AT Protocol service hostname/URL.
 * @returns Object with success flag and DID or error.
 * @example
 *   const did = await resolveBlueskyHandle('usuario.bsky.social');
 */
export async function resolveBlueskyHandle(handle: string, service = config.bluesky.service): Promise<{
  success: boolean;
  did?: string;
  error?: string;
}> {
  try {
    const res = await fetch(serviceUrl(service, `/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`));
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.message || data.error || `HTTP ${res.status}` };
    }
    return { success: true, did: data.did };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Fetch the public profile of a linked Bluesky account.
 * @param account - Account object with DID, access token and service.
 * @returns Handle and display name, or error.
 * @example
 *   const profile = await getBlueskyProfile({ did, access_token, service });
 */
export async function getBlueskyProfile(
  account: { did: string | null; access_token: string | null; service: string }
): Promise<{ success: boolean; handle?: string; displayName?: string; error?: string }> {
  try {
    if (!account.did || !account.access_token) return { success: false, error: 'Cuenta de Bluesky no configurada' };
    const res = await fetch(serviceUrl(account.service, `/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(account.did)}`), {
      headers: { Authorization: `Bearer ${account.access_token}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.message || data.error || `HTTP ${res.status}` };
    }
    return { success: true, handle: data.handle, displayName: data.displayName };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Upload a local image as a repository blob.
 * @param accessToken - Valid access JWT.
 * @param service - AT Protocol service hostname/URL.
 * @param imagePath - Local filesystem path to the image.
 * @returns Uploaded blob descriptor or error.
 */
async function uploadBlueskyBlob(
  accessToken: string,
  service: string,
  imagePath: string
): Promise<{ success: boolean; blob?: any; error?: string }> {
  try {
    const buffer = readFileSync(imagePath);
    const mimeType = detectMimeType(imagePath);
    // POST binary to com.atproto.repo.uploadBlob; body is the raw file bytes.
    const res = await fetch(serviceUrl(service, '/xrpc/com.atproto.repo.uploadBlob'), {
      method: 'POST',
      headers: {
        'Content-Type': mimeType,
        Authorization: `Bearer ${accessToken}`,
      },
      body: buffer,
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      logger.warn(`[Bluesky] upload blob HTTP ${res.status}:`, data.message || data.error || res.statusText);
      return { success: false, error: data.message || data.error || `HTTP ${res.status}` };
    }
    if (!data.blob) {
      return { success: false, error: 'Bluesky no devolvió el blob' };
    }
    return { success: true, blob: data.blob };
  } catch (err: any) {
    logger.warn('[Bluesky] upload blob error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Publish a text post (with optional image) to Bluesky.
 * @param account - Linked account with DID, access token and service.
 * @param text - Post text content.
 * @param imagePath - Optional local image path to embed.
 * @param _videoPath - Unused; kept for connector signature parity.
 * @returns Standard social post result.
 * @example
 *   await postToBluesky(account, '¡Hola mundo!', '/tmp/image.webp');
 */
export async function postToBluesky(
  account: { did: string | null; access_token: string | null; service: string },
  text: string,
  imagePath?: string,
  _videoPath?: string
): Promise<SocialPostResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  try {
    if (!account.did || !account.access_token) {
      return { success: false, error: 'Cuenta de Bluesky no configurada' };
    }

    const now = new Date().toISOString();
    const record: Record<string, any> = {
      $type: 'app.bsky.feed.post',
      text,
      createdAt: now,
    };

    // If an image is provided, upload it and attach an images embed.
    if (imagePath) {
      const upload = await uploadBlueskyBlob(account.access_token, account.service, imagePath);
      if (!upload.success) {
        return { success: false, error: `Error subiendo imagen a Bluesky: ${upload.error}` };
      }
      record.embed = {
        $type: 'app.bsky.embed.images',
        images: [{ alt: '', image: upload.blob }],
      };
    }

    // Create the post record in the user's repo.
    const res = await fetch(serviceUrl(account.service, '/xrpc/com.atproto.repo.createRecord'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.access_token}`,
      },
      body: JSON.stringify({
        repo: account.did,
        collection: 'app.bsky.feed.post',
        record,
      }),
    });
    if (!res.ok) {
      return { success: false, error: await formatSocialApiError('Bluesky', res) };
    }
    const data = await res.json();
    if (data.error) {
      logger.warn(`[Bluesky] post error:`, data.message || data.error);
      return { success: false, error: data.message || data.error || 'Error publicando en Bluesky' };
    }
    return { success: true, id: data.uri, url: data.uri };
  } catch (err: any) {
    logger.warn('[Bluesky] post error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Retrieve engagement metrics for a Bluesky post.
 * @param uri - AT URI of the post.
 * @param accessToken - Valid access JWT.
 * @param service - AT Protocol service hostname/URL.
 * @returns Likes, replies, reposts, or error.
 * @example
 *   const metrics = await getBlueskyPostMetrics(uri, token);
 */
export async function getBlueskyPostMetrics(
  uri: string,
  accessToken: string,
  service = config.bluesky.service
): Promise<{ success: boolean; likes?: number; replies?: number; reposts?: number; error?: string }> {
  try {
    const res = await fetch(serviceUrl(service, `/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      logger.warn(`[Bluesky] metrics HTTP ${res.status}:`, data.message || data.error || res.statusText);
      return { success: false, error: data.message || data.error || `HTTP ${res.status}` };
    }
    const post = data.posts?.[0];
    if (!post) return { success: false, error: 'Post no encontrado' };
    const counts = post.likeCount ?? post.likes?.count ?? 0;
    const replies = post.replyCount ?? post.replies?.count ?? 0;
    const reposts = post.repostCount ?? post.reposts?.count ?? 0;
    return { success: true, likes: counts, replies, reposts };
  } catch (err: any) {
    logger.warn('[Bluesky] metrics error:', err.message);
    return { success: false, error: err.message };
  }
}
