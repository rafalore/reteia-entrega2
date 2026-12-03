/**
 * webhook-dedupe.test.ts - Idempotencia de webhooks y tolerance de timestamp.
 *
 * Cubre el modulo webhook-dedupe (isDuplicateEvent con TTL 24h, isTimestampFresh
 * con ventana de 5 minutos) y el hardening del endpoint
 * POST /webhooks/reteia/inbound: HMAC timing-safe, timestamp anti-replay y
 * dedupe por event_id (replay -> 200 duplicated:true sin reprocesar items).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import { createHmac } from 'crypto';
import { db } from './db';
import { isDuplicateEvent, isTimestampFresh, resetWebhookDedupe } from './webhook-dedupe';

let app: any;

const SECRET = 'whsec-dedupe-test';

function sign(body: string): string {
  return createHmac('sha256', SECRET).update(body).digest('hex');
}

function postInbound(body: string, extraHeaders: Record<string, string> = {}) {
  return app.fetch(
    new Request('http://localhost/webhooks/reteia/inbound', {
      method: 'POST',
      headers: { 'X-Reteia-Signature': sign(body), 'Content-Type': 'application/json', ...extraHeaders },
      body,
    })
  );
}

beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

describe('webhook-dedupe', () => {
  beforeEach(() => resetWebhookDedupe());
  afterEach(() => resetWebhookDedupe());

  it('primer arribo no es duplicado, replay dentro del TTL si', () => {
    expect(isDuplicateEvent('scope', 'evt-1')).toBe(false);
    expect(isDuplicateEvent('scope', 'evt-1')).toBe(true);
  });

  it('scopes distintos no colisionan', () => {
    expect(isDuplicateEvent('a', 'evt-1')).toBe(false);
    expect(isDuplicateEvent('b', 'evt-1')).toBe(false);
  });

  it('expira despues del TTL', () => {
    expect(isDuplicateEvent('scope', 'evt-1', 10)).toBe(false);
    expect(isDuplicateEvent('scope', 'evt-1', 10)).toBe(true);
  });
});

describe('isTimestampFresh', () => {
  it('acepta ausencia y vacio (transicion de senders)', () => {
    expect(isTimestampFresh(undefined)).toBe(true);
    expect(isTimestampFresh('')).toBe(true);
  });

  it('acepta epoch segundos y milisegundos dentro de la ventana', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const nowMs = Date.now();
    expect(isTimestampFresh(String(nowSec))).toBe(true);
    expect(isTimestampFresh(String(nowMs))).toBe(true);
  });

  it('acepta ISO 8601 dentro de la ventana', () => {
    expect(isTimestampFresh(new Date().toISOString())).toBe(true);
  });

  it('rechaza timestamps viejos e invalidos', () => {
    expect(isTimestampFresh('100000')).toBe(false);
    expect(isTimestampFresh(new Date(Date.now() - 10 * 60 * 1000).toISOString())).toBe(false);
    expect(isTimestampFresh('not-a-date')).toBe(false);
  });
});

describe('POST /webhooks/reteia/inbound hardening', () => {
  beforeEach(() => {
    resetWebhookDedupe();
    process.env.RETEIA_WEBHOOK_SECRET = SECRET;
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('reteia_webhook_secret', ?)").run(SECRET);
    db.prepare("DELETE FROM social_inbox_items WHERE external_item_id LIKE 'dedupe-%'").run();
    db.prepare("DELETE FROM app_settings WHERE key = 'mcp_server_enabled'").run();
    db.prepare("DELETE FROM app_settings WHERE key = 'social_bridge_enabled'").run();
    db.prepare("DELETE FROM notifications WHERE title LIKE '%SgChat%'").run();
  });

  afterEach(() => {
    resetWebhookDedupe();
    delete process.env.RETEIA_WEBHOOK_SECRET;
    db.prepare("DELETE FROM social_inbox_items WHERE external_item_id LIKE 'dedupe-%'").run();
    db.prepare("DELETE FROM app_settings WHERE key = 'reteia_webhook_secret'").run();
  });

  it('replay con el mismo event_id responde duplicated sin reprocesar', async () => {
    const payload = JSON.stringify({
      event_id: 'dedupe-evt-1',
      items: [{ channel: 'linkedin', account_id: 1, external_item_id: 'dedupe-item-1', item_type: 'comment', content: null }],
    });
    const first = await postInbound(payload);
    expect(first.status).toBe(200);
    const firstData = await first.json();
    expect(firstData.ok).toBe(true);
    expect(firstData.duplicated).toBeUndefined();

    const second = await postInbound(payload);
    expect(second.status).toBe(200);
    const secondData = await second.json();
    expect(secondData.ok).toBe(true);
    expect(secondData.duplicated).toBe(true);

    const count = db
      .prepare("SELECT COUNT(*) AS n FROM social_inbox_items WHERE external_item_id = 'dedupe-item-1'")
      .get() as { n: number };
    expect(count.n).toBe(1);
  });

  it('timestamp viejo -> 401 aunque la firma sea valida', async () => {
    const payload = JSON.stringify({
      items: [{ channel: 'linkedin', account_id: 1, external_item_id: 'dedupe-item-2', item_type: 'comment', content: null }],
    });
    const stale = await postInbound(payload, { 'X-Reteia-Timestamp': '100000' });
    expect(stale.status).toBe(401);

    const fresh = await postInbound(payload, {
      'X-Reteia-Timestamp': String(Math.floor(Date.now() / 1000)),
    });
    expect(fresh.status).toBe(200);
  });

  it('firma invalida sigue rechazandose (401)', async () => {
    const res = await app.fetch(
      new Request('http://localhost/webhooks/reteia/inbound', {
        method: 'POST',
        headers: { 'X-Reteia-Signature': 'deadbeef'.repeat(8), 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [] }),
      })
    );
    expect(res.status).toBe(401);
  });
});
