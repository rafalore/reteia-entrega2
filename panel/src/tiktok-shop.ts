/*
 * panel/src/tiktok-shop.ts
 *
 * TikTok Shop connector (scaffold, opt-in).
 *
 * Purpose:
 *   Read products, orders and fulfillment from the TikTok Shop Partner API
 *   and route every write action (order status updates) through a human
 *   approval step (HITL) in the unified social inbox.
 *
 * Responsibilities:
 *   - Gate everything behind the `tiktok_shop` feature toggle (DEFAULT_OFF).
 *   - Sign Partner API requests (sign V2: HMAC-SHA256 of app_secret over
 *     `app_key|timestamp|body`) and send them with x-tts-* headers.
 *   - Read-only endpoints: products, orders, order fulfillment.
 *   - HITL writes: `requestTiktokShopOrderStatusUpdate()` only queues a
 *     pending review item; `approveTiktokShopOrderStatusUpdate()` executes
 *     the actual API call after a human approves it.
 *   - Map 429 (rate limit) and 422 (rejected payload) refusals to clear
 *     error messages.
 *
 * Related files:
 *   - panel/src/config.ts         TikTok Shop app key/secret.
 *   - panel/src/db.ts             Feature overrides + social inbox items.
 *   - panel/src/logger.ts         Structured logging.
 *   - panel/docs/guides/TIKTOK_SHOP.md  Partner approval path (required).
 */

import { createHmac } from 'crypto';
import { config } from './config';
import { logger } from './logger';
import {
  createSocialInboxItem,
  getFeatureOverride,
  getSocialInboxItemById,
  updateSocialInboxItem,
} from './db';

const TIKTOK_SHOP_API_BASE = 'https://open-api.tiktokglobalshop.com';

/**
 * @summary Check whether the TikTok Shop module is enabled.
 * @returns True only when the tiktok_shop feature override is on.
 */
export function isTiktokShopEnabled(): boolean {
  return getFeatureOverride('tiktok_shop') === true;
}

/**
 * @summary Build a Partner API sign V2 for a TikTok Shop request.
 * @param appKey - TikTok Shop app key.
 * @param timestamp - Request timestamp (milliseconds).
 * @param body - Exact request body string being signed (empty for GET).
 * @returns Hex HMAC-SHA256 signature, or null when the app secret is missing.
 */
export function buildTiktokShopSignV2(appKey: string, timestamp: string, body: string): string | null {
  const secret = config.tiktokShop.appSecret;
  if (!secret) return null;
  return createHmac('sha256', secret).update(`${appKey}|${timestamp}|${body}`).digest('hex');
}

/**
 * @summary Send a signed request to the TikTok Shop Partner API.
 * @param method - HTTP method (GET/POST).
 * @param path - API path including query string (e.g. `/products?page_size=10`).
 * @param rawBody - JSON body string (ignored for GET).
 * @returns Parsed response data, or a clear refusal error.
 *
 * CW-120: scaffold del conector. El toggle tiktok_shop (DEFAULT_OFF) se
 * valida en las funciones públicas, no acá, para que los tests puedan
 * ejercitar el cliente directo.
 */
