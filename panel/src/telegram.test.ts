/**
 * telegram.test.ts - Tests for the Telegram Bot API connector.
 *
 * Validates bot token verification, chat info retrieval, text publishing,
 * and connection testing by mocking global fetch.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  validateBotToken,
  getChatInfo,
  sendTelegramMessage,
  publishToTelegram,
  testTelegramConnection,
  answerTelegramCallbackQuery,
  getBusinessConnectionInfo,
  isTelegramHitlApprovalEnabled,
} from './telegram';
import { db, setFeatureOverride, clearFeatureOverrides } from './db';

/** Reference to the unmocked global fetch for restoration. */
const originalFetch = global.fetch;

/**
 * Telegram connector - Tests for the Telegram Bot API publishing flow.
 *
 * Covers token validation, chat info retrieval, text publishing, and the
 * connection test helper.
 */
describe('Telegram connector', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
    // CW-112: cada test arranca sin overrides de módulos ni ítems de bandeja.
    clearFeatureOverrides();
    db.prepare('DELETE FROM social_inbox_items').run();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('validateBotToken valida un token correcto', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        ok: true,
        result: { id: 123456, username: 'comway_bot', first_name: 'Comway Bot' },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await validateBotToken('token123');
    expect(result.success).toBe(true);
    expect(result.bot?.username).toBe('comway_bot');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://api.telegram.org/bottoken123/getMe');
  });

  it('validateBotToken maneja token inválido', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ ok: false, description: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await validateBotToken('bad-token');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Unauthorized');
  });

  it('getChatInfo lee información del chat', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        ok: true,
        result: { id: -1001234567890, type: 'channel', title: 'Comway Novedades', username: 'comway_novedades' },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await getChatInfo('token123', '@comway_novedades');
    expect(result.success).toBe(true);
    expect(result.chat?.title).toBe('Comway Novedades');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://api.telegram.org/bottoken123/getChat');
    expect(call.init?.method).toBe('POST');
    const body = JSON.parse(call.init?.body as string);
    expect(body.chat_id).toBe('@comway_novedades');
  });

  it('sendTelegramMessage envía texto', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        ok: true,
        result: { message_id: 42 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await sendTelegramMessage(
      { bot_token: 'token123', chat_id: '-1001234567890', username: 'comway_novedades' },
      'Hola Telegram'
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('42');
    expect(result.url).toBe('https://t.me/comway_novedades/42');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://api.telegram.org/bottoken123/sendMessage');
    expect(call.init?.method).toBe('POST');
    const body = JSON.parse(call.init?.body as string);
    expect(body.chat_id).toBe('-1001234567890');
    expect(body.text).toBe('Hola Telegram');
  });

  it('sendTelegramMessage rechaza falta de token', async () => {
    const result = await sendTelegramMessage({ bot_token: null, chat_id: '-1001234567890' }, 'Hola');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Token');
  });

  it('sendTelegramMessage rechaza falta de chat_id', async () => {
    const result = await sendTelegramMessage({ bot_token: 'token123', chat_id: null }, 'Hola');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Chat ID');
  });

  it('publishToTelegram publica un borrador de texto', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await publishToTelegram(
      { content: 'Novedades de la semana' },
      { bot_token: 'token123', chat_id: '-1001234567890', username: 'comway_novedades', status: 'active' }
    );
    expect(result.success).toBe(true);
    expect(result.id).toBe('99');
  });

  it('publishToTelegram rechaza cuenta inactiva', async () => {
    const result = await publishToTelegram(
      { content: 'Novedades' },
      { bot_token: 'token123', chat_id: '-1001234567890', username: 'comway_novedades', status: 'inactive' }
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('no activa');
  });

  it('testTelegramConnection verifica token y chat', async () => {
    let callIndex = 0;
    (global.fetch as any) = async () => {
      callIndex++;
      if (callIndex === 1) {
        return new Response(JSON.stringify({ ok: true, result: { id: 1, username: 'comway_bot', first_name: 'Comway Bot' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, result: { id: -1001234567890, type: 'channel', title: 'Comway Novedades' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await testTelegramConnection({ bot_token: 'token123', chat_id: '-1001234567890' });
    expect(result.success).toBe(true);
    expect(result.message).toContain('Conexión OK');
    expect(result.message).toContain('Comway Novedades');
  });

  it('testTelegramConnection detecta token inválido', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ ok: false, description: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await testTelegramConnection({ bot_token: 'bad-token', chat_id: '-1001234567890' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Unauthorized');
  });

  it('sendTelegramMessage adjunta botones inline (reply_markup)', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 55 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await sendTelegramMessage(
      { bot_token: 'token123', chat_id: '-1001234567890', username: 'canal' },
      'Mensaje con botones',
      undefined,
      { buttons: [
        { text: 'Ver más', url: 'https://example.com' },
        { text: 'Aprobar', callback_data: 'hitl:1:approve' },
      ] }
    );
    expect(result.success).toBe(true);
    const body = JSON.parse(fetchCalls[0].init?.body as string);
    expect(body.reply_markup.inline_keyboard).toHaveLength(2);
    expect(body.reply_markup.inline_keyboard[0][0].url).toBe('https://example.com');
    expect(body.reply_markup.inline_keyboard[1][0].callback_data).toBe('hitl:1:approve');
  });

  it('answerTelegramCallbackQuery confirma el tap del botón', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await answerTelegramCallbackQuery('token123', 'cbq_1', '✅ Publicado');
    expect(result.success).toBe(true);
    expect(fetchCalls[0].url).toBe('https://api.telegram.org/bottoken123/answerCallbackQuery');
    const body = JSON.parse(fetchCalls[0].init?.body as string);
    expect(body.callback_query_id).toBe('cbq_1');
    expect(body.text).toBe('✅ Publicado');
  });

  it('getBusinessConnectionInfo valida una conexión de Business', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({
        ok: true,
        result: { id: 'bc_1', user_chat_id: 99, date: 1750000000, rights: {} },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await getBusinessConnectionInfo('token123', 'bc_1');
    expect(result.success).toBe(true);
    expect(result.connection?.id).toBe('bc_1');
    expect(result.connection?.userId).toBe(99);
    expect(fetchCalls[0].url).toBe('https://api.telegram.org/bottoken123/getBusinessConnection');
    expect(JSON.parse(fetchCalls[0].init?.body as string).business_connection_id).toBe('bc_1');
  });

  it('getBusinessConnectionInfo maneja conexión inválida', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ ok: false, description: 'Business connection not found' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await getBusinessConnectionInfo('token123', 'bc_bad');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Business connection not found');
  });

  it('testTelegramConnection valida también la conexión Business', async () => {
    let callIndex = 0;
    (global.fetch as any) = async () => {
      callIndex++;
      if (callIndex === 1) {
        return new Response(JSON.stringify({ ok: true, result: { id: 1, username: 'comway_bot', first_name: 'Bot' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (callIndex === 2) {
        return new Response(JSON.stringify({ ok: true, result: { id: -1001, type: 'channel', title: 'Canal' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, result: { id: 'bc_1', user_chat_id: 99 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await testTelegramConnection({ bot_token: 'token123', chat_id: '-1001', business_connection_id: 'bc_1' });
    expect(result.success).toBe(true);
    expect(result.message).toContain('Business');
    expect(result.message).toContain('bc_1');
  });

  it('toggle telegram_hitl_approval apagado por defecto y activo con override', () => {
    expect(isTelegramHitlApprovalEnabled()).toBe(false);
    setFeatureOverride('telegram_hitl_approval', true);
    expect(isTelegramHitlApprovalEnabled()).toBe(true);
  });

  it('con HITL activo publicar encola la aprobación con botones inline', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 77 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    setFeatureOverride('telegram_hitl_approval', true);
    const result = await publishToTelegram(
      { id: 5, content: 'Borrador HITL' },
      { id: 1, bot_token: 'token123', chat_id: '-1001', username: 'canal', status: 'active' }
    );
    expect(result.success).toBe(true);
    const reviewId = result.id!;
    expect(reviewId).toMatch(/^review:\d+$/);

    // El mensaje enviado trae los botones inline de aprobación.
    const body = JSON.parse(fetchCalls[0].init?.body as string);
    const flat = body.reply_markup.inline_keyboard.flat();
    expect(flat.some((b: any) => b.callback_data === `${reviewId.replace('review:', 'hitl:')}:approve`)).toBe(true);
    expect(flat.some((b: any) => b.text.includes('Rechazar'))).toBe(true);
    expect(body.text).toContain('Borrador HITL');

    // El ítem quedó pending en la bandeja con el borrador serializado.
    const itemId = parseInt(reviewId.split(':')[1], 10);
    const item = db.prepare('SELECT * FROM social_inbox_items WHERE id = ?').get(itemId) as any;
    expect(item.channel).toBe('telegram');
    expect(item.item_type).toBe('review');
    expect(item.status).toBe('pending');
    expect(JSON.parse(item.raw_json).draft.content).toBe('Borrador HITL');
  });
});
