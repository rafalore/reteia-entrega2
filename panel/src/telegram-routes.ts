/**
 * telegram-routes.ts - Telegram bot account management and publishing routes.
 *
 * Provides CRUD endpoints for Telegram accounts (/admin/telegram) and the API
 * used by the editorial workflow to publish drafts through the Telegram Bot API.
 * Every create, update, delete, test, and publish action is audited through RBAC.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { config } from './config';
import {
  getAllTelegramAccounts,
  getTelegramAccountById,
  createTelegramAccount,
  updateTelegramAccount,
  deleteTelegramAccount,
  getDraftById,
  getSocialInboxItemById,
  updateSocialInboxItem,
} from './db';
import {
  testTelegramConnection,
  publishToTelegram,
  sendTelegramMessage,
  answerTelegramCallbackQuery,
} from './telegram';
import { telegramAccountsPage, telegramAccountFormPage, telegramAccountDetailPage } from './telegram-views';
import { audit } from './rbac';

/**
 * Redirect to an admin path with a flash message.
 */
function redirectWithMessage(c: any, path: string, message: string, isError = false) {
  return c.redirect(`${path}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * Register Telegram account management and publishing routes.
 */
export function registerTelegramRoutes(
  app: Hono,
  requireAuth: any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  app.get('/admin/telegram', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, telegramAccountsPage(user, getAllTelegramAccounts(), message, isError));
  }, 'telegram.view'));

  app.get('/admin/telegram/new', requireAuth(async (c: any, user: any) => {
    return renderHtml(c, telegramAccountFormPage(user));
  }, 'telegram.manage'));

  app.get('/admin/telegram/:id/edit', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTelegramAccountById(id);
    if (!account) return c.redirect('/admin/telegram');
    return renderHtml(c, telegramAccountFormPage(user, account));
  }, 'telegram.manage'));

  app.get('/admin/telegram/:id', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTelegramAccountById(id);
    if (!account) return c.redirect('/admin/telegram');
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, telegramAccountDetailPage(user, account, message, isError));
  }, 'telegram.view'));

  app.post('/admin/telegram', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const name = String(body.name || '').trim();
    const botToken = String(body.bot_token || '').trim();
    const chatId = String(body.chat_id || '').trim();
    const username = String(body.username || '').trim().replace(/^@/, '');
    const status = String(body.status || 'active') as 'active' | 'inactive' | 'expired';

    if (!name || !botToken || !chatId) {
      return renderHtml(c, telegramAccountFormPage(user, undefined, 'Nombre, bot token y chat ID son obligatorios.', true), 400);
    }

    try {
      const account = createTelegramAccount({ name, botToken, chatId, username, status });
      audit(c, 'create', 'telegram_account', account.id, `Cuenta Telegram ${name} creada`);
      return redirectWithMessage(c, '/admin/telegram', `Cuenta "${name}" creada.`);
    } catch (err: any) {
      return renderHtml(c, telegramAccountFormPage(user, undefined, err.message || 'No se pudo crear la cuenta.', true), 400);
    }
  }, 'telegram.manage'));

  app.post('/admin/telegram/:id', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const body = await c.req.parseBody();
    const name = String(body.name || '').trim();
    const botToken = String(body.bot_token || '').trim();
    const chatId = String(body.chat_id || '').trim();
    const username = String(body.username || '').trim().replace(/^@/, '');
    const status = String(body.status || 'active') as 'active' | 'inactive' | 'expired';

    if (!name || !chatId) {
      return renderHtml(c, telegramAccountFormPage(user, getTelegramAccountById(id), 'Nombre y chat ID son obligatorios.', true), 400);
    }

    updateTelegramAccount(id, {
      name,
      bot_token: botToken || undefined,
      chat_id: chatId,
      username: username || null,
      status,
    });
    audit(c, 'update', 'telegram_account', id, `Cuenta Telegram ${name} actualizada`);
    return redirectWithMessage(c, '/admin/telegram', `Cuenta "${name}" actualizada.`);
  }, 'telegram.manage'));

  app.post('/admin/telegram/:id/delete', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    deleteTelegramAccount(id);
    audit(c, 'delete', 'telegram_account', id, 'Cuenta Telegram eliminada');
    return redirectWithMessage(c, '/admin/telegram', 'Cuenta eliminada.');
  }, 'telegram.manage'));

  app.post('/admin/telegram/:id/test', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTelegramAccountById(id);
    if (!account) {
      return redirectWithMessage(c, '/admin/telegram', 'Cuenta no encontrada.', true);
    }

    const result = await testTelegramConnection(account);
    audit(c, 'test', 'telegram_account', id, result.success ? 'Test OK' : `Error: ${result.error}`);
    return redirectWithMessage(
      c,
      `/admin/telegram/${id}`,
      result.success ? result.message : `Error de conexión: ${result.error}`,
      !result.success
    );
  }, 'telegram.manage'));

  app.post('/admin/api/telegram/publish', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const draftId = parseInt(String(body.draft_id || '0'));
    const accountId = parseInt(String(body.account_id || '0'));
    const includeImage = body.include_image === '1' || body.include_image === 'true';
    // CW-112: Business Bots — conexión de negocio opcional para publicar en modo Business.
    const businessConnectionId = String(body.business_connection_id || '').trim() || undefined;

    if (!draftId || !accountId) {
      return c.json({ error: 'draft_id y account_id son obligatorios' }, 400);
    }

    const draft = getDraftById(draftId);
    if (!draft) return c.json({ error: 'Borrador no encontrado' }, 404);

    const account = getTelegramAccountById(accountId);
    if (!account) return c.json({ error: 'Cuenta de Telegram no encontrada' }, 404);

    const result = await publishToTelegram(draft, account, includeImage, { businessConnectionId });

    audit(
      c,
      result.success ? 'publish' : 'publish_error',
      'telegram_post',
      draftId,
      result.success ? `Publicado en Telegram: ${account.name}` : `Error: ${result.error}`
    );

    return c.json({
      success: result.success,
      id: result.id,
      url: result.url,
      error: result.error,
    });
  }, 'telegram.publish'));

  /**
   * POST /webhooks/telegram - Telegram Bot API webhook (CW-112).
   *
   * Public endpoint called by Telegram when an operator taps an inline HITL
   * button (approve/reject). Protected by the X-Telegram-Bot-Api-Secret-Token
   * header, verified against TELEGRAM_WEBHOOK_SECRET. The approval decision is
   * always a human tap; the webhook only executes it.
   */
  app.post('/webhooks/telegram', async (c: any) => {
    if (!config.telegram.webhookSecret) {
      return c.json({ error: 'Webhook no configurado (falta TELEGRAM_WEBHOOK_SECRET)' }, 503);
    }
    if (c.req.header('x-telegram-bot-api-secret-token') !== config.telegram.webhookSecret) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const update = await c.req.json().catch(() => null);
    const cb = update?.callback_query;
    if (!cb || typeof cb.data !== 'string') return c.json({ ok: true });

    const match = /^hitl:(\d+):(approve|reject)$/.exec(cb.data);
    if (!match) return c.json({ ok: true });
    const itemId = parseInt(match[1], 10);
    const action = match[2];

    const item = getSocialInboxItemById(itemId);
    const account = item ? getTelegramAccountById(item.account_id) : undefined;
    if (!item || !account?.bot_token) return c.json({ ok: true });

    if (item.status !== 'pending') {
      await answerTelegramCallbackQuery(account.bot_token, String(cb.id), 'Esta solicitud ya fue procesada.');
      return c.json({ ok: true });
    }

    if (action === 'reject') {
      updateSocialInboxItem(itemId, { status: 'archived' });
      audit(c, 'reject', 'telegram_hitl', itemId, 'Borrador rechazado desde botón inline de Telegram');
      await answerTelegramCallbackQuery(account.bot_token, String(cb.id), '❌ Borrador rechazado.');
      return c.json({ ok: true });
    }

    // approve: publicar el borrador guardado en el ítem de la bandeja.
    let raw: any = {};
    try { raw = JSON.parse(item.raw_json || '{}'); } catch {}
    const draft = raw.draft || {};
    const imagePath = raw.include_image ? draft.hero_image || undefined : undefined;
    const result = await sendTelegramMessage(account, draft.content || item.content || '', imagePath);

    if (result.success) {
      updateSocialInboxItem(itemId, { status: 'replied' });
      audit(c, 'approve', 'telegram_hitl', itemId, `Borrador aprobado y publicado en Telegram (mensaje ${result.id})`);
      await answerTelegramCallbackQuery(account.bot_token, String(cb.id), '✅ Publicado en Telegram.');
    } else {
      audit(c, 'publish_error', 'telegram_hitl', itemId, `Error publicando borrador aprobado: ${result.error}`);
      await answerTelegramCallbackQuery(account.bot_token, String(cb.id), `Error al publicar: ${result.error || 'desconocido'}`);
    }
    return c.json({ ok: true });
  });
}
