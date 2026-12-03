import { assertAgentEnabled } from './agent-killswitch';
import { getWordPressSiteById, updateWordPressSite, type WordPressSite as DbWordPressSite } from './db';
import { decryptSecret } from './crypto';
import { logger } from './logger';

export type WordPressSite = DbWordPressSite;

export interface WordPressPublishResult {
  success: boolean;
  postUrl?: string;
  postId?: number;
  error?: string;
}

export interface WordPressDraft {
  title: string;
  content: string;
  content_html?: string | null;
  status?: 'publish' | 'draft' | 'future' | 'pending' | 'private';
  categories?: number[];
  tags?: number[];
}

function getAuthHeader(site: WordPressSite): string {
  const password = decryptSecret(site.app_password_encrypted) || '';
  const token = Buffer.from(`${site.username}:${password}`).toString('base64');
  return `Basic ${token}`;
}

function normalizeUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

function parseTags(site: WordPressSite): number[] {
  try {
    const parsed = JSON.parse(site.default_tags || '[]');
    if (Array.isArray(parsed)) return parsed.map(Number).filter(Boolean);
  } catch {
    // fallback to comma-separated integers
  }
  return site.default_tags
    .split(',')
    .map(t => parseInt(t.trim()))
    .filter(n => !isNaN(n));
}

export async function testWordPressConnection(siteId: number): Promise<{ success: boolean; error?: string; user?: any }> {
  const site = getWordPressSiteById(siteId);
  if (!site) return { success: false, error: 'Sitio WordPress no encontrado' };
  if (!site.enabled) return { success: false, error: 'Sitio WordPress deshabilitado' };

  const url = `${normalizeUrl(site.url)}/wp-json/wp/v2/users/me`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: getAuthHeader(site), 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      updateWordPressSite(site.id, { lastTestedAt: new Date().toISOString() });
      return { success: true, user: body };
    }
    const message = body.message || `HTTP ${res.status}`;
    return { success: false, error: message };
  } catch (err: any) {
    logger.warn(`[wordpress-connector] Test connection failed for site ${siteId}:`, err.message);
    return { success: false, error: err.message };
  }
}

export async function publishToWordPress(siteId: number, draft: WordPressDraft): Promise<WordPressPublishResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  const site = getWordPressSiteById(siteId);
  if (!site) return { success: false, error: 'Sitio WordPress no encontrado' };
  if (!site.enabled) return { success: false, error: 'Sitio WordPress deshabilitado' };

  const content = draft.content_html || draft.content;
  if (!content.trim()) return { success: false, error: 'El borrador no tiene contenido' };

  const categories = draft.categories?.length ? draft.categories : (site.default_category ? [site.default_category] : undefined);
  const tags = draft.tags?.length ? draft.tags : (parseTags(site).length ? parseTags(site) : undefined);

  const payload: any = {
    title: draft.title,
    content,
    status: draft.status || 'publish',
  };
  if (categories) payload.categories = categories;
  if (tags) payload.tags = tags;

  const url = `${normalizeUrl(site.url)}/wp-json/wp/v2/posts`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: getAuthHeader(site), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.id) {
      const postUrl = body.link || `${normalizeUrl(site.url)}/?p=${body.id}`;
      logger.info(`[wordpress-connector] Publicado en WordPress ${site.url}: ${postUrl}`);
      return { success: true, postUrl, postId: body.id };
    }
    return { success: false, error: body.message || `HTTP ${res.status}` };
  } catch (err: any) {
    logger.warn(`[wordpress-connector] Publish failed for site ${siteId}:`, err.message);
    return { success: false, error: err.message };
  }
}
