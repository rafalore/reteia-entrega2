/**
 * embed.test.ts - Tests for the embeddable client-site chat widget.
 *
 * Covers:
 *   - GET /embed.js serves the widget IIFE (and a console.log notice when the
 *     embed feature is disabled, so host sites never break).
 *   - POST /api/embed/chat gating: disabled -> 403, invalid message -> 400.
 *   - Knowledge-base answers: LLM path with <info> snippets in the prompt,
 *     generic greeting without ready sources (no LLM call), and raw snippet
 *     fallback when the LLM fails.
 *   - Domain allowlist: unknown Origin -> 403, allowed/subdomain Origin -> 200
 *     with the CORS header reflected.
 *   - Rate limit: the 11th rapid request from one IP -> 429.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from 'bun:test';
import { Hono } from 'hono';
import { execFileSync } from 'child_process';
import { resolve } from 'path';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };

/* Deterministic LLM double (same pattern as docs-chat.test.ts): the embed
 * tests exercise retrieval + prompt plumbing, not the network. */
let llmCalls: Array<{ prompt?: string; system?: string }> = [];
let llmShouldFail = false;
mock.module('./llm', () => ({
  generateContent: async (opts: { prompt: string; system?: string }) => {
    llmCalls.push({ prompt: opts.prompt, system: opts.system });
    if (llmShouldFail) return { success: false, text: '', error: 'sin provider en tests' };
    return { success: true, text: 'Respuesta simulada del asistente virtual.' };
  },
}));
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

import {
  EMBED_WIDGET_JS,
  answerEmbedQuestion,
  getEmbedConfig,
  registerEmbedRoutes,
} from './embed';
import {
  createKnowledgeSource,
  deleteKnowledgeSource,
  listKnowledgeSources,
  setAppSetting,
} from './db';
import { getBrand } from './brand';

/**
 * beforeAll - Ensures the test database schema and required secrets are ready.
 */