async function tiktokShopRequest(
  method: 'GET' | 'POST',
  path: string,
  rawBody?: string
): Promise<{ success: boolean; data?: any; error?: string }> {
  const appKey = config.tiktokShop.appKey;
  if (!appKey || !config.tiktokShop.appSecret) {
    return { success: false, error: 'Credenciales de TikTok Shop no configuradas (TIKTOK_SHOP_APP_KEY / TIKTOK_SHOP_APP_SECRET)' };
  }
  const body = method === 'GET' ? '' : (rawBody ?? '{}');
  const timestamp = String(Date.now());
  const sign = buildTiktokShopSignV2(appKey, timestamp, body);
  try {
    const res = await fetch(`${TIKTOK_SHOP_API_BASE}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-tts-app-key': appKey,
        'x-tts-timestamp': timestamp,
        'x-tts-signature': sign ?? '',
      },
      body: method === 'GET' ? undefined : body,
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* respuesta no JSON: se reporta como texto crudo */
    }
    if (res.status === 429) {
      return { success: false, error: 'TikTok Shop rate limit (HTTP 429): reintentá más tarde.' };
    }
    if (res.status === 422) {
      return { success: false, error: `TikTok Shop rechazó la solicitud (HTTP 422): ${data?.message || text || 'payload inválido'}` };
    }
    if (!res.ok) {
      return { success: false, error: `TikTok Shop HTTP ${res.status}: ${data?.message || text || res.statusText}` };
    }
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary List TikTok Shop products (read-only).
 * @param opts - Optional page size and pagination cursor.
 * @returns Product list payload from the Partner API, or error.
 * @example
 *   const { data } = await getTiktokShopProducts({ pageSize: 20 });
 */
export async function getTiktokShopProducts(opts?: { pageSize?: number; cursor?: string }): Promise<{
  success: boolean;
  data?: any;
  error?: string;
}> {
  if (!isTiktokShopEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "TikTok Shop (Partner API)".' };
  }
  const qs = new URLSearchParams();
  if (opts?.pageSize) qs.set('page_size', String(opts.pageSize));
  if (opts?.cursor) qs.set('cursor', opts.cursor);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return tiktokShopRequest('GET', `/products${suffix}`);
}

/**
 * @summary List TikTok Shop orders (read-only).
 * @param opts - Optional page size and pagination cursor.
 * @returns Order list payload from the Partner API, or error.
 * @example
 *   const { data } = await getTiktokShopOrders({ pageSize: 20 });
 */
export async function getTiktokShopOrders(opts?: { pageSize?: number; cursor?: string }): Promise<{
  success: boolean;
  data?: any;
  error?: string;
}> {
  if (!isTiktokShopEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "TikTok Shop (Partner API)".' };
  }
  const qs = new URLSearchParams();
  if (opts?.pageSize) qs.set('page_size', String(opts.pageSize));
  if (opts?.cursor) qs.set('cursor', opts.cursor);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return tiktokShopRequest('GET', `/orders${suffix}`);
}

/**
 * @summary Fetch fulfillment/shipping details for one TikTok Shop order (read-only).
 * @param orderId - TikTok Shop order id.
 * @returns Fulfillment payload from the Partner API, or error.
 * @example
 *   const { data } = await getTiktokShopFulfillment('5760...');
 */
export async function getTiktokShopFulfillment(orderId: string): Promise<{
  success: boolean;
  data?: any;
  error?: string;
}> {
  if (!isTiktokShopEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "TikTok Shop (Partner API)".' };
  }
  if (!orderId) return { success: false, error: 'Se requiere orderId de TikTok Shop' };
  return tiktokShopRequest('GET', `/orders/${encodeURIComponent(orderId)}/fulfillment`);
}

/**
 * @summary HITL step 1: queue an order status update as a pending review item.
 *
 * CW-120: las escrituras a la Partner API nunca se ejecutan directo. Esta
 * función solo encola un ítem `review` en social_inbox_items; una persona lo
 * aprueba con `approveTiktokShopOrderStatusUpdate`, que es quien llama a la API.
 *
 * @param account - Linked TikTok account (needs id).
 * @param orderId - TikTok Shop order id.
 * @param newStatus - Desired order status (e.g. 'SHIPPED').
 * @param note - Optional operator note.
 * @returns The created review item id, or error.
 */
export async function requestTiktokShopOrderStatusUpdate(
  account: { id: number | string },
  orderId: string,
  newStatus: string,
  note?: string
): Promise<{ success: boolean; reviewItemId?: number; error?: string }> {
  if (!isTiktokShopEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "TikTok Shop (Partner API)".' };
  }
  if (!orderId || !newStatus) {
    return { success: false, error: 'Se requiere orderId y newStatus' };
  }
  try {
    const item = createSocialInboxItem({
      channel: 'tiktok',
      account_id: Number(account.id),
      external_item_id: `tiktok-shop:order-status:${orderId}:${newStatus}`,
      item_type: 'review',
      status: 'pending',
      content: `Cambio de estado del pedido ${orderId} → ${newStatus}${note ? ` (${note})` : ''}`,
      url: null,
      author_name: null,
      author_handle: null,
      replied_with_publication_id: null,
      raw_json: JSON.stringify({ order_id: orderId, new_status: newStatus, note: note ?? null }),
      sentiment: null,
      sentiment_score: null,
      priority: null,
      suggested_reply: null,
    });
    logger.info(`[TikTok Shop] Cambio de estado del pedido ${orderId} encolado para aprobación HITL (item #${item.id})`);
    return { success: true, reviewItemId: item.id };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary HITL step 2: a human approved the status update — call the Partner API.
 * @param reviewItemId - Pending review item created by `requestTiktokShopOrderStatusUpdate`.
 * @returns The API response, or error.
 */
export async function approveTiktokShopOrderStatusUpdate(
  reviewItemId: number
): Promise<{ success: boolean; data?: any; error?: string }> {
  if (!isTiktokShopEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "TikTok Shop (Partner API)".' };
  }
  const item = getSocialInboxItemById(reviewItemId);
  if (!item || item.channel !== 'tiktok' || item.item_type !== 'review') {
    return { success: false, error: 'Solicitud de cambio de estado no encontrada' };
  }
  if (item.status !== 'pending') {
    return { success: false, error: 'La solicitud ya fue procesada' };
  }
  let payload: { order_id?: string; new_status?: string };
  try {
    payload = JSON.parse(item.raw_json || '{}');
  } catch {
    return { success: false, error: 'Solicitud de cambio de estado corrupta' };
  }
  if (!payload.order_id || !payload.new_status) {
    return { success: false, error: 'Solicitud de cambio de estado corrupta' };
  }
  const result = await tiktokShopRequest(
    'POST',
    `/orders/${encodeURIComponent(payload.order_id)}/status`,
    JSON.stringify({ order_status: payload.new_status })
  );
  if (!result.success) return result;
  updateSocialInboxItem(reviewItemId, { status: 'replied' });
  logger.info(`[TikTok Shop] Pedido ${payload.order_id} actualizado a ${payload.new_status} (item #${reviewItemId})`);
  return { success: true, data: result.data };
}
