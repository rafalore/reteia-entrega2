/**
 * whatsapp.test.ts - Unit tests for the WhatsApp Business API connector.
 *
 * Verifies outbound text and template messages, template listing, connection testing,
 * webhook parsing, and error formatting.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';

const {
  sendWhatsAppTextMessage,
  sendWhatsAppTemplateMessage,
  listWhatsAppTemplates,
  testWhatsAppConnection,
  parseWhatsAppWebhook,
  formatApiError,
} = await import('./whatsapp');

// Save the real fetch so each test can restore it in afterEach.
const originalFetch = global.fetch;

/**
 * WhatsApp Business connector - Tests the Meta WhatsApp Cloud API wrapper.
 *
 * Mocks global.fetch to inspect outgoing requests and responses for messages,
 * templates, connection checks, webhooks, and error formatting.
 */
describe('WhatsApp Business connector', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('sendWhatsAppTextMessage envía mensaje de texto', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ messages: [{ id: 'msg-123' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await sendWhatsAppTextMessage('token-123', 'phone-123', '5491112345678', 'Hola WhatsApp');
    expect(result.success).toBe(true);
    expect(result.messageId).toBe('msg-123');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://graph.facebook.com/v19.0/phone-123/messages');
    expect(call.init?.method).toBe('POST');
    const body = JSON.parse(call.init?.body as string);
    expect(body.messaging_product).toBe('whatsapp');
    expect(body.to).toBe('5491112345678');
    expect(body.type).toBe('text');
    expect(body.text.body).toBe('Hola WhatsApp');
  });

  it('sendWhatsAppTextMessage rechaza destinatario vacío', async () => {
    const result = await sendWhatsAppTextMessage('token', 'phone', '', 'Hola');
    expect(result.success).toBe(false);
    expect(result.error).toContain('destinatario');
  });

  it('sendWhatsAppTemplateMessage envía template', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify({ messages: [{ id: 'tpl-123' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await sendWhatsAppTemplateMessage('token-123', 'phone-123', '5491112345678', 'hello_world', 'es');
    expect(result.success).toBe(true);
    expect(result.messageId).toBe('tpl-123');

    const call = fetchCalls[0];
    const body = JSON.parse(call.init?.body as string);
    expect(body.type).toBe('template');
    expect(body.template.name).toBe('hello_world');
    expect(body.template.language.code).toBe('es');
  });

  it('sendWhatsAppTemplateMessage rechaza template vacío', async () => {
    const result = await sendWhatsAppTemplateMessage('token', 'phone', '5491112345678', '', 'es');
    expect(result.success).toBe(false);
    expect(result.error).toContain('template');
  });

  it('listWhatsAppTemplates lista templates', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url });
      return new Response(JSON.stringify({
        data: [
          { name: 'hello_world', language: 'es', status: 'APPROVED', category: 'MARKETING', id: 'tpl-1' },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const result = await listWhatsAppTemplates('token-123', 'business-123');
    expect(result.success).toBe(true);
    expect(result.templates).toHaveLength(1);
    expect(result.templates?.[0].name).toBe('hello_world');

    expect(fetchCalls[0].url).toContain('business-123/message_templates');
  });

  it('testWhatsAppConnection verifica número', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ display_phone_number: '+54 9 11 1234-5678' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await testWhatsAppConnection({ access_token: 'token', phone_number_id: 'phone-123' });
    expect(result.success).toBe(true);
    expect(result.message).toContain('Conexión OK');
  });

  it('testWhatsAppConnection detecta token inválido', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid token' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await testWhatsAppConnection({ access_token: 'token', phone_number_id: 'phone-123' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Invalid token');
  });

  it('parseWhatsAppWebhook extrae mensajes entrantes', () => {
    const payload = {
      entry: [{
        changes: [{
          value: {
            metadata: { display_phone_number: '5491111111111' },
            messages: [{
              id: 'wamid-1',
              from: '5491122222222',
              type: 'text',
              timestamp: '1700000000',
              text: { body: 'Hola, tengo una consulta' },
            }],
          },
        }],
      }],
    };

    const result = parseWhatsAppWebhook(payload);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe('wamid-1');
    expect(result.items[0].from).toBe('5491122222222');
    expect(result.items[0].to).toBe('5491111111111');
    expect(result.items[0].type).toBe('text');
    expect(result.items[0].body).toBe('Hola, tengo una consulta');
  });

  it('parseWhatsAppWebhook maneja payload vacío', () => {
    const result = parseWhatsAppWebhook({});
    expect(result.items).toHaveLength(0);
  });

  it('formatApiError devuelve mensaje legible', () => {
    expect(formatApiError({ error: { message: 'Algo falló' } }, 400)).toContain('Algo falló');
    expect(formatApiError({}, 500)).toContain('WhatsApp API error 500');
  });
});
