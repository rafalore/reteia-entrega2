import { assertAgentEnabled } from './agent-killswitch';
/**
 * telegram.ts - Telegram Bot API social connector.
 *
 * Handles Telegram bot account linking, validation, chat info retrieval,
 * and publishing text/photo messages through the Telegram Bot API
 * (https://core.telegram.org/bots/api). CW-112 adds inline keyboard buttons,
 * a HITL approval flow (approve/reject buttons answered by POST /webhooks/telegram)
 * and Business Bots support (business_connection_id, Bot API 7.2+).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { logger } from './logger';
import { createSocialInboxItem, getFeatureOverride } from './db';
import { formatSocialApiError, type SocialPostResult } from './social-utils';

/**
 * TelegramInlineButton - Button for a Telegram inline keyboard.
 *
 * Exactly one of url (opens a link) or callback_data (sends a callback to the
 * webhook) should be set.
 */
export interface TelegramInlineButton {
  text: string;
  url?: string;
  callback_data?: string;
}

/**
 * TelegramSendOptions - Optional extras for sending a message.
 */
export interface TelegramSendOptions {
  buttons?: TelegramInlineButton[];
  businessConnectionId?: string;
}

/**
 * Build the reply_markup payload for an inline keyboard (one button per row).
 */
function buildInlineKeyboard(buttons: TelegramInlineButton[]): { inline_keyboard: any[][] } {
  return {
    inline_keyboard: buttons.map(b => [{
      text: b.text,
      ...(b.url ? { url: b.url } : {}),
      ...(b.callback_data ? { callback_data: b.callback_data } : {}),
    }]),
  };
}

/**
 * Check whether the Telegram HITL approval flow (inline buttons) is enabled.
 * Toggle telegram_hitl_approval, DEFAULT_OFF.
 */
export function isTelegramHitlApprovalEnabled(): boolean {
  return getFeatureOverride('telegram_hitl_approval') === true;
}

/**
 * Telegram API base URL for a given bot token.
 * Telegram endpoints follow the pattern https://api.telegram.org/bot<token>/<method>.
 */
function botApiUrl(token: string, method: string): string {
  return `https://api.telegram.org/bot${encodeURIComponent(token)}/${method}`;
}

/**
 * Build a public t.me link for a Telegram message when the chat username is known.
 */
function buildTelegramMessageUrl(username: string | null | undefined, messageId?: number | string): string | undefined {
  if (!username) return undefined;
  const clean = username.replace(/^@/, '');
  if (!messageId) return `https://t.me/${clean}`;
  return `https://t.me/${clean}/${messageId}`;
}

/**
 * Validate a bot token by calling getMe.
 * @param token - Bot token obtained from @BotFather.
 * @returns Object with success flag, bot metadata, or error message.
 */
