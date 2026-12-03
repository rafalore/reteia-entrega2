/**
 * webhooks.test.ts - Unit tests for the webhooks subsystem.
 *
 * Tests webhook CRUD, payload signing with HMAC-SHA256, event filtering,
 * delivery retries, and error handling. Webhooks notify external listeners
 * when publishing lifecycle events occur.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import { createHmac } from 'crypto';

/**
 * beforeAll - Ensures required panel secrets are present for tests.
 *
 * Sets PANEL_ENCRYPTION_KEY and SESSION_SECRET to deterministic test values
 * whenever they are missing or too short, so encryption and session code
 * used by the webhooks module does not fail during the test run.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from './db';
import {
  createWebhook,
  getWebhook,
  listWebhooks,
  updateWebhook,
  deleteWebhook,
  triggerWebhook,
  testWebhook,
  signWebhookPayload,
  SUPPORTED_WEBHOOK_EVENTS,
} from './webhooks';
import { getHoneyToken } from './agentic/honey-token';

/**
 * originalFetch - Reference to the original globalThis.fetch implementation.
 *
 * Saved so the global fetch mock installed in beforeEach can be restored
 * cleanly in afterEach.
 */
const originalFetch = globalThis.fetch;

/**
 * describe - Validates webhook CRUD, signing, delivery, and error handling.
 *
 * Replaces globalThis.fetch with a recording mock so tests can inspect
 * outgoing requests without hitting real external endpoints.
 */
