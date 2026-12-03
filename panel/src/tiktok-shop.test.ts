/**
 * tiktok-shop.test.ts - Unit tests for the TikTok Shop Partner API scaffold.
 *
 * Validates the opt-in toggle (tiktok_shop), sign V2 headers on read-only
 * endpoints (products, orders, fulfillment), 429/422 refusal mapping, and
 * the HITL write flow: order status updates are queued as pending review
 * items and only executed after approval.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';

// TikTok Shop Partner credentials used by the connector under test.
process.env.TIKTOK_SHOP_APP_KEY = 'test-shop-key';
process.env.TIKTOK_SHOP_APP_SECRET = 'test-shop-secret';

const {
  isTiktokShopEnabled,
  buildTiktokShopSignV2,
  getTiktokShopProducts,
  getTiktokShopOrders,
  getTiktokShopFulfillment,
  requestTiktokShopOrderStatusUpdate,
  approveTiktokShopOrderStatusUpdate,
} = await import('./tiktok-shop');
import { db, setFeatureOverride, clearFeatureOverrides } from './db';

/**
 * originalFetch - Reference to the original global fetch implementation.
 */
const originalFetch = global.fetch;

/**
 * describe - Validates the TikTok Shop scaffold end-to-end.
 *
 * Uses a global fetch mock with per-test controllable status/body and the
 * real sqlite social inbox for the HITL approval flow.
 */
