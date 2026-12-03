import {
  getSocialInboxItemById,
  createSocialInboxReply,
  updateSocialInboxReplyStatus,
  updateSocialInboxItem,
  getReviewByExternalId,
  createNotification,
  type SocialInboxItem,
  type SocialInboxReply,
} from './db';
import { listAllAccounts } from './social-intel/accounts';
import { sendReviewReply } from './reviews';
import { logger } from './logger';

export type ManualReplyResult = {
  success: boolean;
  reply?: SocialInboxReply;
  pendingManual?: boolean;
  error?: string;
};

/**
 * Resuelve el nombre legible de la cuenta asociada a un inbox item.
 */
export function getInboxAccountName(item: SocialInboxItem): string {
  const account = listAllAccounts().find(
    a => a.channel === item.channel && a.account_id === item.account_id
  );
  return account?.name || `Cuenta #${item.account_id}`;
}

/**
 * Envía una respuesta manual a un inbox item.
 * - Google Business reviews: intenta envío real vía API.
 * - Otros canales: guarda en pending_manual para procesamiento posterior.
 */
export async function sendManualInboxReply(
  itemId: number,
  content: string,
  sentBy: number | null,
  source: SocialInboxReply['source'] = 'manual'
): Promise<ManualReplyResult> {
  const item = getSocialInboxItemById(itemId);
  if (!item) {
    return { success: false, error: 'Item no encontrado' };
  }

  const trimmed = content.trim();
  if (!trimmed) {
    return { success: false, error: 'La respuesta no puede estar vacía' };
  }

  const reply = createSocialInboxReply({
    inbox_item_id: itemId,
    content: trimmed,
    sent_by: sentBy,
    status: 'sending',
    source,
  });

  // Solo Google Business tiene conector de respuesta real implementado.
  if (item.channel === 'google_business') {
    const review = getReviewByExternalId(item.channel, item.account_id, item.external_item_id);
    if (!review) {
      updateSocialInboxReplyStatus(reply.id, 'pending_manual', {
        error_message: 'Reseña no sincronizada localmente; se requiere acción manual.',
      });
      updateSocialInboxItem(itemId, { status: 'pending' });
      notifyPendingManual(item, trimmed);
      return { success: true, reply: getSocialInboxReplyByIdSafe(reply.id), pendingManual: true };
    }

    const result = await sendReviewReply(item.channel, item.account_id, review.id, trimmed);
    if (result.success) {
      updateSocialInboxReplyStatus(reply.id, 'sent', {
        external_id: review.external_review_id,
      });
      updateSocialInboxItem(itemId, { status: 'replied' });
      return { success: true, reply: getSocialInboxReplyByIdSafe(reply.id) };
    }

    updateSocialInboxReplyStatus(reply.id, 'pending_manual', {
      error_message: result.error || 'Error al enviar la respuesta',
    });
    updateSocialInboxItem(itemId, { status: 'pending' });
    notifyPendingManual(item, trimmed, result.error);
    return { success: true, reply: getSocialInboxReplyByIdSafe(reply.id), pendingManual: true };
  }

  // Canales sin conector de envío real: quedan pendientes manuales.
  updateSocialInboxReplyStatus(reply.id, 'pending_manual', {
    error_message: `Canal ${item.channel} aún no soporta respuestas automáticas desde el panel`,
  });
  updateSocialInboxItem(itemId, { status: 'pending' });
  notifyPendingManual(item, trimmed);
  return { success: true, reply: getSocialInboxReplyByIdSafe(reply.id), pendingManual: true };
}

function getSocialInboxReplyByIdSafe(id: number): SocialInboxReply {
  // createSocialInboxReply devuelve el reply; este helper evita importar getSocialInboxReplyById solo para esto.
  const { getSocialInboxReplyById } = require('./db');
  return getSocialInboxReplyById(id)!;
}

function notifyPendingManual(item: SocialInboxItem, content: string, error?: string) {
  const summary = content.length > 60 ? `${content.slice(0, 60)}…` : content;
  createNotification(
    'warning',
    'Respuesta manual pendiente',
    `El mensaje de ${item.channel} (${item.author_name || item.author_handle || 'anónimo'}) requiere envío manual.${error ? ` Error: ${error}` : ''} Respuesta: ${summary}`,
    `/admin/inbox/${item.id}`
  );
}

/**
 * Marca un item como encolado para SgChat (modo automático).
 */
export function queueItemForSgChat(itemId: number): SocialInboxReply | undefined {
  const item = getSocialInboxItemById(itemId);
  if (!item) return undefined;

  updateSocialInboxItem(itemId, { status: 'auto' });
  createNotification(
    'info',
    'Mensaje en modo automático SgChat',
    `Nuevo mensaje de ${item.channel} derivado a SgChat por automatización habilitada.`,
    `/admin/inbox/${item.id}`
  );
  logger.info(`[inbox] Item ${itemId} (${item.channel}) encolado para SgChat auto-reply.`);
  return createSocialInboxReply({
    inbox_item_id: itemId,
    content: '[Derivado a SgChat para respuesta automática]',
    status: 'auto_queued',
    source: 'system',
  });
}
