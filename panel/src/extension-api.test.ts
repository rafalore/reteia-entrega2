/**
 * extension-api.test.ts - Tests for the browser extension quick-post API.
 *
 * Validates the Hono routes registered by registerExtensionApi, including
 * API key authentication, CORS preflight, payload validation, draft creation
 * via the LLM pipeline, and usage tracking.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, spyOn } from 'bun:test';
import { Hono } from 'hono';
import { db } from './db';
import { createApiKey, revokeApiKey, listApiKeys, EXTENSION_QUICK_POST_SCOPE } from './api-keys';
import { registerExtensionApi } from './extension-api';
import * as llm from './llm';

/**
 * beforeAll - Ensures required encryption secrets are present for tests.
 *
 * Some modules throw at import time when PANEL_ENCRYPTION_KEY or SESSION_SECRET
 * are missing or too short, so we seed them before any module initializes.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

/**
 * Extension API - End-to-end tests for the extension quick-post endpoint.
 *
 * Sets up a fresh Hono app before each test, cleans the api_keys table,
 * and mocks the LLM content generator so draft creation is deterministic.
 */
describe('Extension API', () => {
  let app: Hono;
  let generateSpy: ReturnType<typeof spyOn>;

  /**
   * beforeEach - Builds a clean Hono app and resets shared state.
   *
   * Registers the extension routes, revokes leftover API keys from previous
   * test runs, and installs a spy on llm.generateContent.
   */
  beforeEach(() => {
    app = new Hono();
    registerExtensionApi(app);
    // Ensure api_keys table exists before cleaning it.
    for (const k of listApiKeys()) revokeApiKey(k.id);
    // Mock the LLM pipeline to return predictable generated content.
    generateSpy = spyOn(llm, 'generateContent').mockResolvedValue({
      success: true,
      text: 'Contenido generado desde la extensión.',
      provider: 'test',
      model: 'test-model',
    });
  });

  /**
   * afterEach - Restores the LLM spy and removes extension drafts.
   *
   * The drafts cleanup is wrapped because the table may not exist if the
   * test failed before the route created it.
   */
  afterEach(() => {
    generateSpy?.mockRestore();
    // Ensure dependent tables exist before cleaning them.
    try { db.prepare('DELETE FROM drafts WHERE category = ?').run('extension'); } catch { /* table may not exist */ }
    for (const k of listApiKeys()) revokeApiKey(k.id);
  });

  /**
   * rejects requests that do not include an API key.
   */
  it('rechaza peticiones sin API key', async () => {
    const res = await app.request('/api/extension/quick-post', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/article', title: 'Test' }),
    });
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain('API key');
  });

  /**
   * rejects requests that provide an invalid or revoked API key.
   */
  it('rechaza una API key inválida', async () => {
    const res = await app.request('/api/extension/quick-post', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Extension-Api-Key': 'rk_invalid',
      },
      body: JSON.stringify({ url: 'https://example.com/article', title: 'Test' }),
    });
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain('inválida');
  });

  /**
   * creates a draft using generated content when a valid scoped API key is supplied.
   */
  it('crea un borrador con contenido generado y API key válida', async () => {
    const key = createApiKey('Test extension key', [EXTENSION_QUICK_POST_SCOPE]);
    const res = await app.request('/api/extension/quick-post', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Extension-Api-Key': key.plaintext,
      },
      body: JSON.stringify({
        url: 'https://example.com/article',
        title: 'Título de prueba',
        selectedText: 'Texto seleccionado de prueba.',
        imageUrl: 'https://example.com/image.png',
        network: 'linkedin_personal',
        tone: 'professional',
      }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.draftId).toBeGreaterThan(0);
    expect(data.previewUrl).toContain(`/admin/review/${data.draftId}`);

    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(data.draftId) as any;
    expect(draft).toBeTruthy();
    expect(draft.title).toBe('Título de prueba');
    expect(draft.content).toBe('Contenido generado desde la extensión.');
    expect(draft.category).toBe('extension');
    expect(draft.network).toBe('linkedin_personal');
    expect(draft.hero_image).toBe('https://example.com/image.png');
  });

  /**
   * responds to CORS preflight requests with the correct allowed headers.
   */
  it('responde a OPTIONS con headers CORS', async () => {
    const res = await app.request('/api/extension/quick-post', {
      method: 'OPTIONS',
      headers: { Origin: 'chrome-extension://abc123' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('chrome-extension://abc123');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  });

  /**
   * returns a validation error when the payload URL is malformed.
   */
  it('valida que la URL sea válida', async () => {
    const key = createApiKey('Test extension key', [EXTENSION_QUICK_POST_SCOPE]);
    const res = await app.request('/api/extension/quick-post', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Extension-Api-Key': key.plaintext,
      },
      body: JSON.stringify({ url: 'not-a-url', title: 'Test' }),
    });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('Datos inválidos');
  });

  /**
   * records the last usage timestamp on the API key after a successful call.
   */
  it('registra uso de la API key', async () => {
    const key = createApiKey('Test extension key', [EXTENSION_QUICK_POST_SCOPE]);
    await app.request('/api/extension/quick-post', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Extension-Api-Key': key.plaintext,
      },
      body: JSON.stringify({ url: 'https://example.com/article', title: 'Test' }),
    });
    const updated = listApiKeys().find(k => k.id === key.id);
    expect(updated?.last_used_at).toBeTruthy();
  });
});