beforeAll(() => {
  execFileSync('bun', ['run', 'scripts/migrate.ts'], { cwd: resolve(import.meta.dir, '..'), env: { ...process.env, NODE_ENV: 'test', SESSION_SECRET: process.env.SESSION_SECRET || 'test-session-secret-32chars-long!!', PANEL_ENCRYPTION_KEY: process.env.PANEL_ENCRYPTION_KEY || 'test-encryption-key-32chars-long!!' } });
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

/**
 * cleanKnowledgeSources - Remove every knowledge source of company 1 so each
 * test starts from a known (empty) KB regardless of the seed DB contents.
 */
function cleanKnowledgeSources() {
  for (const source of listKnowledgeSources(1)) deleteKnowledgeSource(source.id);
}

/**
 * buildApp - Fresh Hono app with only the embed routes registered.
 */
function buildApp(): Hono {
  const app = new Hono();
  registerEmbedRoutes(app);
  return app;
}

/**
 * postChat - POST /api/embed/chat with a JSON body.
 */
function postChat(app: Hono, message: string, headers: Record<string, string> = {}) {
  return app.request('/api/embed/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ message }),
  });
}

beforeEach(() => {
  setAppSetting('embed_chat_enabled', 'false');
  setAppSetting('embed_chat_domains', '');
  cleanKnowledgeSources();
  llmCalls = [];
  llmShouldFail = false;
});

afterAll(() => {
  setAppSetting('embed_chat_enabled', 'false');
  setAppSetting('embed_chat_domains', '');
  cleanKnowledgeSources();
});

describe('GET /embed.js', () => {
  it('serves the widget IIFE as JavaScript when the embed is enabled', async () => {
    setAppSetting('embed_chat_enabled', 'true');
    const app = buildApp();
    const res = await app.request('/embed.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('javascript');
    const body = await res.text();
    expect(body).toContain('(function');
    expect(body).toContain('reteia-embed-btn');
    expect(body).toContain('/api/embed/chat');
  });

  it('serves a console.log notice (no widget) when the embed is disabled', async () => {
    const app = buildApp();
    const res = await app.request('/embed.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('javascript');
    const body = await res.text();
    expect(body).toContain('console.log');
    expect(body).not.toContain('reteia-embed-btn');
  });
});

describe('POST /api/embed/chat gating', () => {
  it('returns 403 when the embed is disabled', async () => {
    const app = buildApp();
    const res = await postChat(app, 'Hola, ¿qué horarios tienen?');
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toBeTruthy();
  });

  it('returns 400 for an empty message', async () => {
    setAppSetting('embed_chat_enabled', 'true');
    const app = buildApp();
    const res = await postChat(app, '   ');
    expect(res.status).toBe(400);
  });

  it('answers preflight OPTIONS with 204 and CORS headers', async () => {
    setAppSetting('embed_chat_enabled', 'true');
    const app = buildApp();
    const res = await app.request('/api/embed/chat', {
      method: 'OPTIONS',
      headers: { Origin: 'https://cliente.com' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://cliente.com');
  });
});

describe('knowledge-base answers', () => {
  it('uses the LLM with the source info when a ready source exists', async () => {
    setAppSetting('embed_chat_enabled', 'true');
    createKnowledgeSource(
      'qa',
      '¿Cuál es el horario de atención?',
      'El horario de atención es de lunes a viernes de 9 a 18 hs. Los sábados atendemos de 9 a 13 hs en sucursal Centro.',
      'ready',
      1
    );
    const app = buildApp();
    const res = await postChat(app, '¿Cuál es el horario de atención?', {
      Origin: 'https://cliente.com',
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.answer).toBe('Respuesta simulada del asistente virtual.');
    expect(res.headers.get('access-control-allow-origin')).toBe('https://cliente.com');

    expect(llmCalls.length).toBe(1);
    const brand = getBrand();
    expect(llmCalls[0].system).toContain(brand.company_name);
    expect(llmCalls[0].system).toContain(brand.website_url);
    expect(llmCalls[0].prompt).toContain('<info>');
    expect(llmCalls[0].prompt).toContain('9 a 18');
  });

  it('answers a generic greeting without calling the LLM when no ready source exists', async () => {
    setAppSetting('embed_chat_enabled', 'true');
    createKnowledgeSource('qa', 'Pendiente', 'Texto aún no procesado.', 'pending', 1);
    const app = buildApp();
    const res = await postChat(app, 'Hola');
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.answer).toContain('Todavía estoy aprendiendo');
    expect(llmCalls.length).toBe(0);
  });

  it('falls back to raw snippets when the LLM fails', async () => {
    setAppSetting('embed_chat_enabled', 'true');
    llmShouldFail = true;
    createKnowledgeSource(
      'qa',
      'Horarios',
      'El horario de atención es de lunes a viernes de 9 a 18 hs.',
      'ready',
      1
    );
    const app = buildApp();
    const res = await postChat(app, '¿Qué horario tienen?');
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.answer).toContain('Esto es lo que tengo en mi base de conocimiento');
    expect(data.answer).toContain('9 a 18');
  });

  it('answerEmbedQuestion marks usedKb=false without ready sources', async () => {
    const result = await answerEmbedQuestion('Hola', []);
    expect(result.usedKb).toBe(false);
    expect(result.answer).toContain('Todavía estoy aprendiendo');
    expect(llmCalls.length).toBe(0);
  });

  it('getEmbedConfig parses the comma-separated domain allowlist', () => {
    setAppSetting('embed_chat_enabled', 'true');
    setAppSetting('embed_chat_domains', 'example.com, https://otro.com , ,');
    const config = getEmbedConfig();
    expect(config.enabled).toBe(true);
    expect(config.domains).toEqual(['example.com', 'https://otro.com']);
  });
});

describe('domain allowlist', () => {
  it('rejects a non-allowed Origin with 403', async () => {
    setAppSetting('embed_chat_enabled', 'true');
    setAppSetting('embed_chat_domains', 'example.com');
    const app = buildApp();
    const res = await postChat(app, 'Hola', { Origin: 'https://malicious.io' });
    expect(res.status).toBe(403);
  });

  it('accepts an allowed Origin and its subdomains, reflecting CORS', async () => {
    setAppSetting('embed_chat_enabled', 'true');
    setAppSetting('embed_chat_domains', 'example.com');
    const app = buildApp();

    const exact = await postChat(app, 'Hola', { Origin: 'https://example.com' });
    expect(exact.status).toBe(200);
    expect(exact.headers.get('access-control-allow-origin')).toBe('https://example.com');

    const sub = await postChat(app, 'Hola de nuevo', { Origin: 'https://app.example.com' });
    expect(sub.status).toBe(200);

    const other = await postChat(app, 'Hola otra vez', { Origin: 'https://notexample.com' });
    expect(other.status).toBe(403);
  });
});

describe('rate limit', () => {
  it('returns 429 on the 11th rapid request from the same IP', async () => {
    setAppSetting('embed_chat_enabled', 'true');
    const app = buildApp();
    const headers = { 'x-forwarded-for': '203.0.113.99' };
    let lastStatus = 0;
    for (let i = 0; i < 11; i++) {
      const res = await postChat(app, `mensaje ${i}`, headers);
      lastStatus = res.status;
      if (i < 10) expect(res.status).toBe(200);
    }
    expect(lastStatus).toBe(429);
    const data = await (await postChat(app, 'otro', headers)).json().catch(() => ({}));
    expect(data).toBeTruthy();
  });
});

describe('EMBED_WIDGET_JS', () => {
  it('ships a self-contained IIFE with the reteia- class prefix', () => {
    expect(EMBED_WIDGET_JS).toContain("(function ()");
    expect(EMBED_WIDGET_JS).toContain('data-url');
    expect(EMBED_WIDGET_JS).toContain('2147483000');
    expect(EMBED_WIDGET_JS).not.toContain('attachShadow');
  });
});
