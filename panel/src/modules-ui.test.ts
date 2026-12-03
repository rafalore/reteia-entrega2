/**
 * modules-ui.test.ts - Tests for the on/off module system UI (F2).
 *
 * Covers:
 *   - GET /admin/modules renders the modules page (presets, search, always-on).
 *   - GET /admin/api/modules returns groups, presets and core modules.
 *   - PUT /admin/api/modules/:feature persists toggles (admin) and rejects
 *     users without modules.manage (read-only mode).
 *   - Server-side sidebar filtering: disabled modules disappear from layout().
 *   - featureGateMiddleware returns a friendly HTML 403 (and JSON with the
 *     feature name when Accept: application/json).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { execFileSync } from 'child_process';
import { resolve } from 'path';
import {
  setFeatureOverride,
  getFeatureOverride,
  deleteFeatureOverride,
  clearFeatureOverrides,
} from './db';
import { createUser, deleteUser, verifySession, getUserById, createSession } from './auth';
import { getRoleByName, setUserRoles, hasAnyPermission } from './rbac';
import { registerModuleRoutes } from './modules-routes';
import { featureGateMiddleware } from './features';
import { setFeatureOverrideProvider } from './license';
import { layout } from './views';

/**
 * beforeAll - Ensures the test database schema and required secrets are ready.
 */
beforeAll(() => {
  // Hermetic: wire the db.ts override provider (a previous test file may have unplugged it).
  setFeatureOverrideProvider((feature: string) => getFeatureOverride(feature));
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
 * buildSession - Creates a disposable user (role: admin | editor) and session.
 */
async function buildSession(role: 'admin' | 'editor' = 'admin') {
  const username = `modules-ui-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const user = await createUser(username, 'AdminPass1234!!!', role);
  if (role === 'admin') {
    const adminRole = getRoleByName('admin');
    setUserRoles(user.id, [adminRole!.id]);
  }
  const { session } = await createSession(user);
  return { user, session };
}

describe('Modules UI (F2)', () => {
  beforeEach(() => {
    delete process.env.RETEIA_LICENSE_TOKEN;
    delete process.env.RETEIA_LICENSE_PUBLIC_KEY;
    clearFeatureOverrides();
  });

  it('GET /admin/modules muestra la página de módulos', async () => {
    const { user, session } = await buildSession('admin');
    const app = new Hono();
    registerModuleRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/modules', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Módulos del panel');
    expect(text).toContain('Siempre activo');
    expect(text).toContain('Buscar módulo');
    expect(text).toContain('Restaurar valores por defecto');
    expect(text).toContain('Esencial');
    expect(text).toContain('data-mod-preset="total"');

    deleteUser(user.id);
  });

  it('GET /admin/modules en modo solo lectura para usuarios sin modules.manage', async () => {
    const { user, session } = await buildSession('editor');
    const app = new Hono();
    registerModuleRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/modules', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('modo solo lectura');
    // Read-only users get no working controls.
    expect(text).not.toContain('data-mod-preset=');
    expect(text).not.toContain('Restaurar valores por defecto');

    deleteUser(user.id);
  });

  it('GET /admin/api/modules devuelve grupos, presets y módulos core', async () => {
    const { user, session } = await buildSession('admin');
    const app = new Hono();
    registerModuleRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/api/modules', {
      method: 'GET',
      headers: { Cookie: `session=${session}`, Accept: 'application/json' },
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(Array.isArray(data.groups)).toBe(true);
    expect(data.groups.length).toBeGreaterThan(0);
    expect(Array.isArray(data.presets)).toBe(true);
    expect(data.presets.map((p: any) => p.id)).toContain('esencial');
    expect(data.presets.map((p: any) => p.id)).toContain('total');
    expect(Array.isArray(data.core)).toBe(true);
    expect(data.core.length).toBeGreaterThan(0);
    const allModules = data.groups.flatMap((g: any) => g.modules);
    expect(allModules.length).toBeGreaterThan(0);
    expect(allModules.every((m: any) => typeof m.state === 'string')).toBe(true);

    deleteUser(user.id);
  });

  it('PUT toggle persiste el estado del módulo', async () => {
    const { user, session } = await buildSession('admin');
    const app = new Hono();
    registerModuleRoutes(app, requireAuth, renderHtml);

    const putRes = await app.request('/admin/api/modules/rss_feeds', {
      method: 'PUT',
      headers: { Cookie: `session=${session}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    expect(putRes.status).toBe(200);
    expect(getFeatureOverride('rss_feeds')).toBe(false);

    const getRes = await app.request('/admin/api/modules', {
      method: 'GET',
      headers: { Cookie: `session=${session}`, Accept: 'application/json' },
    });
    const data = (await getRes.json()) as any;
    const rss = data.groups.flatMap((g: any) => g.modules).find((m: any) => m.feature === 'rss_feeds');
    expect(rss.state).toBe('off');
    expect(rss.reason).toContain('Lo apagaste vos');

    deleteUser(user.id);
  });

  it('PUT toggle devuelve 403 sin permiso modules.manage', async () => {
    const { user, session } = await buildSession('editor');
    const app = new Hono();
    registerModuleRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/api/modules/rss_feeds', {
      method: 'PUT',
      headers: { Cookie: `session=${session}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });

    expect(res.status).toBe(403);
    // The toggle must not have been persisted.
    expect(getFeatureOverride('rss_feeds')).toBeUndefined();

    deleteUser(user.id);
  });

  it('el sidebar oculta módulos desactivados (filtrado server-side)', () => {
    const user = { username: 'mod-filter', role: 'admin' };
    const before = layout('Panel de control', '', user);
    expect(before).toContain('/admin/ab-tests');
    expect(before).toContain('/admin/modules');

    setFeatureOverride('ab_testing', false);
    try {
      const after = layout('Panel de control', '', user);
      expect(after).not.toContain('/admin/ab-tests');
      // Unrelated entries and the Módulos page itself stay visible.
      expect(after).toContain('/admin/modules');
      expect(after).toContain('/admin/settings');
    } finally {
      deleteFeatureOverride('ab_testing');
    }
  });

  it('featureGateMiddleware devuelve HTML 403 amigable y JSON con la feature', async () => {
    setFeatureOverride('rss_feeds', false);
    try {
      const app = new Hono();
      app.use('/admin/*', featureGateMiddleware());
      app.get('/admin/rss-feeds', (c) => c.text('ok'));

      const htmlRes = await app.request('/admin/rss-feeds', { method: 'GET' });
      expect(htmlRes.status).toBe(403);
      const html = await htmlRes.text();
      expect(html).toContain('no está activada');
      expect(html).toContain('/admin/modules');

      const jsonRes = await app.request('/admin/rss-feeds', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      expect(jsonRes.status).toBe(403);
      const json = (await jsonRes.json()) as any;
      expect(json.feature).toBe('rss_feeds');
      expect(typeof json.error).toBe('string');
    } finally {
      deleteFeatureOverride('rss_feeds');
    }
  });
});
