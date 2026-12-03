/**
 * media-settings.test.ts - Tests for the ffmpeg media settings module.
 *
 * Covers:
 *   - checkFfmpegStatus() shape and basic behavior.
 *   - notifyFfmpegMissing() creates a notification record.
 *   - /admin/settings/media UI renders for authorized users.
 *   - /admin/settings/media/check refreshes the status.
 *   - /admin/api/media/ffmpeg-status returns JSON.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { execFileSync } from 'child_process';
import { resolve } from 'path';
import { db, getAllNotifications, deleteNotification } from './db';
import { createUser, deleteUser, verifySession, getUserById, createSession } from './auth';
import { getRoleByName, setUserRoles, hasAnyPermission } from './rbac';
import { registerMediaSettingsRoutes, checkFfmpegStatus, notifyFfmpegMissing } from './media-settings';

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
 * requireAuth - Factory that builds a Hono middleware enforcing session authentication and RBAC.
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
 */
function renderHtml(c: any, html: string, status?: number) {
  return c.html(html, status);
}

/**
 * buildAdminSession - Creates a disposable admin user and session for route-level tests.
 */
async function buildAdminSession() {
  const username = `media-settings-${Date.now()}`;
  const user = await createUser(username, 'AdminPass1234!!!', 'admin');
  const adminRole = getRoleByName('admin');
  setUserRoles(user.id, [adminRole!.id]);
  const { session } = await createSession(user);
  return { user, session };
}

/**
 * clearNotifications - Removes all notifications created during tests.
 */
function clearNotifications() {
  for (const n of getAllNotifications()) {
    deleteNotification(n.id);
  }
}

/**
 * Media settings module tests.
 */
describe('Media settings module', () => {
  beforeEach(() => {
    clearNotifications();
  });

  afterEach(() => {
    clearNotifications();
  });

  /**
   * it - Returns a structured status object with required boolean flags.
   */
  it('checkFfmpegStatus devuelve estado estructurado', () => {
    const status = checkFfmpegStatus();
    expect(typeof status.ok).toBe('boolean');
    expect(typeof status.ffmpeg).toBe('boolean');
    expect(typeof status.ffprobe).toBe('boolean');
    expect(typeof status.libx264).toBe('boolean');
    expect(typeof status.libx265).toBe('boolean');
    expect(typeof status.aac).toBe('boolean');
    expect(status.os).toBeOneOf(['debian', 'rhel-dnf', 'rhel-yum', 'macos', 'linux', 'unknown']);
    expect(status.message.length).toBeGreaterThan(0);
  });

  /**
   * it - Creates an unread notification when ffmpeg is reported missing.
   */
  it('notifyFfmpegMissing crea una notificación de administrador', () => {
    notifyFfmpegMissing();
    const notifications = getAllNotifications();
    expect(notifications.length).toBe(1);
    expect(notifications[0].type).toBe('warning');
    expect(notifications[0].title).toBe('ffmpeg no está instalado');
    expect(notifications[0].link).toBe('/admin/settings/media');
    expect(notifications[0].is_read).toBe(0);
  });

  /**
   * it - Renders the media settings page with the ffmpeg status indicator.
   */
  it('GET /admin/settings/media muestra el estado de ffmpeg', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerMediaSettingsRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/settings/media', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Configuración de medios');
    expect(text).toContain('Estado de ffmpeg');
    expect(text).toContain('ffmpeg');
    expect(text).toContain('ffprobe');
    expect(text).toContain('Guía');

    deleteUser(user.id);
  });

  /**
   * it - Refresh endpoint re-renders the page with a status message.
   */
  it('POST /admin/settings/media/check refresca el estado', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerMediaSettingsRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/settings/media/check', {
      method: 'POST',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('ffmpeg');
    expect(text).toContain('Verificar nuevamente');

    deleteUser(user.id);
  });

  /**
   * it - JSON API returns the current ffmpeg status.
   */
  it('GET /admin/api/media/ffmpeg-status devuelve JSON', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerMediaSettingsRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/api/media/ffmpeg-status', {
      method: 'GET',
      headers: {
        Cookie: `session=${session}`,
        Accept: 'application/json',
      },
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as ReturnType<typeof checkFfmpegStatus>;
    expect(typeof data.ok).toBe('boolean');
    expect(typeof data.ffmpeg).toBe('boolean');
    expect(typeof data.ffprobe).toBe('boolean');

    deleteUser(user.id);
  });
});
