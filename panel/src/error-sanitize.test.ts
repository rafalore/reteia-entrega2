/**
 * error-sanitize.test.ts - Test suite de sanitizacion de errores publicos (CW-156).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';
import { Hono } from 'hono';
import { sanitizePublicErrorMessage, installSafeErrorHandlers } from './error-sanitize';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

describe('sanitizePublicErrorMessage', () => {
  it('keeps safe single-line business messages', () => {
    expect(sanitizePublicErrorMessage('hits agent limit max_agent_steps without auto_approve configured')).toBe(
      'hits agent limit max_agent_steps without auto_approve configured'
    );
    expect(sanitizePublicErrorMessage('No encontramos el tenant "acme".')).toBe('No encontramos el tenant "acme".');
  });

  it('strips stack traces and error headers', () => {
    const stack = 'TypeError: Cannot read properties of undefined\n    at executeNode (/home/claude/comway-FINAL/panel/src/agents/orchestrator-v2.ts:850:11)';
    expect(sanitizePublicErrorMessage(stack)).toBe('Internal Server Error');
    expect(sanitizePublicErrorMessage('Error: boom')).toBe('Internal Server Error');
  });

  it('strips messages with absolute paths', () => {
    expect(sanitizePublicErrorMessage('ENOENT: no such file /var/lib/panel/database/panel.db')).toBe('Internal Server Error');
  });

  it('strips SQL-looking messages', () => {
    expect(sanitizePublicErrorMessage('UNIQUE constraint failed: tenants.slug')).toBe('Internal Server Error');
    expect(sanitizePublicErrorMessage('near "SELECT": syntax error')).toBe('Internal Server Error');
  });

  it('strips multi-line and oversized messages', () => {
    expect(sanitizePublicErrorMessage('line1\nline2')).toBe('Internal Server Error');
    expect(sanitizePublicErrorMessage('x'.repeat(400))).toBe('Internal Server Error');
  });

  it('handles non-string and empty input', () => {
    expect(sanitizePublicErrorMessage(undefined)).toBe('Internal Server Error');
    expect(sanitizePublicErrorMessage(null)).toBe('Internal Server Error');
    expect(sanitizePublicErrorMessage({})).toBe('Internal Server Error');
    expect(sanitizePublicErrorMessage('')).toBe('Internal Server Error');
    expect(sanitizePublicErrorMessage('   ')).toBe('Internal Server Error');
  });

  it('supports a custom canonical fallback', () => {
    expect(sanitizePublicErrorMessage('at foo (/tmp/x.ts:1:1)', 'Boom')).toBe('Boom');
  });
});

describe('installSafeErrorHandlers', () => {
  it('returns canonical 500 text and keeps the route working', async () => {
    const app = new Hono();
    installSafeErrorHandlers(app);
    app.get('/ok', (c) => c.text('fine'));
    app.get('/boom', () => {
      throw new Error('secret internal detail at /etc/panel/config.toml');
    });

    const ok = await app.request('http://localhost/ok');
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('fine');

    const boom = await app.request('http://localhost/boom');
    expect(boom.status).toBe(500);
    expect(await boom.text()).toBe('Internal Server Error');
  });

  it('returns canonical 404 text for unknown routes', async () => {
    const app = new Hono();
    installSafeErrorHandlers(app);
    const res = await app.request('http://localhost/nope');
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('Not Found');
  });
});
