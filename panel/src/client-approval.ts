import { createHmac, timingSafeEqual } from 'crypto';
import { db, getPublicationFeedback, createNotification, type Draft, type PublicationFeedback } from './db';
import { notifyExternal } from './notifier';
import { clientApprovalEmail } from './email-templates';
import { getEffectiveBrand } from './brand';
import { config } from './config';
import { logger } from './logger';

export const CLIENT_PREVIEW_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const CLIENT_PREVIEW_EXPIRY_WARNING_MS = 24 * 60 * 60 * 1000;

export interface ClientPreviewTokenResult {
  token: string;
  expiresAt: string;
}

export interface ClientPreviewStatus {
  valid: boolean;
  expiresAt: string;
  expiresSoon: boolean;
  expired: boolean;
}

function getClientPreviewSecret(): string {
  return process.env.CLIENT_PREVIEW_SECRET || process.env.SESSION_SECRET || '';
}

export function generateClientPreviewToken(draftId: number, updatedAt: string): ClientPreviewTokenResult {
  const secret = getClientPreviewSecret();
  const expiresAt = new Date(Date.now() + CLIENT_PREVIEW_TOKEN_TTL_MS);
  const expiresAtSec = Math.floor(expiresAt.getTime() / 1000);
  // The expiry is part of the HMAC (1013 MED): unsigned, a captured link could
  // be re-dated forever and the feedback action (which does not bump
  // updated_at) replayed indefinitely.
  const signature = createHmac('sha256', secret).update(`${draftId}|${updatedAt}|${expiresAtSec}`).digest('hex');
  const token = `${expiresAtSec}|${signature}`;
  return { token, expiresAt: expiresAt.toISOString() };
}

export function verifyClientPreviewToken(draftId: number, updatedAt: string, token: string): boolean {
  const secret = getClientPreviewSecret();
  if (!secret || !token || !token.includes('|')) return false;
  const [expiresAtSec, signature] = token.split('|');
  if (!expiresAtSec || !signature) return false;
  const expiresAt = parseInt(expiresAtSec, 10);
  if (isNaN(expiresAt) || Date.now() > expiresAt * 1000) return false;
  if (!/^\d+$/.test(expiresAtSec)) return false;
  const expected = createHmac('sha256', secret).update(`${draftId}|${updatedAt}|${expiresAtSec}`).digest('hex');
  if (expected.length !== signature.length) return false;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

export function getClientPreviewStatus(draftId: number, updatedAt: string): ClientPreviewStatus {
  const { expiresAt } = generateClientPreviewToken(draftId, updatedAt);
  const expiresAtMs = new Date(expiresAt).getTime();
  const now = Date.now();
  return {
    valid: true,
    expiresAt,
    expiresSoon: expiresAtMs - now <= CLIENT_PREVIEW_EXPIRY_WARNING_MS,
    expired: false,
  };
}

const NETWORK_META: Record<string, { label: string; accent: string; limit: number; handle: string }> = {
  linkedin: { label: 'LinkedIn', accent: '#0a66c2', limit: 300, handle: 'company' },
  twitter: { label: 'X / Twitter', accent: '#000000', limit: 280, handle: 'handle' },
  x: { label: 'X / Twitter', accent: '#000000', limit: 280, handle: 'handle' },
  instagram: { label: 'Instagram', accent: '#e4405f', limit: 300, handle: 'handle' },
  facebook: { label: 'Facebook', accent: '#1877f2', limit: 300, handle: 'handle' },
  facebook_page: { label: 'Facebook', accent: '#1877f2', limit: 300, handle: 'handle' },
  bluesky: { label: 'Bluesky', accent: '#0560ff', limit: 300, handle: 'handle' },
  tiktok: { label: 'TikTok', accent: '#000000', limit: 300, handle: 'handle' },
  pinterest: { label: 'Pinterest', accent: '#bd081c', limit: 300, handle: 'handle' },
  threads: { label: 'Threads', accent: '#000000', limit: 300, handle: 'handle' },
  youtube: { label: 'YouTube', accent: '#ff0000', limit: 300, handle: 'handle' },
  mastodon: { label: 'Mastodon', accent: '#6364ff', limit: 300, handle: 'handle' },
  google_business: { label: 'Google Business', accent: '#4285f4', limit: 300, handle: 'handle' },
};

const DEFAULT_NETWORKS = ['linkedin', 'twitter', 'instagram', 'facebook', 'bluesky'];

export function normalizeNetworkKey(network: string): string {
  const key = network.toLowerCase().trim();
  if (key.startsWith('linkedin')) return 'linkedin';
  if (key === 'x') return 'twitter';
  if (key === 'facebook_page') return 'facebook';
  return key;
}

export function getSelectedNetworks(draft: Draft): string[] {
  if (!draft.network) return DEFAULT_NETWORKS;
  const keys = draft.network.split(',').map(s => normalizeNetworkKey(s)).filter(Boolean);
  const unique = Array.from(new Set(keys));
  return unique.length ? unique : DEFAULT_NETWORKS;
}

export function getNetworkMeta(network: string): { label: string; accent: string; limit: number } {
  return {
    label: NETWORK_META[network]?.label || network,
    accent: NETWORK_META[network]?.accent || '#6366f1',
    limit: NETWORK_META[network]?.limit || 300,
  };
}

export function getClientFeedbackHistory(draftId: number): PublicationFeedback[] {
  return getPublicationFeedback(draftId).filter(f => f.created_by === 'client' && f.comment);
}

export function getDraftScheduledAt(draftId: number): string | null {
  const row = db.prepare(`
    SELECT scheduled_at FROM publications
    WHERE draft_id = ? AND scheduled_at IS NOT NULL
    ORDER BY scheduled_at DESC
    LIMIT 1
  `).get(draftId) as { scheduled_at: string } | undefined;
  return row?.scheduled_at ?? null;
}

export function buildClientPreviewUrl(draftId: number, token: string, origin: string): string {
  const base = origin.replace(/\/$/, '');
  return `${base}/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`;
}

export async function notifyClientApprovalDecision(
  draft: Draft,
  decision: 'approved' | 'feedback',
  options: { comment?: string | null; origin?: string } = {}
): Promise<void> {
  try {
    const brand = getEffectiveBrand();
    const reviewUrl = `${config.panelUrl.replace(/\/$/, '')}/admin/review/${draft.id}`;
    const { html, text } = clientApprovalEmail(draft, decision, options.comment ?? null, brand, reviewUrl);

    const subject = decision === 'approved'
      ? `Cliente aprobó: ${draft.title}`
      : `Cliente solicitó cambios: ${draft.title}`;

    const message = decision === 'approved'
      ? `El cliente aprobó el borrador "${draft.title}".`
      : `El cliente solicitó cambios en el borrador "${draft.title}".${options.comment ? ` Comentario: ${options.comment}` : ''}`;

    await notifyExternal({
      event: 'client_approval',
      type: decision === 'approved' ? 'success' : 'info',
      title: subject,
      message,
      link: `/admin/review/${draft.id}`,
      htmlBody: html,
    });

    logger.info(`[client-approval] Notificación de ${decision} enviada para borrador #${draft.id}`);
  } catch (err: any) {
    logger.warn('[client-approval] No se pudo enviar notificación:', err.message);
  }
}