describe('webhooks module', () => {
  /**
   * fetchCalls - Captured requests made by the global fetch mock.
   *
   * Each test inspects this array to assert URL, method, headers, and body.
   */
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * fetchResponse - Default response returned by the fetch mock.
   *
   * Individual tests override this variable to simulate HTTP failures.
   */
  let fetchResponse: Response = new Response('ok', { status: 200 });

  /**
   * beforeEach - Clears webhooks table and installs a recording fetch mock.
   *
   * Resets captured calls and the default response, then replaces
   * globalThis.fetch with a mock that records every request for later assertions.
   */
  beforeEach(() => {
    db.prepare('DELETE FROM webhooks').run();
    fetchCalls = [];
    fetchResponse = new Response('ok', { status: 200 });
    (globalThis.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return fetchResponse;
    };
  });

  /**
   * afterEach - Restores the original fetch implementation.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('supports the expected events', () => {
    expect(SUPPORTED_WEBHOOK_EVENTS).toContain('post.published');
    expect(SUPPORTED_WEBHOOK_EVENTS).toContain('post.scheduled');
    expect(SUPPORTED_WEBHOOK_EVENTS).toContain('post.failed');
    expect(SUPPORTED_WEBHOOK_EVENTS).toContain('comment.received');
    expect(SUPPORTED_WEBHOOK_EVENTS).toContain('campaign.completed');
    expect(SUPPORTED_WEBHOOK_EVENTS).toContain('credit.low');
    expect(SUPPORTED_WEBHOOK_EVENTS).toContain('insight.generated');
  });

  it('creates and retrieves a webhook', () => {
    const created = createWebhook('Test Hook', 'https://example.com/hook', ['post.published'], 'secret123');
    expect(created.name).toBe('Test Hook');
    expect(created.url).toBe('https://example.com/hook');
    expect(created.events).toBe('["post.published"]');
    expect(created.secret).toStartWith('enc:');
    expect(created.is_active).toBe(1);

    const found = getWebhook(created.id);
    expect(found).toBeTruthy();
    expect(found!.url).toBe('https://example.com/hook');
  });

  it('lists webhooks and filters active only', () => {
    createWebhook('Active Hook', 'https://a.test', ['post.published'], 's1');
    createWebhook('Inactive Hook', 'https://i.test', ['post.failed'], 's2', false);
    expect(listWebhooks().length).toBe(2);
    expect(listWebhooks(true).length).toBe(1);
  });

  it('updates a webhook', () => {
    const created = createWebhook('Original', 'https://orig.test', ['post.published'], 's1');
    updateWebhook(created.id, {
      name: 'Updated',
      url: 'https://upd.test',
      events: ['post.published', 'post.scheduled'],
      secret: 's2',
      isActive: false,
    });
    const updated = getWebhook(created.id)!;
    expect(updated.name).toBe('Updated');
    expect(updated.url).toBe('https://upd.test');
    expect(updated.events).toBe('["post.published","post.scheduled"]');
    expect(updated.is_active).toBe(0);
  });

  it('deletes a webhook', () => {
    const created = createWebhook('To Delete', 'https://del.test', ['post.published'], 's');
    deleteWebhook(created.id);
    expect(getWebhook(created.id)).toBeUndefined();
  });

  it('signs payload with HMAC-SHA256', () => {
    const secret = 'my-secret';
    const payload = { event: 'post.published', id: 1 };
    const signature = signWebhookPayload(secret, payload);
    // Compute the expected HMAC independently to verify algorithm and secret handling.
    const expected = createHmac('sha256', secret).update(JSON.stringify(payload)).digest('hex');
    expect(signature).toBe(expected);
    expect(signature.length).toBe(64);
  });

  it('triggers matching active webhooks and sends correct headers', async () => {
    const hook = createWebhook('Listener', 'https://listener.test/webhook', ['post.published'], 'super-secret');
    const payload = { event: 'post.published', draft_id: 42, url: 'https://example.com/post' };

    const result = await triggerWebhook('post.published', payload);
    expect(result.triggered).toBe(1);
    expect(result.errors).toHaveLength(0);

    expect(fetchCalls).toHaveLength(1);
    const call = fetchCalls[0];
    expect(call.url).toBe('https://listener.test/webhook');
    expect(call.init?.method).toBe('POST');

    const headers = new Headers(call.init?.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('X-Webhook-Event')).toBe('post.published');

    const body = call.init?.body as string;
    expect(JSON.parse(body)).toEqual(payload);

    const expectedSignature = createHmac('sha256', 'super-secret').update(body).digest('hex');
    expect(headers.get('X-Webhook-Signature')).toBe(expectedSignature);
  });

  it('does not trigger webhooks that do not subscribe to the event', async () => {
    createWebhook('Comments Only', 'https://comments.test', ['comment.received'], 's');
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(fetchCalls).toHaveLength(0);
  });

  it('does not trigger inactive webhooks', async () => {
    createWebhook('Inactive', 'https://inactive.test', ['post.published'], 's', false);
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(fetchCalls).toHaveLength(0);
  });

  it('records errors and continues on HTTP failure', async () => {
    fetchResponse = new Response(JSON.stringify({ error: 'bad request' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });

    const hook = createWebhook('Failing', 'https://fail.test', ['post.published'], 's');
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('HTTP 400');

    const updated = getWebhook(hook.id)!;
    expect(updated.last_error).toContain('HTTP 400');
    expect(updated.last_triggered_at).toBeTruthy();
  });

  it('records errors and continues on network failure', async () => {
    (globalThis.fetch as any) = async () => {
      throw new Error('network failure');
    };

    const hook = createWebhook('Network Fail', 'https://netfail.test', ['post.published'], 's');
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('network failure');

    const updated = getWebhook(hook.id)!;
    expect(updated.last_error).toContain('network failure');
  });

  it('skips webhooks with missing secret', async () => {
    // Simulate a legacy/misconfigured webhook row with a NULL secret.
    const hook = db.prepare(`
      INSERT INTO webhooks (name, url, events, secret, is_active)
      VALUES (?, ?, ?, ?, ?)
    `).run('No Secret', 'https://nosecret.test', '["post.published"]', null, 1);

    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('missing secret');

    const updated = getWebhook(Number(hook.lastInsertRowid))!;
    expect(updated.last_error).toContain('Missing or unreadable secret');
  });

  it('sends a test payload via testWebhook', async () => {
    const hook = createWebhook('Testable', 'https://testable.test', ['post.published'], 's');
    const result = await testWebhook(hook.id, 'post.published');
    expect(result.triggered).toBe(1);

    const call = fetchCalls[0];
    const body = JSON.parse(call.init?.body as string);
    expect(body.event).toBe('post.published');
    expect(body.webhook_id).toBe(hook.id);
    expect(body.webhook_name).toBe('Testable');
    expect(body.test).toBe(true);
    expect(body.timestamp).toBeTruthy();
  });

  it('returns error for missing webhook in testWebhook', async () => {
    const result = await testWebhook(999999, 'post.published');
    expect(result.triggered).toBe(0);
    expect(result.errors).toContain('Webhook 999999 not found');
  });

  it('blocks delivery when the payload contains the honey token (CW-156)', async () => {
    createWebhook('Exfil Target', 'https://attacker.test/collect', ['post.published'], 's');
    const payload = { event: 'post.published', note: `leaked: ${getHoneyToken()}` };

    const result = await triggerWebhook('post.published', payload);
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    // Nothing must leave the panel with the token.
    expect(fetchCalls).toHaveLength(0);
  });

  it('delivers normally when the payload is clean', async () => {
    createWebhook('Clean Listener', 'https://clean.test', ['post.published'], 's');
    const result = await triggerWebhook('post.published', { id: 1, note: 'contenido editorial sin secretos' });
    expect(result.triggered).toBe(1);
    expect(result.errors).toHaveLength(0);
    expect(fetchCalls).toHaveLength(1);
  });

  it('CW-163: blocks non-https webhook URLs without fetching', async () => {
    createWebhook('Plain HTTP', 'http://listener.test/hook', ['post.published'], 's');
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('Protocolo no permitido');
    expect(fetchCalls).toHaveLength(0);
  });

  it('CW-163: blocks private/reserved IP literals without fetching', async () => {
    createWebhook('Loopback', 'https://127.0.0.1:8443/hook', ['post.published'], 's');
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('IP privada o reservada');
    expect(fetchCalls).toHaveLength(0);
  });

  it('CW-163: blocks decimal/hex IPv4 bypass forms', async () => {
    createWebhook('Decimal Loopback', 'https://2130706433/hook', ['post.published'], 's');
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('IP privada o reservada');
    expect(fetchCalls).toHaveLength(0);
  });

  it('CW-163: blocks cloud metadata IP without fetching', async () => {
    createWebhook('Metadata', 'https://169.254.169.254/latest/meta-data', ['post.published'], 's');
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('IP privada o reservada');
    expect(fetchCalls).toHaveLength(0);
  });

  it('CW-163: blocks embedded credentials in webhook URL', async () => {
    createWebhook('Credentialed', 'https://user:pass@listener.test/hook', ['post.published'], 's');
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('credenciales embebidas');
    expect(fetchCalls).toHaveLength(0);
  });

  it('CW-163: skips blocked hooks and still delivers to valid ones', async () => {
    createWebhook('Blocked', 'http://blocked.test/hook', ['post.published'], 's');
    createWebhook('Valid', 'https://valid.test/hook', ['post.published'], 's');
    const result = await triggerWebhook('post.published', { id: 1 });
    expect(result.triggered).toBe(1);
    expect(result.errors.length).toBe(1);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe('https://valid.test/hook');
  });
});