export async function validateBotToken(
  token: string
): Promise<{ success: boolean; bot?: { id: number; username: string; first_name: string }; error?: string }> {
  try {
    const res = await fetch(botApiUrl(token, 'getMe'));
    const data = await res.json();
    if (!res.ok || !data.ok) {
      const message = data.description || `HTTP ${res.status}`;
      logger.warn(`[Telegram] getMe failed: ${message}`);
      return { success: false, error: message };
    }
    return {
      success: true,
      bot: {
        id: Number(data.result?.id) || 0,
        username: String(data.result?.username || ''),
        first_name: String(data.result?.first_name || ''),
      },
    };
  } catch (err: any) {
    logger.warn('[Telegram] validateBotToken error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Fetch basic information about a Telegram chat.
 * @param token - Bot token.
 * @param chatId - Chat ID or @channelusername.
 * @returns Object with success flag, chat metadata, or error message.
 */
export async function getChatInfo(
  token: string,
  chatId: string
): Promise<{ success: boolean; chat?: { id: number; type: string; title?: string; username?: string }; error?: string }> {
  try {
    const res = await fetch(botApiUrl(token, 'getChat'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      const message = data.description || `HTTP ${res.status}`;
      logger.warn(`[Telegram] getChat failed: ${message}`);
      return { success: false, error: message };
    }
    return {
      success: true,
      chat: {
        id: Number(data.result?.id) || 0,
        type: String(data.result?.type || ''),
        title: data.result?.title ? String(data.result.title) : undefined,
        username: data.result?.username ? String(data.result.username) : undefined,
      },
    };
  } catch (err: any) {
    logger.warn('[Telegram] getChatInfo error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Send a plain text message to a Telegram chat.
 */
async function sendTelegramTextMessage(
  token: string,
  chatId: string,
  text: string,
  options?: TelegramSendOptions
): Promise<{ success: boolean; messageId?: number; error?: string }> {
  try {
    const res = await fetch(botApiUrl(token, 'sendMessage'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        ...(options?.buttons?.length ? { reply_markup: buildInlineKeyboard(options.buttons) } : {}),
        ...(options?.businessConnectionId ? { business_connection_id: options.businessConnectionId } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      logger.warn(`[Telegram] sendMessage failed: ${data.description || `HTTP ${res.status}`}`);
      return { success: false, error: data.description || `HTTP ${res.status}` };
    }
    return { success: true, messageId: Number(data.result?.message_id) || 0 };
  } catch (err: any) {
    logger.warn('[Telegram] sendTextMessage error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Send a photo to a Telegram chat with a caption.
 */
async function sendTelegramPhoto(
  token: string,
  chatId: string,
  filePath: string,
  caption: string,
  options?: TelegramSendOptions
): Promise<{ success: boolean; messageId?: number; error?: string }> {
  try {
    const file = Bun.file(filePath);
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', caption);
    form.append('photo', new Blob([await file.arrayBuffer()], { type: file.type || 'image/jpeg' }), file.name || 'photo.jpg');
    if (options?.buttons?.length) form.append('reply_markup', JSON.stringify(buildInlineKeyboard(options.buttons)));
    if (options?.businessConnectionId) form.append('business_connection_id', options.businessConnectionId);

    const res = await fetch(botApiUrl(token, 'sendPhoto'), {
      method: 'POST',
      body: form,
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      logger.warn(`[Telegram] sendPhoto failed: ${data.description || `HTTP ${res.status}`}`);
      return { success: false, error: data.description || `HTTP ${res.status}` };
    }
    return { success: true, messageId: Number(data.result?.message_id) || 0 };
  } catch (err: any) {
    logger.warn('[Telegram] sendPhoto error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Low-level Telegram publishing helper.
 * @param account - Telegram account with decrypted bot_token and chat_id.
 * @param text - Message text/caption.
 * @param imagePath - Optional local image path to send as a photo.
 * @param options - Optional inline buttons and/or Business connection id (CW-112).
 * @returns Standard social post result.
 */
export async function sendTelegramMessage(
  account: { bot_token: string | null; chat_id: string | null; username?: string | null },
  text: string,
  imagePath?: string,
  options?: TelegramSendOptions
): Promise<SocialPostResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  if (!account.bot_token) return { success: false, error: 'Token de bot no configurado' };
  if (!account.chat_id) return { success: false, error: 'Chat ID no configurado' };

  const result = imagePath
    ? await sendTelegramPhoto(account.bot_token, account.chat_id, imagePath, text, options)
    : await sendTelegramTextMessage(account.bot_token, account.chat_id, text, options);

  if (!result.success) return { success: false, error: result.error };
  return {
    success: true,
    id: String(result.messageId),
    url: buildTelegramMessageUrl(account.username, result.messageId),
  };
}

/**
 * @summary Answer a callback query from an inline button (HITL flow).
 * @param token - Bot token.
 * @param callbackQueryId - callback_query id sent by Telegram.
 * @param text - Optional confirmation toast shown on the client.
 */
export async function answerTelegramCallbackQuery(
  token: string,
  callbackQueryId: string,
  text?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch(botApiUrl(token, 'answerCallbackQuery'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        ...(text ? { text } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { success: false, error: data.description || `HTTP ${res.status}` };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary Validate a Telegram Business connection (Business Bots, Bot API 7.2+).
 * @param token - Bot token.
 * @param businessConnectionId - Business connection id obtained from the Business account.
 * @returns Connection metadata or error.
 */
export async function getBusinessConnectionInfo(
  token: string,
  businessConnectionId: string
): Promise<{ success: boolean; connection?: { id: string; userId?: number; date?: number; rights?: any }; error?: string }> {
  try {
    const res = await fetch(botApiUrl(token, 'getBusinessConnection'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_connection_id: businessConnectionId }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      const message = data.description || `HTTP ${res.status}`;
      logger.warn(`[Telegram] getBusinessConnection failed: ${message}`);
      return { success: false, error: message };
    }
    return {
      success: true,
      connection: {
        id: String(data.result?.id || ''),
        userId: data.result?.user_chat_id ? Number(data.result.user_chat_id) : undefined,
        date: data.result?.date ? Number(data.result.date) : undefined,
        rights: data.result?.rights,
      },
    };
  } catch (err: any) {
    logger.warn('[Telegram] getBusinessConnectionInfo error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * @summary Send a draft to the chat with inline approve/reject buttons (HITL).
 * @param account - Telegram account.
 * @param itemId - Social inbox item id, embedded in the callback_data.
 * @param text - Draft content.
 * @param imagePath - Optional local image path preview.
 * @returns Standard social post result (the approval request message).
 */
export async function sendTelegramHitlApproval(
  account: { bot_token: string | null; chat_id: string | null; username?: string | null },
  itemId: number,
  text: string,
  imagePath?: string
): Promise<SocialPostResult> {
  const buttons: TelegramInlineButton[] = [
    { text: '✅ Aprobar y publicar', callback_data: `hitl:${itemId}:approve` },
    { text: '❌ Rechazar', callback_data: `hitl:${itemId}:reject` },
  ];
  return sendTelegramMessage(
    account,
    `📝 Borrador pendiente de aprobación:\n\n${text}`,
    imagePath,
    { buttons }
  );
}

/**
 * Publish a draft to Telegram.
 *
 * Mirrors the connector signature used by the central publisher in index.ts,
 * so the Lead can wire it the same way as publishToBluesky/publishToMastodon.
 *
 * CW-112: with the telegram_hitl_approval toggle ON (DEFAULT_OFF), the draft
 * is NOT published directly: it is queued as a pending review item in the
 * social inbox and sent to the chat with inline approve/reject buttons. The
 * webhook POST /webhooks/telegram publishes or discards it when an operator
 * taps a button. With the toggle OFF the behavior is the historical one.
 *
 * @param draft - Draft object with content and optional hero_image.
 * @param account - TelegramAccount record.
 * @param includeImage - Whether to attach the draft hero image.
 * @param options - Optional Business connection id for Business Bots.
 * @returns Standard social post result.
 */
export async function publishToTelegram(
  draft: { id?: number; content: string; hero_image?: string | null },
  account: { id?: number; bot_token: string | null; chat_id: string | null; username?: string | null; status?: string },
  includeImage = false,
  options?: { businessConnectionId?: string }
): Promise<SocialPostResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de Telegram no activa' };

  let imagePath: string | undefined;
  if (includeImage && draft.hero_image) {
    imagePath = draft.hero_image;
  }

  // CW-112: HITL — la aprobación la da un humano con los botones inline.
  if (isTelegramHitlApprovalEnabled() && account.id) {
    const item = createSocialInboxItem({
      channel: 'telegram',
      account_id: Number(account.id),
      external_item_id: `hitl:${Date.now()}`,
      item_type: 'review',
      status: 'pending',
      content: draft.content,
      url: null,
      author_name: null,
      author_handle: null,
      replied_with_publication_id: null,
      raw_json: JSON.stringify({
        draft: { id: draft.id ?? null, content: draft.content, hero_image: draft.hero_image ?? null },
        include_image: includeImage,
      }),
      sentiment: null,
      sentiment_score: null,
      priority: null,
      suggested_reply: null,
    });
    const request = await sendTelegramHitlApproval(account, item.id, draft.content, imagePath);
    if (!request.success) {
      return { success: false, error: `No se pudo enviar la solicitud de aprobación: ${request.error}` };
    }
    logger.info(`[Telegram] Borrador ${draft.id ?? 'nuevo'} enviado a aprobación HITL (item #${item.id})`);
    return { success: true, id: `review:${item.id}`, url: request.url };
  }

  return sendTelegramMessage(account, draft.content, imagePath, options);
}

/**
 * Test a Telegram account connection by validating the token and reading chat info.
 * @param account - TelegramAccount record.
 * @returns Object with success flag, human-readable message, and optional error.
 */
export async function testTelegramConnection(account: {
  bot_token: string | null;
  chat_id: string | null;
  business_connection_id?: string | null;
}): Promise<{ success: boolean; message: string; error?: string }> {
  if (!account.bot_token) {
    return { success: false, message: 'Token de bot no configurado', error: 'missing_bot_token' };
  }
  if (!account.chat_id) {
    return { success: false, message: 'Chat ID no configurado', error: 'missing_chat_id' };
  }

  const tokenCheck = await validateBotToken(account.bot_token);
  if (!tokenCheck.success) {
    return { success: false, message: 'No se pudo validar el token del bot', error: tokenCheck.error };
  }

  const chatCheck = await getChatInfo(account.bot_token, account.chat_id);
  if (!chatCheck.success) {
    return { success: false, message: 'No se pudo leer el chat de Telegram', error: chatCheck.error };
  }

  // CW-112: si la cuenta usa un Business Bot, validamos también la conexión de negocio.
  if (account.business_connection_id) {
    const businessCheck = await getBusinessConnectionInfo(account.bot_token, account.business_connection_id);
    if (!businessCheck.success) {
      return { success: false, message: 'No se pudo validar la conexión de Telegram Business', error: businessCheck.error };
    }
    return {
      success: true,
      message: `Conexión OK · @${tokenCheck.bot?.username || 'bot'} → ${chatCheck.chat?.title || chatCheck.chat?.username || account.chat_id} · Business (${businessCheck.connection?.id || account.business_connection_id})`,
    };
  }

  return {
    success: true,
    message: `Conexión OK · @${tokenCheck.bot?.username || 'bot'} → ${chatCheck.chat?.title || chatCheck.chat?.username || account.chat_id}`,
  };
}
