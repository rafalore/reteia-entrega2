/**
 * sgchat.test.ts - Unit tests for the SgChat MCP consumer.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  getSgChatMcpConfig,
  saveSgChatMcpConfig,
  sgchatLlmRoute,
  sgchatGuardCheck,
  sgchatRagQuery,
  sgchatChatSend,
  testSgChatMcpConnection,
  clearSgChatJwtCache,
} from './sgchat';
import { Hono } from 'hono';
import { registerSgChatMcpRoutes } from '../sgchat-mcp-routes';

const originalFetch = (globalThis as any).fetch;

describe('SgChat MCP consumer', () => {
  beforeEach(() => {
    saveSgChatMcpConfig({ enabled: false });
    clearSgChatJwtCache();
    (globalThis as any).fetch = async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  });

  afterEach(() => {
    saveSgChatMcpConfig({ enabled: false });
    clearSgChatJwtCache();
    (globalThis as any).fetch = originalFetch;
  });

  it('returns null when integration is disabled', async () => {
    const result = await sgchatLlmRoute({ messages: [{ role: 'user', content: 'hi' }] });
    expect(result).toBeNull();
  });

  it('calls llm.route with SgChat arguments-only format', async () => {
    let called = false;
    (globalThis as any).fetch = async (url: any, init: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/auth/login')) {
        return new Response(JSON.stringify({ access_token: 'jwt-token' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (urlStr.includes('llm.route')) {
        called = true;
        expect(urlStr).toContain('/api/mcp-connectors/tools/llm.route/call');
        const body = JSON.parse(init.body);
        expect(body.arguments.messages[0].content).toBe('hi');
        expect(init.headers['X-Tenant-Id'] || init.headers['x-tenant-id']).toBe('acme');
        return new Response(JSON.stringify({ result: { text: 'hello', provider: 'openai', model: 'gpt-4', cached: false } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ result: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    saveSgChatMcpConfig({ enabled: true, baseUrl: 'http://sgchat.test', tenantId: 'acme', email: 'admin@acme.com', password: 'secret' });
    const result = await sgchatLlmRoute({ messages: [{ role: 'user', content: 'hi' }] });
    expect(called).toBe(true);
    expect(result).not.toBeNull();
    if (result && result.ok) {
      expect(result.result.text).toBe('hello');
      expect(result.result.provider).toBe('openai');
      expect(result.result.model).toBe('gpt-4');
    }
  });

  it('calls guard.check with SgChat arguments-only format', async () => {
    let called = false;
    (globalThis as any).fetch = async (url: any, init: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/auth/login')) {
        return new Response(JSON.stringify({ access_token: 'jwt-token' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (urlStr.includes('guard.check')) {
        called = true;
        expect(urlStr).toContain('/api/mcp-connectors/tools/guard.check/call');
        const body = JSON.parse(init.body);
        expect(body.arguments.text).toBe('bad content');
        expect(body.arguments.direction).toBe('in');
        return new Response(JSON.stringify({ result: { allowed: false, categories: ['toxicity'], reason: 'toxic content' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ result: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    saveSgChatMcpConfig({ enabled: true, baseUrl: 'http://sgchat.test', tenantId: 'acme', email: 'admin@acme.com', password: 'secret' });
    const result = await sgchatGuardCheck({ text: 'bad content', direction: 'in' });
    expect(called).toBe(true);
    expect(result).not.toBeNull();
    if (result && result.ok) {
      expect(result.result.allowed).toBe(false);
      expect(result.result.categories).toContain('toxicity');
    }
  });

  it('calls rag.query and chat.send when enabled', async () => {
    let ragCalled = false;
    let chatCalled = false;
    (globalThis as any).fetch = async (url: any, init: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/auth/login')) {
        return new Response(JSON.stringify({ access_token: 'jwt-token' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (urlStr.includes('rag.query')) {
        ragCalled = true;
        const body = JSON.parse(init.body);
        expect(body.arguments.query).toBe('¿qué es Reteia?');
        return new Response(JSON.stringify({ result: { chunks: [{ content: 'Reteia es...', score: 0.9 }], citations: [{ source_id: 's1' }] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (urlStr.includes('chat.send')) {
        chatCalled = true;
        const body = JSON.parse(init.body);
        expect(body.arguments.identity_id).toBe('bot-1');
        return new Response(JSON.stringify({ result: { reply: 'hola', handoff: false, delivered: true } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ result: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    saveSgChatMcpConfig({ enabled: true, baseUrl: 'http://sgchat.test', tenantId: 'acme', email: 'admin@acme.com', password: 'secret' });
    const rag = await sgchatRagQuery({ query: '¿qué es Reteia?' });
    const chat = await sgchatChatSend({ identity_id: 'bot-1', message: 'hola' });
    expect(ragCalled).toBe(true);
    expect(chatCalled).toBe(true);
    if (rag && rag.ok) expect(rag.result.chunks[0].content).toBe('Reteia es...');
    if (chat && chat.ok) {
      expect(chat.result.reply).toBe('hola');
      expect(chat.result.delivered).toBe(true);
    }
  });

  it('refreshes JWT on 401 and retries once', async () => {
    let loginCount = 0;
    let callCount = 0;
    (globalThis as any).fetch = async (url: any, init: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/auth/login')) {
        loginCount++;
        return new Response(JSON.stringify({ access_token: `jwt-${loginCount}` }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (urlStr.includes('llm.route')) {
        callCount++;
        const auth = init.headers['Authorization'] || init.headers['authorization'] || '';
        if (callCount === 1) {
          return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
        }
        expect(auth).toContain('jwt-2');
        return new Response(JSON.stringify({ result: { text: 'ok', provider: 'test', model: 'm', cached: false } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ result: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    saveSgChatMcpConfig({ enabled: true, baseUrl: 'http://sgchat.test', tenantId: 'acme', email: 'admin@acme.com', password: 'secret' });
    const result = await sgchatLlmRoute({ messages: [{ role: 'user', content: 'hi' }] });
    expect(loginCount).toBe(2);
    expect(callCount).toBe(2);
    expect(result).not.toBeNull();
    if (result && result.ok) expect(result.result.text).toBe('ok');
  });

  it('reports connection error when server returns 401', async () => {
    (globalThis as any).fetch = async () =>
      new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    saveSgChatMcpConfig({ enabled: true, baseUrl: 'http://sgchat.test', tenantId: 'acme', email: 'admin@acme.com', password: 'wrong' });
    const result = await testSgChatMcpConnection();
    expect(result.ok).toBe(false);
    expect(result.error).toContain('JWT');
  });

  it('encrypts and decrypts the password', () => {
    saveSgChatMcpConfig({ enabled: true, baseUrl: 'http://sgchat.test', tenantId: 'acme', email: 'admin@acme.com', password: 'my-secret-password' });
    const cfg = getSgChatMcpConfig();
    expect(cfg.password).toBe('my-secret-password');
    expect(cfg.passwordCipher).toBeTruthy();
    expect(cfg.passwordCipher).not.toBe('my-secret-password');
  });
});

const XSS_G6 = '<img src=x onerror=alert(1)>';

describe('sgchat-mcp settings page escaping (kimi review)', () => {
  afterEach(() => saveSgChatMcpConfig({ enabled: false, baseUrl: '', tenantId: '', email: '', clientId: '' }));
  it('escapes the message query param and stored config values', async () => {
    saveSgChatMcpConfig({ enabled: false, baseUrl: XSS_G6, tenantId: XSS_G6, email: XSS_G6, clientId: XSS_G6 });
    const app = new Hono();
    registerSgChatMcpRoutes(app, (h: any) => (c: any) => h(c, { id: 1, username: 'admin', role: 'admin' }));
    const res = await app.request(`/admin/settings/sgchat-mcp?message=${encodeURIComponent(XSS_G6)}&error=1`);
    const html = await res.text();
    expect(html).not.toContain(XSS_G6);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});
