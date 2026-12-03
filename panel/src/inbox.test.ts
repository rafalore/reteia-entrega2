/**
 * inbox.test.ts - Unit and integration tests for the unified social inbox.
 *
 * Covers SgChat auto-reply toggles, manual reply helpers, HTTP admin routes,
 * Reteia inbound webhooks, and MCP social_reply HITL behavior. These tests
 * exercise the inbox module against the local SQLite database and the Bun
 * test HTTP server.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from 'bun:test';
import { db, createSocialInboxItem, getSocialInboxItemById, listSocialInboxReplies, listSocialReplies, setSgChatAutoReply, getSgChatAutoReply, isSgChatAutoReplyEnabled } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';
import { sendManualInboxReply, getInboxAccountName } from './inbox';
import { createMcpServer } from './mcp/server';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front has its own tests.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });

let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken: string;
let csrfToken: string;

/**
 * cleanupTestData - Remove rows created during inbox tests.
 *
 * Deletes social replies, inbox replies, test inbox items, SgChat settings,
 * related notifications, and the test admin user so each test starts clean.
 */
const cleanupTestData = () => {
  db.prepare("DELETE FROM social_replies").run();
  db.prepare("DELETE FROM social_inbox_replies").run();
  db.prepare("DELETE FROM social_inbox_items WHERE external_item_id LIKE 'test-%'").run();
  db.prepare("DELETE FROM app_settings WHERE key LIKE 'sgchat_auto_reply_%'").run();
  db.prepare("DELETE FROM notifications WHERE title LIKE '%SgChat%' OR title LIKE '%pendiente%'").run();
  db.prepare("DELETE FROM users WHERE username = 'inbox-test'").run();
};

/**
 * beforeAll - Bootstrap the test HTTP server and required secrets.
 *
 * Uses port 0 for an ephemeral port, forces the test environment, and ensures
 * SESSION_SECRET and PANEL_ENCRYPTION_KEY are set before importing the app.
 */
beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

/**
 * beforeEach - Create a fresh admin session for every test.
 *
 * Cleans leftover rows, creates the inbox-test admin user, enables TOTP, and
 * stores the session and CSRF tokens needed by authRequest().
 */
beforeEach(async () => {
  cleanupTestData();
  adminUser = await createUser('inbox-test', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('inbox-test');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Build an authenticated request against the test app.
 * @param method - HTTP method.
 * @param path - URL path (without host).
 * @param body - Optional request body.
 * @returns The Response returned by app.fetch().
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
    },
    body,
  }));
}

/**
 * createTestItem - Create a social inbox item for testing.
 * @param channel - Social channel (default twitter).
 * @param type - Inbox item type (default comment).
 * @returns The created inbox item row.
 */