describe('TikTok Shop CW-120: Partner API scaffold', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];
  let mockStatus = 200;
  let mockBody: any = { data: {} };

  beforeEach(() => {
    fetchCalls = [];
    mockStatus = 200;
    mockBody = { data: {} };
    clearFeatureOverrides();
    db.prepare('DELETE FROM social_inbox_items').run();
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify(mockBody), {
        status: mockStatus,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  });

  afterEach(() => {
    (global.fetch as any) = originalFetch;
    clearFeatureOverrides();
  });

  it('toggle OFF por defecto y ON con override', () => {
    expect(isTiktokShopEnabled()).toBe(false);
    setFeatureOverride('tiktok_shop', true);
    expect(isTiktokShopEnabled()).toBe(true);
  });

  it('buildTiktokShopSignV2 devuelve HMAC hex estable del app_secret', () => {
    const sign = buildTiktokShopSignV2('test-shop-key', '1700000000000', '{"a":1}');
    expect(sign).toMatch(/^[0-9a-f]{64}$/);
    expect(sign).toBe(buildTiktokShopSignV2('test-shop-key', '1700000000000', '{"a":1}'));
    expect(sign).not.toBe(buildTiktokShopSignV2('test-shop-key', '1700000000001', '{"a":1}'));
  });

  it('productos con toggle OFF devuelven error de Módulos sin llamar a la API', async () => {
    const res = await getTiktokShopProducts();
    expect(res.success).toBe(false);
    expect(res.error).toContain('Activalo desde Módulos');
    expect(fetchCalls.length).toBe(0);
  });

  it('productos con toggle ON firman con x-tts-* y devuelven el payload', async () => {
    setFeatureOverride('tiktok_shop', true);
    mockBody = { products: [{ id: 'p1', name: 'Producto 1' }] };
    const res = await getTiktokShopProducts({ pageSize: 20 });
    expect(res.success).toBe(true);
    expect(res.data.products.length).toBe(1);
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toContain('/products?page_size=20');
    const headers = (fetchCalls[0].init?.headers || {}) as Record<string, string>;
    expect(headers['x-tts-app-key']).toBe('test-shop-key');
    expect(headers['x-tts-timestamp']).toBeTruthy();
    expect(headers['x-tts-signature']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('productos con HTTP 429 devuelven error de rate limit', async () => {
    setFeatureOverride('tiktok_shop', true);
    mockStatus = 429;
    const res = await getTiktokShopProducts();
    expect(res.success).toBe(false);
    expect(res.error).toContain('rate limit');
  });

  it('pedidos con toggle ON devuelven el payload', async () => {
    setFeatureOverride('tiktok_shop', true);
    mockBody = { orders: [{ order_id: 'o1' }] };
    const res = await getTiktokShopOrders();
    expect(res.success).toBe(true);
    expect(res.data.orders.length).toBe(1);
    expect(fetchCalls[0].url).toContain('/orders');
  });

  it('pedidos con HTTP 422 devuelven error de rechazo', async () => {
    setFeatureOverride('tiktok_shop', true);
    mockStatus = 422;
    mockBody = { message: 'invalid cursor' };
    const res = await getTiktokShopOrders();
    expect(res.success).toBe(false);
    expect(res.error).toContain('HTTP 422');
    expect(res.error).toContain('invalid cursor');
  });

  it('fulfillment de pedido exige orderId y devuelve el payload', async () => {
    setFeatureOverride('tiktok_shop', true);
    const missing = await getTiktokShopFulfillment('');
    expect(missing.success).toBe(false);
    mockBody = { tracking_number: 'TRK123' };
    const res = await getTiktokShopFulfillment('o1');
    expect(res.success).toBe(true);
    expect(fetchCalls[0].url).toContain('/orders/o1/fulfillment');
  });

  it('request de cambio de estado con toggle OFF devuelve error de Módulos', async () => {
    const res = await requestTiktokShopOrderStatusUpdate({ id: 1 }, 'o1', 'SHIPPED');
    expect(res.success).toBe(false);
    expect(res.error).toContain('Activalo desde Módulos');
  });

  it('request con toggle ON encola ítem pending y NO ejecuta la API', async () => {
    setFeatureOverride('tiktok_shop', true);
    const res = await requestTiktokShopOrderStatusUpdate({ id: 1 }, 'o1', 'SHIPPED', 'despachado');
    expect(res.success).toBe(true);
    expect(typeof res.reviewItemId).toBe('number');
    // La escritura nunca se ejecuta hasta la aprobación humana.
    expect(fetchCalls.length).toBe(0);
    const item = db
      .prepare('SELECT * FROM social_inbox_items WHERE id = ?')
      .get(res.reviewItemId!) as any;
    expect(item.channel).toBe('tiktok');
    expect(item.item_type).toBe('review');
    expect(item.status).toBe('pending');
    expect(item.content).toContain('o1');
    expect(item.content).toContain('SHIPPED');
    const raw = JSON.parse(item.raw_json);
    expect(raw.order_id).toBe('o1');
    expect(raw.new_status).toBe('SHIPPED');
  });

  it('request sin orderId o newStatus devuelve error de validación', async () => {
    setFeatureOverride('tiktok_shop', true);
    const res = await requestTiktokShopOrderStatusUpdate({ id: 1 }, '', 'SHIPPED');
    expect(res.success).toBe(false);
    expect(res.error).toContain('Se requiere orderId');
  });

  it('approve ejecuta el POST, marca el ítem replied y no se re-procesa', async () => {
    setFeatureOverride('tiktok_shop', true);
    mockBody = { ok: true };
    const req = await requestTiktokShopOrderStatusUpdate({ id: 1 }, 'o1', 'SHIPPED');
    const res = await approveTiktokShopOrderStatusUpdate(req.reviewItemId!);
    expect(res.success).toBe(true);
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].init?.method).toBe('POST');
    expect(fetchCalls[0].url).toContain('/orders/o1/status');
    expect(JSON.parse(String(fetchCalls[0].init?.body))).toEqual({ order_status: 'SHIPPED' });
    const item = db
      .prepare('SELECT * FROM social_inbox_items WHERE id = ?')
      .get(req.reviewItemId!) as any;
    expect(item.status).toBe('replied');
    // Segunda aprobación del mismo ítem se rechaza.
    const again = await approveTiktokShopOrderStatusUpdate(req.reviewItemId!);
    expect(again.success).toBe(false);
    expect(again.error).toBe('La solicitud ya fue procesada');
    expect(fetchCalls.length).toBe(1);
  });

  it('approve de un ítem inexistente devuelve error', async () => {
    setFeatureOverride('tiktok_shop', true);
    const res = await approveTiktokShopOrderStatusUpdate(999999);
    expect(res.success).toBe(false);
    expect(res.error).toContain('no encontrada');
  });

  it('approve con toggle OFF devuelve error de Módulos', async () => {
    const res = await approveTiktokShopOrderStatusUpdate(1);
    expect(res.success).toBe(false);
    expect(res.error).toContain('Activalo desde Módulos');
  });
});
