/**
 * server-settings.test.ts - Integration tests for the server settings admin routes.
 *
 * This file exercises the Hono routes registered by server-settings-routes.ts from
 * an administrator's perspective: rendering the configuration form, persisting values
 * (including encrypted secrets), running connectivity tests against external services,
 * and verifying that database settings override environment variables when computing
 * server-side configuration.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { db, getAppSetting, setAppSetting } from './db';
import { createUser, deleteUser, verifySession, getUserById, createSession } from './auth';
import { getRoleByName, setUserRoles, hasAnyPermission } from './rbac';
import { config, reloadServerSettingsFromDb } from './config';
import { registerServerSettingsRoutes } from './server-settings-routes';
import { encryptSecret, decryptSecret } from './crypto';

/**
 * beforeAll - Ensures the cryptographic and session secrets required by the panel are present.
 *
 * Sets fallback values for PANEL_ENCRYPTION_KEY and SESSION_SECRET when they are missing or
 * too short. Tests that encrypt/decrypt secrets or create sessions depend on these values.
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
 * requireAuth - Factory that builds a Hono middleware enforcing session authentication and RBAC.
 * @param handler - Route handler to run once the user is authenticated and authorized.
 * @param permissions - Permission slugs required to access the handler.
 * @returns Hono middleware that redirects unauthenticated users and rejects unauthorized ones.
 */
function requireAuth(handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) {
  return async (c: any) => {
    const token = getCookie(c, 'session');
    if (!token) return c.redirect('/admin/login');
    const payload = await verifySession(token);
    if (!payload) return c.redirect('/admin/login');
    const user = getUserById(payload.id);
    if (!user) return c.redirect('/admin/login');
    c.set('user', user);
    if (permissions.length && !hasAnyPermission(user.id, permissions)) {
      // Prefer JSON errors for API clients and HTML errors for browser navigation.
      if (c.req.header('accept')?.includes('application/json')) {
        return c.json({ error: 'No tenés permiso para realizar esta acción.' }, 403);
      }
      return c.html('<h1>403 - Acceso denegado</h1>', 403);
    }
    return handler(c, user);
  };
}

/**
 * renderHtml - Small helper that renders an HTML payload through Hono.
 * @param c - Hono request context.
 * @param html - HTML string to return.
 * @param status - Optional HTTP status code (defaults to Hono's c.html behavior).
 * @returns The Hono HTML response.
 */
function renderHtml(c: any, html: string, status?: number) {
  return c.html(html, status);
}

/**
 * buildAdminSession - Creates a disposable admin user and session for route-level tests.
 * @returns Object containing the created user record and the session cookie value.
 */
async function buildAdminSession() {
  // Use a timestamped username so parallel test runs do not collide on unique constraints.
  const username = `server-settings-${Date.now()}`;
  const user = await createUser(username, 'AdminPass1234!!!', 'admin');
  // Grant the admin role so RBAC permission checks pass for protected routes.
  const adminRole = getRoleByName('admin');
  setUserRoles(user.id, [adminRole!.id]);
  const { session } = await createSession(user);
  return { user, session };
}

/**
 * clearServerSettings - Resets all server-related application settings to empty strings.
 *
 * Iterates over the keys managed by the server settings UI, clears their stored values,
 * and reloads the in-memory configuration cache so subsequent assertions see a clean state.
 */
function clearServerSettings() {
  // Keys must stay in sync with the fields exposed by server-settings-routes.ts.
  for (const key of [
    'release_server_url',
    'update_public_key',
    'update_channel',
  ]) {
    setAppSetting(key, '');
  }
  // Flush the cached server configuration derived from app_settings / environment variables.
  reloadServerSettingsFromDb();
}

/**
 * Server settings UI - Integration tests for the administrative server settings routes.
 *
 * Covers rendering the settings form, persisting plain and encrypted values, overriding
 * environment variables from the database, and testing external service connectivity.
 */
describe('Server settings UI', () => {
  /**
   * beforeEach - Clears server settings before every test to avoid state leakage.
   */
  beforeEach(() => {
    clearServerSettings();
  });

  /**
   * afterEach - Cleans up server settings after every test.
   */
  afterEach(() => {
    clearServerSettings();
  });

  /**
   * it - Renders the server settings form with all expected fields.
   */
  it('GET /admin/server-settings muestra el formulario', async () => {
    const { user, session } = await buildAdminSession();
    // Mount the routes under test on a fresh Hono application instance.
    const app = new Hono();
    registerServerSettingsRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/server-settings', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    // The Spanish form labels defined in server-settings-routes.ts must be present.
    expect(text).toContain('Configuración del servidor');
    expect(text).toContain('Release server URL');
    expect(text).toContain('Update public key');
    expect(text).toContain('Guardar configuración');
    deleteUser(user.id);
  });

  /**
   * it - Persists server settings and encrypts sensitive secrets before storage.
   */
  it('POST /admin/server-settings/save guarda settings en app_settings', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerServerSettingsRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/server-settings/save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `session=${session}`,
      },
      body: new URLSearchParams({
        release_server_url: 'https://releases.example.com',
        update_public_key: '-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----',
        update_channel: 'beta',
      }),
    });

    // The route redirects back to the form with a status message.
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('message=');

    expect(getAppSetting('release_server_url')).toBe('https://releases.example.com');
    expect(getAppSetting('update_channel')).toBe('beta');

    // Sensitive keys must be stored encrypted and round-trip through decryptSecret.
    const encryptedPublicKey = getAppSetting('update_public_key');
    expect(encryptedPublicKey).toBeTruthy();
    expect(decryptSecret(encryptedPublicKey)).toContain('PUBLIC KEY');

    deleteUser(user.id);
  });

  /**
   * it - Verifies that database settings take precedence over environment variables.
   */
  it('app_settings tiene prioridad sobre .env para server settings', async () => {
    // Temporarily override environment variables to simulate production .env values.
    process.env.RELEASE_SERVER_URL = 'https://releases-env.example.com';
    process.env.UPDATE_CHANNEL = 'edge';

    setAppSetting('release_server_url', 'https://releases-db.example.com');
    setAppSetting('update_channel', 'stable');
    reloadServerSettingsFromDb();

    // The cached config must reflect app_settings, not the environment overrides.
    expect(config.server.releaseServerUrl).toBe('https://releases-db.example.com');
    expect(config.server.updateChannel).toBe('stable');

    // Clean up the environment overrides so later tests see the default test environment.
    delete process.env.RELEASE_SERVER_URL;
    delete process.env.UPDATE_CHANNEL;
  });

  /**
   * it - Exercises the Test buttons with a mocked global fetch implementation.
   */
  it('botones Test devuelven resultado (mock fetch)', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerServerSettingsRoutes(app, requireAuth, renderHtml);

    setAppSetting('release_server_url', 'https://releases.example.com');
    setAppSetting('update_channel', 'stable');
    reloadServerSettingsFromDb();

    // Capture the original fetch and replace it with deterministic mock responses.
    const originalFetch = global.fetch;
    global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/releases')) {
        return new Response(JSON.stringify([{ version: '1.0.0' }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    try {
      const releaseRes = await app.request('/admin/server-settings/test/release', {
        method: 'POST',
        headers: { Cookie: `session=${session}` },
      });
      expect(releaseRes.status).toBe(302);
      expect(releaseRes.headers.get('location')).toContain('OK');
    } finally {
      // Always restore the real fetch so subsequent tests are not affected.
      global.fetch = originalFetch;
    }

    deleteUser(user.id);
  });
});