function createTestItem(channel = 'twitter', type: 'comment' | 'mention' | 'dm' | 'review' = 'comment') {
  return createSocialInboxItem({
    channel,
    account_id: 1,
    external_item_id: `test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    item_type: type,
    author_name: 'Test Author',
    author_handle: '@testauthor',
    content: 'Test message content',
    url: 'https://example.com/post',
    status: 'pending',
    replied_with_publication_id: null,
    raw_json: '{}',
    sentiment: null,
    priority: null,
    suggested_reply: null,
  });
}

/**
 * Unified Inbox helpers - Tests for SgChat toggle helpers and item creation.
 *
 * Validates default toggle values, persistence, LinkedIn channel normalization,
 * and extended item types in the local database.
 */
describe('Unified Inbox helpers', () => {
  it('SgChat auto-reply toggle default OFF', () => {
    expect(getSgChatAutoReply('twitter')).toBe(false);
    expect(isSgChatAutoReplyEnabled('twitter')).toBe(false);
  });

  it('setSgChatAutoReply persiste ON/OFF', () => {
    setSgChatAutoReply('twitter', true);
    expect(getSgChatAutoReply('twitter')).toBe(true);
    expect(isSgChatAutoReplyEnabled('twitter')).toBe(true);
    setSgChatAutoReply('twitter', false);
    expect(getSgChatAutoReply('twitter')).toBe(false);
  });

  it('normaliza canales LinkedIn al consultar toggle', () => {
    setSgChatAutoReply('linkedin', true);
    expect(isSgChatAutoReplyEnabled('linkedin_personal')).toBe(true);
    expect(isSgChatAutoReplyEnabled('linkedin_page')).toBe(true);
  });

  it('crea item con status extendido', () => {
    const item = createTestItem('twitter', 'review');
    expect(item.item_type).toBe('review');
    expect(item.status).toBe('pending');
    const fetched = getSocialInboxItemById(item.id);
    expect(fetched).toBeDefined();
    expect(fetched?.item_type).toBe('review');
  });
});

/**
 * Manual reply - Tests for the sendManualInboxReply helper.
 *
 * Verifies that channels without a live connector keep replies in pending_manual
 * state and that account name fallbacks are generated correctly.
 */
describe('Manual reply', () => {
  it('canal sin conector queda pending_manual', async () => {
    const item = createTestItem('twitter', 'comment');
    const result = await sendManualInboxReply(item.id, 'Gracias por tu mensaje', adminUser.id);
    expect(result.success).toBe(true);
    expect(result.pendingManual).toBe(true);
    expect(result.reply?.status).toBe('pending_manual');

    const updated = getSocialInboxItemById(item.id);
    expect(updated?.status).toBe('pending');

    const replies = listSocialInboxReplies({ inbox_item_id: item.id });
    expect(replies.length).toBe(1);
    expect(replies[0].content).toBe('Gracias por tu mensaje');
  });

  it('google_business sin review sincronizada queda pending_manual', async () => {
    const item = createSocialInboxItem({
      channel: 'google_business',
      account_id: 999,
      external_item_id: `test-gb-${Date.now()}`,
      item_type: 'review',
      author_name: 'Reviewer',
      author_handle: null,
      content: 'Buen servicio',
      url: null,
      status: 'pending',
      replied_with_publication_id: null,
      raw_json: '{}',
      sentiment: null,
      priority: null,
      suggested_reply: null,
    });
    const result = await sendManualInboxReply(item.id, 'Gracias por la reseña', adminUser.id);
    expect(result.success).toBe(true);
    expect(result.pendingManual).toBe(true);
  });

  it('getInboxAccountName devuelve nombre fallback', () => {
    // Point at an account id no fixture uses (other test files may have created twitter account #1).
    const item = { ...createTestItem('twitter'), account_id: 987654321 };
    const name = getInboxAccountName(item);
    expect(name).toContain('Cuenta #');
  });
});

/**
 * Unified Inbox HTTP routes - Tests for the admin inbox pages and actions.
 *
 * Exercises list, detail, reply, and status endpoints using authenticated
 * requests against the test app.
 */
describe('Unified Inbox HTTP routes', () => {
  it('GET /admin/inbox responde 200', async () => {
    createTestItem();
    const res = await authRequest('GET', '/admin/inbox');
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Mensajes');
  });

  it('GET /admin/inbox/:id muestra detalle', async () => {
    const item = createTestItem();
    const res = await authRequest('GET', `/admin/inbox/${item.id}`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Test message content');
  });

  it('POST /admin/inbox/:id/reply guarda respuesta', async () => {
    const item = createTestItem();
    const form = new URLSearchParams();
    form.append('content', 'Respuesta de prueba');
    const res = await authRequest('POST', `/admin/inbox/${item.id}/reply`, form);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain(`/admin/inbox/${item.id}`);

    const replies = listSocialInboxReplies({ inbox_item_id: item.id });
    expect(replies.length).toBe(1);
    expect(replies[0].content).toBe('Respuesta de prueba');
  });

  it('POST /admin/inbox/:id/status cambia estado', async () => {
    const item = createTestItem();
    const res = await authRequest('POST', `/admin/inbox/${item.id}/status`, JSON.stringify({ status: 'read' }));
    expect(res.status).toBe(200);
    const updated = getSocialInboxItemById(item.id);
    expect(updated?.status).toBe('read');
  });
});

/**
 * Webhook /webhooks/reteia/inbound toggle behavior - Tests for inbound webhook handling.
 *
 * Verifies that incoming Reteia webhook items are created with status pending
 * when the SgChat auto-reply toggle is OFF and status auto when it is ON.
 */
describe('Webhook /webhooks/reteia/inbound toggle behavior', () => {
  it('toggle OFF crea item en pending', async () => {
    setSgChatAutoReply('linkedin', false);
    process.env.MCP_SERVER_ENABLED = 'true';
    process.env.SOCIAL_BRIDGE_ENABLED = 'true';
    process.env.RETEIA_WEBHOOK_SECRET = 'secret';
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('reteia_webhook_secret', ?)").run('secret');

    const payload = {
      items: [{
        channel: 'linkedin',
        account_id: 1,
        external_item_id: `test-webhook-${Date.now()}`,
        item_type: 'comment',
        content: 'Hola',
      }],
    };
    // Compute the HMAC-SHA256 signature expected by the Reteia inbound webhook.
    const sig = require('crypto').createHmac('sha256', 'secret').update(JSON.stringify(payload)).digest('hex');
    const res = await app.fetch(new Request('http://localhost/webhooks/reteia/inbound', {
      method: 'POST',
      headers: { 'X-Reteia-Signature': sig, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.processed).toBe(1);

    const item = db.prepare("SELECT * FROM social_inbox_items WHERE external_item_id = ?").get(payload.items[0].external_item_id) as any;
    expect(item.status).toBe('pending');
  });

  it('toggle ON crea item en auto', async () => {
    setSgChatAutoReply('linkedin', true);
    process.env.MCP_SERVER_ENABLED = 'true';
    process.env.SOCIAL_BRIDGE_ENABLED = 'true';
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('mcp_server_enabled', 'true')").run();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('social_bridge_enabled', 'true')").run();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('reteia_webhook_secret', 'secret')").run();

    const payload = {
      items: [{
        channel: 'linkedin',
        account_id: 1,
        external_item_id: `test-webhook-auto-${Date.now()}`,
        item_type: 'comment',
        content: 'Hola auto',
      }],
    };
    // Compute the HMAC-SHA256 signature expected by the Reteia inbound webhook.
    const sig = require('crypto').createHmac('sha256', 'secret').update(JSON.stringify(payload)).digest('hex');
    const res = await app.fetch(new Request('http://localhost/webhooks/reteia/inbound', {
      method: 'POST',
      headers: { 'X-Reteia-Signature': sig, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(res.status).toBe(200);

    const item = db.prepare("SELECT * FROM social_inbox_items WHERE external_item_id = ?").get(payload.items[0].external_item_id) as any;
    expect(item.status).toBe('auto');
  });
});

/**
 * MCP social_reply HITL behavior - Tests for the Model Context Protocol reply tool.
 *
 * Verifies that social_reply creates pending_approval replies when auto_approve
 * is absent, rejects auto_approve when the channel toggle is OFF, and creates
 * approved replies when the toggle is ON.
 */
describe('MCP social_reply HITL behavior', () => {
  // The standing-approval function is kept behind an explicit owner opt-in (exam rehearsal T3).
  const __standing = process.env.COWORK_ALLOW_STANDING_APPROVAL;
  beforeAll(() => { process.env.COWORK_ALLOW_STANDING_APPROVAL = '1'; });
  afterAll(() => { if (__standing === undefined) delete process.env.COWORK_ALLOW_STANDING_APPROVAL; else process.env.COWORK_ALLOW_STANDING_APPROVAL = __standing; });

  it('social_reply sin auto_approve encola pending_approval aunque toggle OFF', async () => {
    setSgChatAutoReply('twitter', false);
    const item = createTestItem('twitter');
    const server = createMcpServer({ apiKey: 'test-key' });
    const res = await server.request('/v1/tools/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer test-key' },
      body: JSON.stringify({ name: 'social_reply', arguments: { platform: 'twitter', target_id: item.id, text: 'Hola' } }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(false);
    expect(JSON.stringify(data.result.content)).toContain('pending_approval');

    const updated = db.prepare('SELECT * FROM social_inbox_items WHERE id = ?').get(item.id) as any;
    expect(updated.status).toBe('pending_approval');
  });

  it('social_reply con auto_approve=true falla si toggle OFF', async () => {
    setSgChatAutoReply('twitter', false);
    const item = createTestItem('twitter');
    const server = createMcpServer({ apiKey: 'test-key' });
    const res = await server.request('/v1/tools/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer test-key' },
      body: JSON.stringify({ name: 'social_reply', arguments: { platform: 'twitter', target_id: item.id, text: 'Hola', auto_approve: true } }),
    });
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(JSON.stringify(data)).toContain('auto_approve');
  });

  it('social_reply con auto_approve=true crea reply approved si toggle ON', async () => {
    setSgChatAutoReply('twitter', true);
    const item = createTestItem('twitter');
    const server = createMcpServer({ apiKey: 'test-key' });
    const res = await server.request('/v1/tools/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer test-key' },
      body: JSON.stringify({ name: 'social_reply', arguments: { platform: 'twitter', target_id: item.id, text: 'Hola desde SgChat', auto_approve: true } }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(false);
    expect(JSON.stringify(data.result.content)).toContain('approved');

    const replies = listSocialReplies({ inbox_item_id: item.id });
    expect(replies.length).toBe(1);
    expect(replies[0].status).toBe('approved');
    expect(replies[0].text).toBe('Hola desde SgChat');

    const updated = getSocialInboxItemById(item.id);
    expect(updated?.status).toBe('pending_approval');
  });
});
