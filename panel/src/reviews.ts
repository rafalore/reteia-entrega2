import { assertAgentEnabled } from './agent-killswitch';
import {
  fetchGoogleBusinessReviews,
  replyToGoogleBusinessReview,
  refreshGoogleBusinessToken,
  type GoogleBusinessReview as GoogleBusinessApiReview,
} from './google-business';
import {
  getGoogleBusinessAccountById,
  updateGoogleBusinessAccount,
  getReviewById,
  getReviewByExternalId,
  syncReviewsFromGoogleBusiness,
  updateReviewReply,
  listReviews,
  type Review,
  type ReviewStatus,
} from './db';
import { generateContent } from './llm';
import { getSavedReplies, incrementSavedReplyUsage } from './db';
import { logger } from './logger';

export type { Review, ReviewStatus };

export function ratingToNumber(starRating?: string): number | null {
  const map: Record<string, number> = {
    ONE: 1,
    TWO: 2,
    THREE: 3,
    FOUR: 4,
    FIVE: 5,
  };
  if (!starRating) return null;
  return map[starRating] ?? null;
}

export async function resolveGoogleBusinessAccessToken(account: {
  id: number;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
}): Promise<string | null> {
  let accessToken = account.access_token;
  if (!accessToken) return null;
  if (account.refresh_token) {
    const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
    const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
    if (needsRefresh) {
      const refresh = await refreshGoogleBusinessToken(account.refresh_token);
      if (refresh.success && refresh.accessToken) {
        accessToken = refresh.accessToken;
        updateGoogleBusinessAccount(account.id, {
          access_token: refresh.accessToken,
          refresh_token: refresh.refreshToken || account.refresh_token,
          expires_at: refresh.expiresIn ? new Date(Date.now() + refresh.expiresIn * 1000).toISOString() : null,
        });
      }
    }
  }
  return accessToken;
}

export async function fetchAndSyncGoogleBusinessReviews(accountId: number): Promise<{
  success: boolean;
  created: number;
  updated: number;
  error?: string;
}> {
  const account = getGoogleBusinessAccountById(accountId);
  if (!account) return { success: false, created: 0, updated: 0, error: 'Cuenta no encontrada' };
  if (!account.location_id) {
    return { success: false, created: 0, updated: 0, error: 'La cuenta no tiene una ubicación vinculada' };
  }

  const accessToken = await resolveGoogleBusinessAccessToken(account);
  if (!accessToken) {
    return { success: false, created: 0, updated: 0, error: 'Token de acceso no disponible' };
  }

  const reviewsRes = await fetchGoogleBusinessReviews(accessToken, account.location_id);
  if (!reviewsRes.success) {
    return { success: false, created: 0, updated: 0, error: reviewsRes.error };
  }

  const mapped = (reviewsRes.reviews || []).map((r: GoogleBusinessApiReview) => ({
    externalReviewId: r.reviewId,
    authorName: r.reviewer?.displayName,
    authorPhotoUrl: r.reviewer?.profilePhotoUrl,
    rating: ratingToNumber(r.starRating),
    comment: r.comment,
    replyText: r.reviewReply?.comment,
    repliedAt: r.reviewReply?.updateTime,
    reviewDate: r.createTime,
    rawJson: r as Record<string, any>,
  }));

  const { created, updated } = syncReviewsFromGoogleBusiness(accountId, mapped);
  return { success: true, created, updated };
}

export interface SuggestReviewReplyOptions {
  savedReplies?: { name: string; content: string }[];
  tone?: 'professional' | 'friendly' | 'formal' | 'grateful' | 'apologetic';
  maxLength?: number;
}

export async function suggestReviewReply(
  review: Review,
  options: SuggestReviewReplyOptions = {}
): Promise<{ success: boolean; text: string; error?: string }> {
  try {
    const tone = options.tone || 'professional';
    const maxLength = options.maxLength || 400;

    let savedRepliesContext = '';
    const replies = options.savedReplies?.length
      ? options.savedReplies
      : getSavedReplies({ network: review.channel, limit: 5 }).map(r => ({ name: r.name, content: r.content }));
    if (replies.length) {
      savedRepliesContext = `Respuestas guardadas disponibles (usá una como inspiración si encaja, pero no copies literalmente placeholders sin reemplazar):\n${replies
        .map((r, i) => `${i + 1}. ${r.name}: ${r.content}`)
        .join('\n')}`;
    }

    const prompt = `Generá una respuesta profesional en español para una reseña de ${review.channel}.

Autor: ${review.author_name || 'Anónimo'}
Rating: ${review.rating || 'sin rating'} estrellas de 5.
Comentario: ${review.comment || '(sin comentario)'}

Tono: ${tone}.
Longitud máxima aproximada: ${maxLength} caracteres.
Reglas:
- No inventes datos ni ofertas.
- Agradecé si la reseña es positiva; ofrecé una solución concreta si es negativa.
- Firmá de forma breve como representante de la empresa.
- No uses placeholders sin reemplazar.
${savedRepliesContext}

Respondé únicamente con el texto de la respuesta, sin metatexto.`;

    const result = await generateContent({ prompt, maxTokens: Math.min(maxLength, 600) });
    if (!result.success) {
      return { success: false, text: '', error: result.error };
    }
    return { success: true, text: result.text.trim() };
  } catch (err: any) {
    logger.error('[suggestReviewReply]', err);
    return { success: false, text: '', error: err.message };
  }
}

export async function sendReviewReply(
  channel: string,
  accountId: number,
  reviewId: number,
  replyText: string
): Promise<{ success: boolean; error?: string }> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  const review = getReviewById(reviewId);
  if (!review) return { success: false, error: 'Reseña no encontrada' };
  if (review.channel !== channel || review.account_id !== accountId) {
    return { success: false, error: 'La reseña no corresponde al canal/cuenta indicado' };
  }

  if (channel === 'google_business') {
    const account = getGoogleBusinessAccountById(accountId);
    if (!account || !account.location_id) {
      return { success: false, error: 'Cuenta o ubicación no encontrada' };
    }
    const accessToken = await resolveGoogleBusinessAccessToken(account);
    if (!accessToken) {
      return { success: false, error: 'Token de acceso no disponible' };
    }
    const result = await replyToGoogleBusinessReview(accessToken, account.location_id, review.external_review_id, replyText);
    if (!result.success) {
      return { success: false, error: result.error };
    }
  } else {
    return { success: false, error: `Canal ${channel} aún no soportado para respuestas` };
  }

  updateReviewReply(reviewId, replyText, 'replied');
  return { success: true };
}

export function getPendingReviewCount(): number {
  return listReviews({ status: 'active', limit: 1000 }).length;
}

export {
  listReviews,
  getReviewById,
  getReviewByExternalId,
  updateReviewReply,
  getSavedReplies,
  incrementSavedReplyUsage,
};
