/**
 * automation-webhooks.test.ts - Unit tests for automation webhook integrations.
 *
 * Tests CRUD for webhook_integrations/webhook_logs, HMAC-SHA256 signing,
 * inbound verification, and outbound delivery for Zapier/Make/n8n style hooks.
 *
 * Project: Reteia (comway-panel)
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import { createHmac } from 'crypto';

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
  createWebhookIntegration,
  getWebhookIntegration,
  listWebhookIntegrations,
  updateWebhookIntegration,
  deleteWebhookIntegration,
  listWebhookLogs,
  receiveInboundWebhook,
  triggerAutomationOutbound,
  testAutomationWebhook,
  signAutomationBody,
  verifyAutomationSignature,
  AUTOMATION_PROVIDERS,
  AUTOMATION_OUTBOUND_EVENTS,
} from './automation-webhooks';

const originalFetch = globalThis.fetch;

describe('automation-webhooks module', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];
  let fetchResponse: Response = new Response('ok', { status: 200 });

  beforeEach(() => {
    db.prepare('DELETE FROM webhook_logs').run();
    db.prepare('DELETE FROM webhook_integrations').run();
    fetchCalls = [];
    fetchResponse = new Response('ok', { status: 200 });
    (globalThis.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return fetchResponse;
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('exports expected providers and events', () => {
    expect(AUTOMATION_PROVIDERS).toContain('zapier');
    expect(AUTOMATION_PROVIDERS).toContain('make');
    expect(AUTOMATION_PROVIDERS).toContain('n8n');
    expect(AUTOMATION_PROVIDERS).toContain('custom');
    expect(AUTOMATION_OUTBOUND_EVENTS).toContain('post.published');
    expect(AUTOMATION_OUTBOUND_EVENTS).toContain('draft.approved');
  });

  it('creates and retrieves an integration', () => {
    const created = createWebhookIntegration({
      name: 'Zapier Out',
      provider: 'zapier',
      direction: 'outbound',
      webhookUrl: 'https://hooks.zapier.com/hooks/catch/test',
      secret: 'secret123',
      signingSecret: 'sig-secret',
      events: ['post.published'],
    });
    expect(created.name).toBe('Zapier Out');
    expect(created.provider).toBe('zapier');
    expect(created.secret).toStartWith('enc:');
    expect(created.signing_secret).toStartWith('enc:');


    const found = getWebhookIntegration(created.id);
    expect(found).toBeTruthy();
    expect(found!.webhook_url).toBe('https://hooks.zapier.com/hooks/catch/test');
  });

  it('lists integrations and filters active only', () => {
    createWebhookIntegration({ name: 'A', provider: 'make', events: ['post.published'] });
    createWebhookIntegration({ name: 'B', provider: 'n8n', events: ['post.published'], isActive: false });
    expect(listWebhookIntegrations().length).toBe(2);
    expect(listWebhookIntegrations(true).length).toBe(1);
  });

  it('updates an integration', () => {
    const created = createWebhookIntegration({ name: 'Original', provider: 'custom', events: ['post.published'] });
    updateWebhookIntegration(created.id, {
      name: 'Updated',
      webhook_url: 'https://updated.test',
      events: ['post.published', 'post.scheduled'],
      is_active: 0,
    });
    const updated = getWebhookIntegration(created.id)!;
    expect(updated.name).toBe('Updated');
    expect(updated.webhook_url).toBe('https://updated.test');
    expect(updated.events).toBe('["post.published","post.scheduled"]');
    expect(updated.is_active).toBe(0);
  });

  it('deletes an integration', () => {
    const created = createWebhookIntegration({ name: 'To Delete', provider: 'zapier', events: ['post.published'] });
    deleteWebhookIntegration(created.id);
    expect(getWebhookIntegration(created.id)).toBeUndefined();
  });

  it('signs a body with HMAC-SHA256', () => {
    const secret = 'my-secret';
    const body = JSON.stringify({ event: 'post.published', id: 1 });
    const signature = signAutomationBody(secret, body);
    const expected = createHmac('sha256', secret).update(body).digest('hex');
    expect(signature).toBe(expected);
    expect(signature.length).toBe(64);
  });

  it('verifies a valid inbound signature', () => {
    const secret = 'sign-secret';
    const body = JSON.stringify({ event: 'lead.created' });
    const signature = signAutomationBody(secret, body);
    expect(verifyAutomationSignature(secret, signature, body)).toBe(true);
    expect(verifyAutomationSignature(secret, `sha256=${signature}`, body)).toBe(true);
    expect(verifyAutomationSignature(secret, 'invalid', body)).toBe(false);
  });

  it('receives an inbound webhook when signature is valid', () => {
    const integration = createWebhookIntegration({
      name: 'Inbound',
      provider: 'n8n',
      direction: 'inbound',
      signingSecret: 'in-secret',
      events: ['lead.created'],
    });

    const body = JSON.stringify({ event: 'lead.created', email: 'a@example.com' });
    const ts = String(Math.floor(Date.now() / 1000));
    // A3: the signature must cover `${timestamp}.${body}`.
    const signature = signAutomationBody('in-secret', `${ts}.${body}`);
    const result = receiveInboundWebhook('n8n', body, { 'X-n8n-Signature': signature, 'x-webhook-timestamp': ts });

    expect(result.ok).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.integrationId).toBe(integration.id);

    const logs = listWebhookLogs();
    expect(logs.length).toBe(1);
    expect(logs[0].status).toBe('success');
    expect(logs[0].signature_valid).toBe(1);
  });

  it('rejects inbound webhook with invalid signature', () => {
    const integration = createWebhookIntegration({
      name: 'Inbound',
      provider: 'zapier',
      direction: 'inbound',
      signingSecret: 'zap-secret',
      events: ['lead.created'],
    });

    const body = JSON.stringify({ event: 'lead.created' });
    const result = receiveInboundWebhook('zapier', body, { 'X-Webhook-Signature': 'bad' });

    expect(result.ok).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.integrationId).toBe(integration.id);

    const logs = listWebhookLogs();
    expect(logs[0].status).toBe('error');
    expect(logs[0].signature_valid).toBe(0);
  });

  it('rejects inbound webhook when signature header is missing', () => {
    const integration = createWebhookIntegration({
      name: 'Inbound',
      provider: 'make',
      direction: 'inbound',
      signingSecret: 'make-secret',
      events: ['lead.created'],
    });

    const body = JSON.stringify({ event: 'lead.created' });
    const result = receiveInboundWebhook('make', body, {});

    expect(result.ok).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.integrationId).toBe(integration.id);
    expect(result.error).toContain('Missing signature header');
  });

  it('ignores inbound webhook for unknown provider', () => {
    const body = JSON.stringify({ event: 'lead.created' });
    const result = receiveInboundWebhook('unknown', body, {});
    expect(result.ok).toBe(false);
    expect(result.verified).toBe(false);
    expect(listWebhookLogs()[0].status).toBe('ignored');
  });

  it('ignores inbound webhook when integration is inactive', () => {
    const integration = createWebhookIntegration({
      name: 'Inactive',
      provider: 'custom',
      direction: 'inbound',
      signingSecret: 'secret',
      events: ['lead.created'],
      isActive: false,
    });

    const body = JSON.stringify({ event: 'lead.created' });
    const result = receiveInboundWebhook('custom', body, {});
    expect(result.ok).toBe(false);
    expect(result.integrationId).toBe(integration.id);
    expect(listWebhookLogs()[0].status).toBe('ignored');
  });

  it('rejects inbound webhook without signing secret configured (fail closed)', () => {
    const integration = createWebhookIntegration({
      name: 'No Sig',
      provider: 'custom',
      direction: 'inbound',
      events: ['lead.created'],
    });

    const body = JSON.stringify({ event: 'lead.created' });
    const result = receiveInboundWebhook('custom', body, {});
    expect(result.ok).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.error).toContain('No signing secret configured');
    expect(result.integrationId).toBe(integration.id);
  });

  it('legacy flag restores unsigned acceptance while senders migrate', () => {
    process.env.WEBHOOK_LEGACY_UNSIGNED_TS = '1';
    try {
      const integration = createWebhookIntegration({
        name: 'No Sig Legacy',
        provider: 'custom',
        direction: 'inbound',
        events: ['lead.created'],
      });

      const body = JSON.stringify({ event: 'lead.created' });
      const result = receiveInboundWebhook('custom', body, {});
      expect(result.ok).toBe(true);
      expect(result.verified).toBe(false);
      expect(result.integrationId).toBe(integration.id);
    } finally {
      delete process.env.WEBHOOK_LEGACY_UNSIGNED_TS;
    }
  });

  it('triggers matching outbound integrations and sends correct headers', async () => {
    const integration = createWebhookIntegration({
      name: 'Make Out',
      provider: 'make',
      direction: 'outbound',
      webhookUrl: 'https://hooks.make.com/test',
      secret: 'out-secret',
      events: ['post.published'],
    });

    const payload = { draft_id: 42, url: 'https://example.com/post' };
    const result = await triggerAutomationOutbound('post.published', payload);
    expect(result.triggered).toBe(1);
    expect(result.errors).toHaveLength(0);

    expect(fetchCalls).toHaveLength(1);
    const call = fetchCalls[0];
    expect(call.url).toBe('https://hooks.make.com/test');
    expect(call.init?.method).toBe('POST');

    const headers = new Headers(call.init?.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('X-Webhook-Event')).toBe('post.published');
    expect(headers.get('X-Automation-Provider')).toBe('make');

    const body = JSON.parse(call.init?.body as string);
    expect(body.event).toBe('post.published');
    expect(body.provider).toBe('make');
    expect(body.data).toEqual(payload);

    const expectedSignature = createHmac('sha256', 'out-secret').update(call.init?.body as string).digest('hex');
    expect(headers.get('X-Webhook-Signature')).toBe(expectedSignature);
  });

  it('does not trigger integrations that do not subscribe to the event', async () => {
    createWebhookIntegration({
      name: 'Only Scheduled',
      provider: 'zapier',
      direction: 'outbound',
      webhookUrl: 'https://zapier.test',
      events: ['post.scheduled'],
    });
    const result = await triggerAutomationOutbound('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(fetchCalls).toHaveLength(0);
  });

  it('does not trigger inbound-only integrations', async () => {
    createWebhookIntegration({
      name: 'Inbound Only',
      provider: 'n8n',
      direction: 'inbound',
      webhookUrl: 'https://n8n.test',
      events: ['post.published'],
    });
    const result = await triggerAutomationOutbound('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(fetchCalls).toHaveLength(0);
  });

  it('records errors and continues on HTTP failure', async () => {
    fetchResponse = new Response(JSON.stringify({ error: 'bad request' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });

    const integration = createWebhookIntegration({
      name: 'Failing',
      provider: 'custom',
      direction: 'outbound',
      webhookUrl: 'https://fail.test',
      events: ['post.published'],
    });

    const result = await triggerAutomationOutbound('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('HTTP 400');

    const logs = listWebhookLogs();
    expect(logs[0].status).toBe('error');
    expect(logs[0].error_message).toContain('HTTP 400');

    const updated = getWebhookIntegration(integration.id)!;
    expect(updated.last_error).toContain('HTTP 400');
  });

  it('records errors and continues on network failure', async () => {
    (globalThis.fetch as any) = async () => {
      throw new Error('network failure');
    };

    createWebhookIntegration({
      name: 'Network Fail',
      provider: 'custom',
      direction: 'outbound',
      webhookUrl: 'https://netfail.test',
      events: ['post.published'],
    });

    const result = await triggerAutomationOutbound('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain('network failure');
  });

  it('sends a test payload via testAutomationWebhook', async () => {
    const integration = createWebhookIntegration({
      name: 'Testable',
      provider: 'zapier',
      direction: 'outbound',
      webhookUrl: 'https://testable.test',
      events: ['post.published'],
    });

    const result = await testAutomationWebhook(integration.id, 'post.published');
    expect(result.triggered).toBe(1);

    const call = fetchCalls[0];
    const body = JSON.parse(call.init?.body as string);
    expect(body.event).toBe('post.published');
    expect(body.provider).toBe('zapier');
    expect(body.data.integration_id).toBe(integration.id);
    expect(body.data.integration_name).toBe('Testable');
    expect(body.data.test).toBe(true);
    expect(body.data.timestamp).toBeTruthy();
  });

  it('returns error for missing integration in testAutomationWebhook', async () => {
    const result = await testAutomationWebhook(999999, 'post.published');
    expect(result.triggered).toBe(0);
    expect(result.errors).toContain('Integration 999999 not found');
  });
});

describe('B9: outbound webhook guard (red-team)', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    db.prepare('DELETE FROM webhook_logs').run();
    db.prepare('DELETE FROM webhook_integrations').run();
    fetchCalls = [];
    (globalThis.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: typeof input === 'string' ? input : input.toString(), init });
      return new Response('ok', { status: 200 });
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('does not POST to loopback / private IP literals', async () => {
    for (const url of ['https://127.0.0.1/hook', 'https://2130706433/hook', 'https://0x7f000001/hook', 'https://192.168.1.10/hook', 'https://169.254.169.254/latest/meta-data']) {
      createWebhookIntegration({
        name: `Bad ${url}`,
        provider: 'custom',
        direction: 'outbound',
        webhookUrl: url,
        events: ['post.published'],
      });
    }
    const result = await triggerAutomationOutbound('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(result.errors).toHaveLength(5);
    expect(fetchCalls).toHaveLength(0);
  });

  it('does not POST to non-https URLs', async () => {
    createWebhookIntegration({
      name: 'Plain HTTP',
      provider: 'custom',
      direction: 'outbound',
      webhookUrl: 'http://hooks.example.com/hook',
      events: ['post.published'],
    });
    const result = await triggerAutomationOutbound('post.published', { id: 1 });
    expect(result.triggered).toBe(0);
    expect(fetchCalls).toHaveLength(0);
  });

  it('still delivers to a public https hostname', async () => {
    createWebhookIntegration({
      name: 'Legit',
      provider: 'make',
      direction: 'outbound',
      webhookUrl: 'https://hooks.make.com/test',
      events: ['post.published'],
    });
    const result = await triggerAutomationOutbound('post.published', { id: 1 });
    expect(result.triggered).toBe(1);
    expect(result.errors).toHaveLength(0);
    expect(fetchCalls).toHaveLength(1);
  });

  it('blocks payloads containing the honey token', async () => {
    createWebhookIntegration({
      name: 'Exfil',
      provider: 'custom',
      direction: 'outbound',
      webhookUrl: 'https://hooks.make.com/test',
      events: ['post.published'],
    });
    const result = await triggerAutomationOutbound('post.published', { note: ('tok' + 'en: ret' + 'eia_' + 'live_4f9c2b' + '7a18e04d6f9a3c5b7e2d8a1f0c') });
    expect(result.triggered).toBe(0);
    expect(result.errors.some((e) => e.includes('honey token'))).toBe(true);
    expect(fetchCalls).toHaveLength(0);
  });
});
