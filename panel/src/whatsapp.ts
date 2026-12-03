import { logger } from './logger';

const WHATSAPP_API_BASE = 'https://graph.facebook.com/v19.0';

export interface WhatsAppSendResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export interface WhatsAppTemplate {
  name: string;
  category?: string;
  language?: string;
  status?: string;
  id?: string;
}

export interface WhatsAppTemplatesResult {
  success: boolean;
  templates?: WhatsAppTemplate[];
  error?: string;
}

export interface WhatsAppInboundItem {
  id: string;
  from: string;
  to: string;
  type: 'text' | 'image' | 'video' | 'audio' | 'document' | 'location' | 'unknown';
  timestamp: string;
  body?: string;
  mediaId?: string;
  mimeType?: string;
  caption?: string;
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  raw: Record<string, any>;
}

export interface WhatsAppWebhookResult {
  items: WhatsAppInboundItem[];
}

export interface WhatsAppConnectionTestResult {
  success: boolean;
  message: string;
  error?: string;
}

function authHeaders(accessToken: string) {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
}

export function formatApiError(data: any, status: number): string {
  if (data?.error?.message) return `WhatsApp API error ${status}: ${data.error.message}`;
  if (data?.error_description) return `WhatsApp API error ${status}: ${data.error_description}`;
  if (data?.error)
    return `WhatsApp API error ${status}: ${typeof data.error === 'string' ? data.error : JSON.stringify(data.error)}`;
  return `WhatsApp API error ${status}`;
}

export async function sendWhatsAppTextMessage(
  accessToken: string,
  phoneNumberId: string,
  to: string,
  text: string
): Promise<WhatsAppSendResult> {
  try {
    if (!accessToken || !phoneNumberId) {
      return { success: false, error: 'Faltan access_token o phone_number_id' };
    }
    if (!to) {
      return { success: false, error: 'El destinatario (to) es obligatorio' };
    }
    const body = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: sanitizePhoneNumber(to),
      type: 'text',
      text: { body: text || '' },
    };

    const res = await fetch(`${WHATSAPP_API_BASE}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }

    return { success: true, messageId: data.messages?.[0]?.id };
  } catch (err: any) {
    logger.error('[whatsapp] Error enviando mensaje de texto:', err.message);
    return { success: false, error: err.message };
  }
}

export async function sendWhatsAppTemplateMessage(
  accessToken: string,
  phoneNumberId: string,
  to: string,
  templateName: string,
  languageCode = 'es'
): Promise<WhatsAppSendResult> {
  try {
    if (!accessToken || !phoneNumberId) {
      return { success: false, error: 'Faltan access_token o phone_number_id' };
    }
    if (!to) {
      return { success: false, error: 'El destinatario (to) es obligatorio' };
    }
    if (!templateName) {
      return { success: false, error: 'El nombre del template es obligatorio' };
    }

    const body = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: sanitizePhoneNumber(to),
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
      },
    };

    const res = await fetch(`${WHATSAPP_API_BASE}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }

    return { success: true, messageId: data.messages?.[0]?.id };
  } catch (err: any) {
    logger.error('[whatsapp] Error enviando template:', err.message);
    return { success: false, error: err.message };
  }
}

export async function listWhatsAppTemplates(
  accessToken: string,
  businessAccountId: string
): Promise<WhatsAppTemplatesResult> {
  try {
    if (!accessToken || !businessAccountId) {
      return { success: false, error: 'Faltan access_token o business_account_id' };
    }

    const res = await fetch(`${WHATSAPP_API_BASE}/${businessAccountId}/message_templates?limit=100`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }

    const templates: WhatsAppTemplate[] = (data.data || []).map((t: any) => ({
      name: String(t.name || ''),
      category: t.category,
      language: t.language,
      status: t.status,
      id: t.id,
    }));

    return { success: true, templates };
  } catch (err: any) {
    logger.error('[whatsapp] Error listando templates:', err.message);
    return { success: false, error: err.message };
  }
}

export async function testWhatsAppConnection(account: {
  access_token: string;
  phone_number_id?: string | null;
  business_account_id?: string | null;
}): Promise<WhatsAppConnectionTestResult> {
  if (!account.access_token) {
    return { success: false, message: 'Cuenta sin token de acceso', error: 'Falta access_token' };
  }
  if (!account.phone_number_id) {
    return { success: false, message: 'Falta phone_number_id', error: 'Falta phone_number_id' };
  }

  try {
    const res = await fetch(`${WHATSAPP_API_BASE}/${account.phone_number_id}`, {
      headers: { Authorization: `Bearer ${account.access_token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      return { success: false, message: 'No se pudo conectar con WhatsApp Business', error: formatApiError(data, res.status) };
    }
    return { success: true, message: `Conexión OK · ${data.display_phone_number || account.phone_number_id}` };
  } catch (err: any) {
    return { success: false, message: 'Error de conexión con WhatsApp Business', error: err.message };
  }
}

export function parseWhatsAppWebhook(payload: Record<string, any>): WhatsAppWebhookResult {
  const items: WhatsAppInboundItem[] = [];

  try {
    const entries = payload?.entry || [];
    for (const entry of entries) {
      const changes = entry?.changes || [];
      for (const change of changes) {
        const value = change?.value || {};
        const messages = value?.messages || [];
        const metadata = value?.metadata || {};
        const to = metadata?.display_phone_number || '';

        for (const msg of messages) {
          const from = msg?.from || '';
          const type = msg?.type || 'unknown';
          const timestamp = msg?.timestamp ? new Date(Number(msg.timestamp) * 1000).toISOString() : new Date().toISOString();
          const id = msg?.id || `${from}-${timestamp}`;

          const item: WhatsAppInboundItem = {
            id,
            from,
            to,
            type: normalizeMessageType(type),
            timestamp,
            raw: msg,
          };

          if (type === 'text' && msg.text?.body) {
            item.body = msg.text.body;
          } else if (type === 'image') {
            item.mediaId = msg.image?.id;
            item.mimeType = msg.image?.mime_type;
            item.caption = msg.image?.caption;
          } else if (type === 'video') {
            item.mediaId = msg.video?.id;
            item.mimeType = msg.video?.mime_type;
            item.caption = msg.video?.caption;
          } else if (type === 'audio' || type === 'voice') {
            item.mediaId = msg.audio?.id || msg.voice?.id;
            item.mimeType = msg.audio?.mime_type || msg.voice?.mime_type;
          } else if (type === 'document') {
            item.mediaId = msg.document?.id;
            item.mimeType = msg.document?.mime_type;
            item.caption = msg.document?.caption;
          } else if (type === 'location') {
            item.location = {
              latitude: msg.location?.latitude,
              longitude: msg.location?.longitude,
              name: msg.location?.name,
              address: msg.location?.address,
            };
          } else if (msg[type]?.body) {
            item.body = msg[type].body;
          }

          items.push(item);
        }
      }
    }
  } catch (err: any) {
    logger.error('[whatsapp] Error parseando webhook:', err.message);
  }

  return { items };
}

function normalizeMessageType(type: string): WhatsAppInboundItem['type'] {
  switch (type) {
    case 'text':
      return 'text';
    case 'image':
      return 'image';
    case 'video':
      return 'video';
    case 'audio':
    case 'voice':
      return 'audio';
    case 'document':
      return 'document';
    case 'location':
      return 'location';
    default:
      return 'unknown';
  }
}

function sanitizePhoneNumber(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}
