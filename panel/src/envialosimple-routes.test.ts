/**
 * envialosimple-routes.test.ts - Integration tests for the EnvialoSimple settings routes.
 *
 * This file exercises the Hono routes registered by envialosimple-routes.ts from
 * an administrator's perspective: rendering the settings page, persisting the
 * encrypted API key (write-only: blank keeps the stored key), running the
 * connectivity test against a mocked EnvialoSimple API, and browsing contact
 * lists with mocked fetch responses.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'bun:test';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { db, getAppSetting, setAppSetting } from './db';
import { createUser, deleteUser, verifySession, getUserById, createSession } from './auth';
import { getRoleByName, setUserRoles, hasAnyPermission } from './rbac';
import { encryptSecret, decryptSecret } from './crypto';
import { config } from './config';
import { registerEnvialoSimpleRoutes } from './envialosimple-routes';

/**
 * savedEnvApiKey - Captured ENVIALOSIMPLE_API_KEY fallback so tests that assume
 * "no key configured" stay independent of a real key present in .env.
 */
let savedEnvApiKey = '';

/**
 * beforeAll - Ensures the cryptographic and session secrets required by the panel are present.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
  savedEnvApiKey = config.notifications.envialoSimpleApiKey;
});

/**
 * beforeEach - Neutralizes the env var API key fallback for every test.
 */
beforeEach(() => {
  config.notifications.envialoSimpleApiKey = '';
});

/**
 * afterAll - Restores the env var API key fallback captured at startup.
 */
afterAll(() => {
  config.notifications.envialoSimpleApiKey = savedEnvApiKey;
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
  const username = `envialosimple-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(username, 'AdminPass1234!!!', 'admin');
  const adminRole = getRoleByName('admin');
  setUserRoles(user.id, [adminRole!.id]);
  const { session } = await createSession(user);
  return { user, session };
}

/**
 * EnvialoSimple settings UI - Integration tests for the EnvialoSimple settings routes.
 */
describe('EnvialoSimple settings UI', () => {
  const originalFetch = globalThis.fetch;

  /**
   * beforeEach - Clears EnvialoSimple settings before every test to avoid state leakage.
   */
  beforeEach(() => {
    db.prepare("DELETE FROM app_settings WHERE key LIKE 'envialosimple_%'").run();
    setAppSetting('envialosimple_enabled', 'false');
    setAppSetting('envialosimple_api_key', '');
  });

  /**
   * afterEach - Restores the original fetch.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /**
   * it - Redirects unauthenticated visitors to the login page.
   */
  it('GET /admin/settings/envialosimple redirige a login sin sesión', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/settings/envialosimple', { method: 'GET' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/login');
  });

  /**
   * it - Renders the settings page for an authenticated admin.
   */
  it('GET /admin/settings/envialosimple muestra la página de configuración', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/settings/envialosimple', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Reteia Mailing');
    expect(text).toContain('API key del servicio de mailing');
    expect(text).toContain('Dejar en blanco para mantener');
    expect(text).toContain('Inactivo');
    deleteUser(user.id);
  });

  /**
   * it - Persists the encrypted key and the enabled flag.
   */
  it('POST /admin/settings/envialosimple/save guarda la API key cifrada', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/settings/envialosimple/save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `session=${session}`,
      },
      body: new URLSearchParams({
        envialosimple_enabled: 'on',
        envialosimple_api_key: 'ESMS-NEW-KEY',
      }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('message=');

    expect(getAppSetting('envialosimple_enabled')).toBe('true');
    const stored = getAppSetting('envialosimple_api_key');
    expect(stored).toBeTruthy();
    expect(stored).not.toContain('ESMS-NEW-KEY');
    expect(decryptSecret(stored)).toBe('ESMS-NEW-KEY');
    deleteUser(user.id);
  });

  /**
   * it - Keeps the stored key when the form is saved with a blank key field.
   */
  it('POST save con API key en blanco conserva la clave guardada', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-OLD-KEY') ?? '');

    const res = await app.request('/admin/settings/envialosimple/save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `session=${session}`,
      },
      body: new URLSearchParams({ envialosimple_enabled: 'on' }),
    });

    expect(res.status).toBe(302);
    expect(decryptSecret(getAppSetting('envialosimple_api_key'))).toBe('ESMS-OLD-KEY');
    deleteUser(user.id);
  });

  /**
   * it - Shows a success alert with profile data on a successful test connection.
   */
  it('POST /admin/settings/envialosimple/test muestra perfil en alerta de éxito', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');
    (globalThis.fetch as any) = async () => new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        id: 7,
        name: 'Comway SRL',
        username: 'comway',
        email: 'info@comway.com.ar',
        subscription: { Type: 'Pro' },
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const res = await app.request('/admin/settings/envialosimple/test', {
      method: 'POST',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Conexión con Reteia Mailing OK');
    expect(text).toContain('Comway SRL');
    expect(text).toContain('info@comway.com.ar');
    expect(text).toContain('Pro');
    deleteUser(user.id);
  });

  /**
   * it - Shows an error alert when the test connection fails.
   */
  it('POST /admin/settings/envialosimple/test muestra alerta de error', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');
    (globalThis.fetch as any) = async () => new Response(JSON.stringify({ status: 'error', code: 401 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });

    const res = await app.request('/admin/settings/envialosimple/test', {
      method: 'POST',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain('Error en test de conexión');
    expect(text).not.toContain('ESMS-TEST-KEY');
    deleteUser(user.id);
  });

  /**
   * it - Prompts to configure the key first when listing without a key.
   */
  it('GET /admin/settings/envialosimple/lists sin API key pide configurarla primero', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/settings/envialosimple/lists', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain('Configurá primero la API key');
    deleteUser(user.id);
  });

  /**
   * it - Renders the contact lists returned by the API.
   */
  it('GET /admin/settings/envialosimple/lists renderiza las listas de contactos', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');
    (globalThis.fetch as any) = async () => new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        pages: 1,
        data: [
          { id: 1, name: 'Clientes', count: 120, lastSend: '2026-10-01T10:00:00Z' },
          { id: 2, name: 'Prospectos', count: 45, lastSend: null },
        ],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const res = await app.request('/admin/settings/envialosimple/lists?page=1', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Clientes');
    expect(text).toContain('Prospectos');
    expect(text).toContain('120');
    deleteUser(user.id);
  });

  /**
   * it - Shows an error alert when the lists endpoint fails.
   */
  it('GET /admin/settings/envialosimple/lists muestra alerta cuando la API falla', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');
    (globalThis.fetch as any) = async () => new Response(JSON.stringify({ status: 'error', code: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });

    const res = await app.request('/admin/settings/envialosimple/lists', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('No se pudieron cargar las listas');
    deleteUser(user.id);
  });
});

/**
 * Reteia Mailing routes (CW-165) - Integration tests for the white-label mailing module:
 * list creation, list contacts, contact creation/subscription and campaigns.
 */
describe('Reteia Mailing routes (CW-165)', () => {
  const originalFetch = globalThis.fetch;

  /**
   * beforeEach - Clears EnvialoSimple settings before every test to avoid state leakage.
   */
  beforeEach(() => {
    db.prepare("DELETE FROM app_settings WHERE key LIKE 'envialosimple_%'").run();
    setAppSetting('envialosimple_enabled', 'false');
    setAppSetting('envialosimple_api_key', '');
  });

  /**
   * afterEach - Restores the original fetch.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /**
   * mockMailingApi - Routes mocked fetch responses per endpoint path.
   * @param handlers - Map of path substring to Response factory.
   */
  function mockMailingApi(handlers: Record<string, () => Response>) {
    (globalThis.fetch as any) = async (url: unknown) => {
      const u = String(url);
      for (const [path, factory] of Object.entries(handlers)) {
        if (u.includes(path)) return factory();
      }
      return new Response(JSON.stringify({ status: 'error', code: 404 }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  }

  /**
   * seedKey - Stores an encrypted API key so routes reach the API layer.
   */
  function seedKey() {
    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');
  }

  const okJson = (data: unknown) => new Response(JSON.stringify({ status: 'ok', code: 200, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

  const errJson = (code: number) => new Response(JSON.stringify({ status: 'error', code }), {
    status: code,
    headers: { 'Content-Type': 'application/json' },
  });

  const listsHandler = () => okJson({
    current_page: 1,
    last_page: 1,
    data: [
      { id: 1, name: 'Clientes', count: 120, lastSend: '2026-10-01T10:00:00Z' },
      { id: 2, name: 'Prospectos', count: 45, lastSend: null },
    ],
  });

  /**
   * it - Redirects unauthenticated visitors to the login page on the new POSTs.
   */
  it('POSTs de mailing redirigen a login sin sesión', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    for (const path of [
      '/admin/settings/envialosimple/lists/create',
      '/admin/settings/envialosimple/contacts/create',
      '/admin/settings/envialosimple/campaigns/create',
      '/admin/settings/envialosimple/campaigns/send',
      '/admin/settings/envialosimple/campaigns/status',
    ]) {
      const res = await app.request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ name: 'X' }),
      });
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toContain('/admin/login');
    }
  });

  /**
   * it - Creates a list and redirects to the lists view with a success message.
   */
  it('POST /lists/create crea la lista y redirige al listado', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: string[] = [];
    (globalThis.fetch as any) = async (url: unknown) => {
      calls.push(String(url));
      return okJson({ id: 5, name: 'Clientes VIP' });
    };

    const res = await app.request('/admin/settings/envialosimple/lists/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ name: 'Clientes VIP' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/settings/envialosimple/lists');
    expect(res.headers.get('location')).toContain('message=');
    expect(calls[0]).toContain('/listscontacts/create');
    deleteUser(user.id);
  });

  /**
   * it - Surfaces API errors when list creation fails.
   */
  it('POST /lists/create con error de API redirige con mensaje de error', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    (globalThis.fetch as any) = async () => errJson(500);

    const res = await app.request('/admin/settings/envialosimple/lists/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ name: 'Clientes VIP' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
    deleteUser(user.id);
  });

  /**
   * it - Rejects a blank list name with an error redirect.
   */
  it('POST /lists/create con nombre vacío redirige con error', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();

    const res = await app.request('/admin/settings/envialosimple/lists/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ name: '   ' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
    deleteUser(user.id);
  });

  /**
   * it - Renders the contacts of a list.
   */
  it('GET /lists/:id/contacts renderiza los contactos de la lista', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    (globalThis.fetch as any) = async () => okJson({
      current_page: 1,
      last_page: 1,
      data: [
        { id: 1, email: 'ana@ejemplo.com', created: '2026-10-01 10:00:00', lastSend: null, suscriptions: [] },
        { id: 2, email: 'ben@ejemplo.com', created: '2026-10-02 10:00:00' },
      ],
    });

    const res = await app.request('/admin/settings/envialosimple/lists/9/contacts?page=1', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('ana@ejemplo.com');
    expect(text).toContain('ben@ejemplo.com');
    expect(text).toContain('Fecha de suscripción');
    deleteUser(user.id);
  });

  /**
   * it - Shows an empty state when the list has no contacts.
   */
  it('GET /lists/:id/contacts muestra estado vacío sin contactos', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    (globalThis.fetch as any) = async () => okJson({ pages: 0, data: [] });

    const res = await app.request('/admin/settings/envialosimple/lists/9/contacts', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('no tiene contactos');
    deleteUser(user.id);
  });

  /**
   * it - Surfaces an error alert when the contacts endpoint fails.
   */
  it('GET /lists/:id/contacts muestra alerta cuando la API falla', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    (globalThis.fetch as any) = async () => errJson(500);

    const res = await app.request('/admin/settings/envialosimple/lists/9/contacts', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('No se pudieron cargar los contactos');
    deleteUser(user.id);
  });

  /**
   * it - Creates a contact and subscribes it to the selected list.
   */
  it('POST /contacts/create con lista suscribe el contacto', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      if (String(url).includes('/contacts/create')) return okJson({ id: 42, email: 'nuevo@ejemplo.com' });
      return okJson({ data: true });
    };

    const res = await app.request('/admin/settings/envialosimple/contacts/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ email: 'nuevo@ejemplo.com', listId: '9' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('message=');
    expect(calls.length).toBe(2);
    expect(calls[0].url).toContain('/contacts/create');
    expect(calls[1].url).toContain('/contacts/suscribe');
    expect(calls[1].body.get('listId')).toBe('9');
    expect(calls[1].body.getAll('contactsIds[]')).toEqual(['42']);
    deleteUser(user.id);
  });

  /**
   * it - Creates an unassigned contact when no list is selected.
   */
  it('POST /contacts/create sin lista solo crea el contacto', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: string[] = [];
    (globalThis.fetch as any) = async (url: unknown) => {
      calls.push(String(url));
      return okJson({ id: 43, email: 'solo@ejemplo.com' });
    };

    const res = await app.request('/admin/settings/envialosimple/contacts/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ email: 'solo@ejemplo.com', listId: '' }),
    });

    expect(res.status).toBe(302);
    expect(calls.length).toBe(1);
    expect(calls[0]).toContain('/contacts/create');
    deleteUser(user.id);
  });

  /**
   * it - Rejects an invalid contact email.
   */
  it('POST /contacts/create con email inválido redirige con error', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();

    const res = await app.request('/admin/settings/envialosimple/contacts/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ email: 'no-es-un-email', listId: '' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
    deleteUser(user.id);
  });

  /**
   * it - Renders the campaigns table with per-row actions and the create form.
   */
  it('GET /campaigns renderiza campañas y formulario de creación', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    mockMailingApi({
      '/campaign/getAll': () => okJson({
        current_page: 1,
        last_page: 1,
        data: [
          { id: 10, name: 'Lanzamiento octubre', status: 'draft', created: '2026-10-01 10:00:00', type_send: 'now', recipients_count: 250, schedule_send_date: null },
          { id: 11, name: 'Newsletter', status: 'completed', created: '2026-10-05 12:00:00', type_send: 'schedule', recipients_count: 120, schedule_send_date: '2026-10-12 09:00:00' },
        ],
      }),
      '/listscontacts/getall': listsHandler,
    });

    const res = await app.request('/admin/settings/envialosimple/campaigns', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Lanzamiento octubre');
    expect(text).toContain('Newsletter');
    expect(text).toContain('Enviar ahora');
    expect(text).toContain('Nueva campaña');
    expect(text).toContain('Trackear clics en los links');
    expect(text).toContain('Clientes');
    expect(text).toContain('Destinatarios');
    expect(text).toContain('Programada');
    expect(text).toContain('Creada');
    deleteUser(user.id);
  });

  /**
   * it - When campaign listing fails, shows an error alert but keeps the create form.
   */
  it('GET /campaigns con error de listado muestra alerta de error y mantiene el formulario', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    mockMailingApi({
      '/campaign/getAll': () => errJson(405),
      '/listscontacts/getall': listsHandler,
    });

    const res = await app.request('/admin/settings/envialosimple/campaigns', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('No se pudieron cargar las campañas');
    expect(text).toContain('Nueva campaña');
    deleteUser(user.id);
  });

  /**
   * it - Prompts to configure the key when campaigns are accessed without one.
   */
  it('GET /campaigns sin API key pide configurarla', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await app.request('/admin/settings/envialosimple/campaigns', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Configurá tu API key para empezar');
    deleteUser(user.id);
  });

  /**
   * it - Rejects campaign creation without target lists (422 + error render).
   */
  it('POST /campaigns/create sin listas devuelve 422', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    mockMailingApi({
      '/campaign/getAll': () => okJson({ current_page: 1, last_page: 0, data: [] }),
      '/listscontacts/getall': listsHandler,
    });

    const res = await app.request('/admin/settings/envialosimple/campaigns/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({
        name: 'Campaña sin lista',
        subject: 'Asunto',
        fromEmail: 'novedades@comway.com.ar',
        content: '<html><body>Hola</body></html>',
      }),
    });

    expect(res.status).toBe(422);
    const text = await res.text();
    expect(text).toContain('al menos una lista');
    deleteUser(user.id);
  });

  /**
   * it - Creates a campaign and redirects to the campaigns page.
   */
  it('POST /campaigns/create crea la campaña y redirige', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      if (String(url).includes('/campaign/create')) return okJson({ id: 77 });
      return okJson({ current_page: 1, last_page: 0, data: [] });
    };

    const res = await app.request('/admin/settings/envialosimple/campaigns/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: (() => {
        const params = new URLSearchParams({
          name: 'Lanzamiento',
          subject: 'Lanzamos en octubre',
          fromEmail: 'novedades@comway.com.ar',
          content: '<html><body><h1>Hola</h1></body></html>',
          trackLinkClicks: 'on',
        });
        params.append('mailListsIds', '1');
        params.append('mailListsIds', '2');
        return params;
      })(),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/settings/envialosimple/campaigns');
    const createCall = calls.find(c => c.url.includes('/campaign/create'));
    expect(createCall).toBeTruthy();
    expect(createCall!.body.get('subject')).toBe('Lanzamos en octubre');
    expect(createCall!.body.getAll('mailListsIds[]')).toEqual(['1', '2']);
    expect(createCall!.body.get('trackLinkClicks')).toBe('1');
    deleteUser(user.id);
  });

  /**
   * it - Sends a campaign immediately and renders the confirmation.
   */
  it('POST /campaigns/send ahora envía la campaña', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      if (String(url).includes('/campaign/send')) return okJson({ data: true });
      return okJson({ current_page: 1, last_page: 0, data: [] });
    };

    const res = await app.request('/admin/settings/envialosimple/campaigns/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '77', mode: 'now' }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Campaña enviada.');
    const sendCall = calls.find(c => c.url.includes('/campaign/send'));
    expect(sendCall!.body.get('sendNow')).toBe('1');
    deleteUser(user.id);
  });

  /**
   * it - Requires a send date when scheduling a campaign.
   */
  it('POST /campaigns/send programado sin fecha devuelve 422', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    mockMailingApi({
      '/campaign/getAll': () => okJson({ current_page: 1, last_page: 0, data: [] }),
      '/listscontacts/getall': listsHandler,
    });

    const res = await app.request('/admin/settings/envialosimple/campaigns/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '77', mode: 'scheduled' }),
    });

    expect(res.status).toBe(422);
    const text = await res.text();
    expect(text).toContain('fecha y hora de envío');
    deleteUser(user.id);
  });

  /**
   * it - Schedules a campaign with a send date.
   */
  it('POST /campaigns/send programado con fecha agenda el envío', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      if (String(url).includes('/campaign/send')) return okJson({ data: true });
      return okJson({ current_page: 1, last_page: 0, data: [] });
    };

    const res = await app.request('/admin/settings/envialosimple/campaigns/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '77', mode: 'scheduled', sendDate: '2026-10-25T09:00' }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Campaña programada');
    const sendCall = calls.find(c => c.url.includes('/campaign/send'));
    expect(sendCall!.body.get('sendNow')).toBe('0');
    expect(sendCall!.body.get('sendDate')).toBe('2026-10-25 09:00:00');
    deleteUser(user.id);
  });

  /**
   * it - Maps checkstatus errors/warnings (envelope top level) to friendly Spanish hints.
   */
  it('POST /campaigns/status mapea errores y advertencias a hints en español', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    mockMailingApi({
      '/campaign/checkstatus': () => new Response(JSON.stringify({
        status: 'ok',
        code: 200,
        canSend: false,
        errors: ['errorMsg_campaignIntegrityFail-schedule'],
        warnings: ['errorMsg_senderDomainNotAuthenticated'],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
      '/campaign/getAll': () => okJson({ current_page: 1, last_page: 0, data: [] }),
      '/listscontacts/getall': listsHandler,
    });

    const res = await app.request('/admin/settings/envialosimple/campaigns/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '77' }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('No puede enviarse');
    expect(text).toContain('Errores');
    expect(text).toContain('fecha de envío');
    expect(text).toContain('Advertencias');
    expect(text).toContain('SPF/DKIM');
    deleteUser(user.id);
  });

  /**
   * it - Surfaces API errors when checkstatus fails.
   */
  it('POST /campaigns/status con error de API muestra alerta de error', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    mockMailingApi({
      '/campaign/checkstatus': () => errJson(400),
      '/campaign/getAll': () => okJson({ current_page: 1, last_page: 0, data: [] }),
      '/listscontacts/getall': listsHandler,
    });

    const res = await app.request('/admin/settings/envialosimple/campaigns/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '77' }),
    });

    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain('No se pudo consultar el estado');
    deleteUser(user.id);
  });
});

/**
 * Reteia Mailing management (CW-166) - Integration tests for the mailing management
 * actions: list rename/delete, contact edit/delete/unsubscribe, campaign edit/delete
 * and pause/resume/stop, plus the delivery report.
 */
describe('Reteia Mailing management (CW-166)', () => {
  const originalFetch = globalThis.fetch;

  /**
   * beforeEach - Clears EnvialoSimple settings before every test to avoid state leakage.
   */
  beforeEach(() => {
    db.prepare("DELETE FROM app_settings WHERE key LIKE 'envialosimple_%'").run();
    setAppSetting('envialosimple_enabled', 'false');
    setAppSetting('envialosimple_api_key', '');
  });

  /**
   * afterEach - Restores the original fetch.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /**
   * mockMailingApi - Routes mocked fetch responses per endpoint path.
   * @param handlers - Map of path substring to Response factory.
   */
  function mockMailingApi(handlers: Record<string, () => Response>) {
    (globalThis.fetch as any) = async (url: unknown) => {
      const u = String(url);
      for (const [path, factory] of Object.entries(handlers)) {
        if (u.includes(path)) return factory();
      }
      return new Response(JSON.stringify({ status: 'error', code: 404 }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  }

  /**
   * seedKey - Stores an encrypted API key so routes reach the API layer.
   */
  function seedKey() {
    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');
  }

  const okJson = (data: unknown) => new Response(JSON.stringify({ status: 'ok', code: 200, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

  const errJson = (code: number) => new Response(JSON.stringify({ status: 'error', code }), {
    status: code,
    headers: { 'Content-Type': 'application/json' },
  });

  const listsHandler = () => okJson({
    current_page: 1,
    last_page: 1,
    data: [
      { id: 1, name: 'Clientes', count: 120, lastSend: '2026-10-01T10:00:00Z' },
      { id: 2, name: 'Prospectos', count: 45, lastSend: null },
    ],
  });

  /**
   * it - Redirects unauthenticated visitors to the login page on the management POSTs.
   */
  it('POSTs de gestión redirigen a login sin sesión', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    for (const path of [
      '/admin/settings/envialosimple/lists/edit',
      '/admin/settings/envialosimple/lists/delete',
      '/admin/settings/envialosimple/contacts/edit',
      '/admin/settings/envialosimple/contacts/delete',
      '/admin/settings/envialosimple/contacts/unsubscribe',
      '/admin/settings/envialosimple/campaigns/edit',
      '/admin/settings/envialosimple/campaigns/delete',
      '/admin/settings/envialosimple/campaigns/pause',
      '/admin/settings/envialosimple/campaigns/report',
    ]) {
      const res = await app.request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ id: '1', name: 'X' }),
      });
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toContain('/admin/login');
    }
  });

  /**
   * it - Renames a list via the provider and redirects to the lists view.
   */
  it('POST /lists/edit renombra la lista y redirige', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      return okJson({ id: 9 });
    };

    const res = await app.request('/admin/settings/envialosimple/lists/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '9', name: 'Clientes VIP' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/settings/envialosimple/lists');
    expect(res.headers.get('location')).toContain('message=');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toContain('/listscontacts/edit');
    expect(calls[0].body.get('id')).toBe('9');
    expect(calls[0].body.get('name')).toBe('Clientes VIP');
    deleteUser(user.id);
  });

  /**
   * it - Surfaces API errors when renaming fails.
   */
  it('POST /lists/edit con error de API redirige con error=1', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    (globalThis.fetch as any) = async () => errJson(500);

    const res = await app.request('/admin/settings/envialosimple/lists/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '9', name: 'Clientes VIP' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
    deleteUser(user.id);
  });

  /**
   * it - Rejects a list name with forbidden special characters.
   */
  it('POST /lists/edit con nombre inválido redirige con error=1', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();

    const res = await app.request('/admin/settings/envialosimple/lists/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '9', name: 'evil<script>' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
    deleteUser(user.id);
  });

  /**
   * it - Deletes lists posting ids[] to the provider.
   */
  it('POST /lists/delete postea ids[] a /listscontacts/delete', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      return okJson({ mailListsDeleted: 2 });
    };

    const body = new URLSearchParams();
    body.append('ids', '1');
    body.append('ids', '2');
    const res = await app.request('/admin/settings/envialosimple/lists/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body,
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('message=');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toContain('/listscontacts/delete');
    expect(calls[0].body.getAll('ids[]')).toEqual(['1', '2']);
    deleteUser(user.id);
  });

  /**
   * it - Edits a contact posting only the provided fields.
   */
  it('POST /contacts/edit postea id y campos al proveedor', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      return okJson({ id: 1 });
    };

    const res = await app.request('/admin/settings/envialosimple/contacts/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '1', email: 'nuevo@ejemplo.com', name: 'Ana', listId: '9' }),
    });

    expect(res.status).toBe(302);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toContain('/contacts/edit');
    expect(calls[0].body.get('id')).toBe('1');
    expect(calls[0].body.get('email')).toBe('nuevo@ejemplo.com');
    deleteUser(user.id);
  });

  /**
   * it - Unsubscribes contacts from a list and redirects back to that list's contacts.
   */
  it('POST /contacts/unsubscribe postea contactsIds[]+listId y vuelve a la lista', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      return okJson({ data: true });
    };

    const body = new URLSearchParams({ listId: '9' });
    body.append('contactsIds', '1');
    body.append('contactsIds', '2');
    const res = await app.request('/admin/settings/envialosimple/contacts/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body,
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/settings/envialosimple/lists/9/contacts');
    expect(res.headers.get('location')).toContain('message=');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toContain('/contacts/unsuscribe');
    expect(calls[0].body.getAll('contactsIds[]')).toEqual(['1', '2']);
    expect(calls[0].body.get('listId')).toBe('9');
    deleteUser(user.id);
  });

  /**
   * it - Deletes a contact and redirects back to its list's contacts view.
   */
  it('POST /contacts/delete con listId vuelve a la vista de contactos', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      return okJson({ data: true });
    };

    const res = await app.request('/admin/settings/envialosimple/contacts/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ ids: '1', listId: '9' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/settings/envialosimple/lists/9/contacts');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toContain('/contacts/delete');
    expect(calls[0].body.getAll('contactsIds[]')).toEqual(['1']);
    deleteUser(user.id);
  });

  /**
   * it - Pauses a campaign posting id to the provider's pause endpoint.
   */
  it('POST /campaigns/pause postea id a /campaign/pause', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      return okJson({ data: true });
    };

    const res = await app.request('/admin/settings/envialosimple/campaigns/pause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '77' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('message=');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toContain('/campaign/pause');
    expect(calls[0].body.get('id')).toBe('77');
    deleteUser(user.id);
  });

  /**
   * it - Stops a campaign and reports it went back to draft.
   */
  it('POST /campaigns/stop detiene la campaña y avisa que quedó como borrador', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      return okJson({ data: true });
    };

    const res = await app.request('/admin/settings/envialosimple/campaigns/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '77' }),
    });

    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('message=');
    expect(decodeURIComponent(location)).toContain('borrador');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toContain('/campaign/stop');
    deleteUser(user.id);
  });

  /**
   * it - Deletes campaigns posting ids[] to the provider.
   */
  it('POST /campaigns/delete postea ids[] a /campaign/delete', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      return okJson({ data: true });
    };

    const res = await app.request('/admin/settings/envialosimple/campaigns/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ ids: '77' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('message=');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toContain('/campaign/delete');
    expect(calls[0].body.getAll('ids[]')).toEqual(['77']);
    deleteUser(user.id);
  });

  /**
   * it - Renders the delivery + performance report for a campaign.
   */
  it('POST /campaigns/report renderiza entrega y rendimiento', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: string[] = [];
    mockMailingApi({
      '/report/campaign/77': () => okJson({
        campaign: { name: 'Lanzamiento octubre', sendDate: '2026-10-15 10:00:00' },
        delivery: {
          total: 100, totalAudience: 98, repeated: 2,
          bounces: { hard: 1, soft: 1, total: 2 },
          pending: 5, delivered: 93,
        },
        performance: {
          reads: 50, uniqueReads: 45, clicks: 10, uniqueClicks: 9,
          unsubscriptions: { total: 1 }, complaints: 0, shared: 2,
        },
      }),
      '/campaign/getAll': () => okJson({ current_page: 1, last_page: 0, data: [] }),
      '/listscontacts/getall': listsHandler,
    });
    const mockedFetch = globalThis.fetch as any;
    const wrappedFetch = async (url: unknown, init?: RequestInit) => {
      calls.push(String(url));
      return mockedFetch(url, init);
    };
    (globalThis.fetch as any) = wrappedFetch;

    const res = await app.request('/admin/settings/envialosimple/campaigns/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({ id: '77' }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Reporte: Lanzamiento octubre');
    expect(text).toContain('Entregados');
    expect(text).toContain('93');
    expect(text).toContain('Lecturas únicas');
    expect(text).toContain('45');
    expect(text).toContain('Bajas');
    expect(calls.some(u => u.includes('/report/campaign/77'))).toBe(true);
    deleteUser(user.id);
  });

  /**
   * it - Requires at least one target list when editing a campaign.
   */
  it('POST /campaigns/edit sin listas devuelve 422', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    mockMailingApi({
      '/campaign/getAll': () => okJson({ current_page: 1, last_page: 0, data: [] }),
      '/listscontacts/getall': listsHandler,
    });

    const res = await app.request('/admin/settings/envialosimple/campaigns/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body: new URLSearchParams({
        id: '77',
        name: 'Campaña editada',
        subject: 'Asunto nuevo',
        content: '<html><body>Hola</body></html>',
      }),
    });

    expect(res.status).toBe(422);
    const text = await res.text();
    expect(text).toContain('al menos una lista');
    deleteUser(user.id);
  });

  /**
   * it - Edits a campaign posting the flat fields plus id to /campaign/edit.
   */
  it('POST /campaigns/edit guarda los cambios en /campaign/edit', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    seedKey();
    const calls: { url: string; body: URLSearchParams }[] = [];
    (globalThis.fetch as any) = async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as URLSearchParams });
      if (String(url).includes('/campaign/edit')) return okJson({ id: 77 });
      return okJson({ current_page: 1, last_page: 0, data: [] });
    };

    const body = new URLSearchParams({
      id: '77',
      name: 'Campaña editada',
      subject: 'Asunto nuevo',
      content: '<html><body><h1>Hola</h1></body></html>',
      trackLinkClicks: 'on',
    });
    body.append('mailListsIds', '1');
    const res = await app.request('/admin/settings/envialosimple/campaigns/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `session=${session}` },
      body,
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/settings/envialosimple/campaigns');
    const editCall = calls.find(c => c.url.includes('/campaign/edit'));
    expect(editCall).toBeTruthy();
    expect(editCall!.body.get('id')).toBe('77');
    expect(editCall!.body.get('subject')).toBe('Asunto nuevo');
    expect(editCall!.body.getAll('mailListsIds[]')).toEqual(['1']);
    deleteUser(user.id);
  });
});

/**
 * Reteia Mailing webhooks (CW-166) - Integration tests for the inbound webhook
 * receiver: token auth (query or header), zod validation, durable dedupe by
 * event_id and the recent-events viewer on the settings page.
 */
describe('Reteia Mailing webhooks (CW-166)', () => {
  const originalFetch = globalThis.fetch;

  const validEvent = {
    id: 'evt-123',
    type: 'campaign_read',
    email: 'ana@ejemplo.com',
    ts_event: 1760000000,
    campaign_id: 77,
    campaign_name: 'Lanzamiento octubre',
  };

  /**
   * beforeEach - Seeds the webhook secret and clears stored events.
   */
  beforeEach(() => {
    db.prepare("DELETE FROM app_settings WHERE key LIKE 'envialosimple_%'").run();
    setAppSetting('envialosimple_enabled', 'false');
    setAppSetting('envialosimple_api_key', '');
    db.prepare('DELETE FROM mailing_webhook_events').run();
    db.prepare("DELETE FROM audit_logs WHERE resource = 'mailing_webhook'").run();
    setAppSetting('mailing_webhook_secret', encryptSecret('hook-secret') ?? '');
  });

  /**
   * afterEach - Restores the original fetch and neutralizes the webhook secret.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
    db.prepare("DELETE FROM app_settings WHERE key = 'mailing_webhook_secret'").run();
    db.prepare('DELETE FROM mailing_webhook_events').run();
  });

  /**
   * postWebhook - Small helper to POST a JSON payload to the webhook endpoint.
   * @param app - Hono application with the routes registered.
   * @param payload - Body object to send as JSON, or a raw string for malformed bodies.
   * @param token - Optional token (sent as query string when provided).
   * @param headerToken - Optional token sent via the X-Mailing-Token header.
   */
  async function postWebhook(app: Hono, payload: unknown, token?: string, headerToken?: string) {
    const query = token != null ? `?token=${encodeURIComponent(token)}` : '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (headerToken != null) headers['X-Mailing-Token'] = headerToken;
    return app.request(`/webhooks/mailing${query}`, {
      method: 'POST',
      headers,
      body: typeof payload === 'string' ? payload : JSON.stringify(payload),
    });
  }

  /**
   * it - Answers 501 when no webhook secret is configured.
   */
  it('POST /webhooks/mailing sin secret configurado devuelve 501', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
    db.prepare("DELETE FROM app_settings WHERE key = 'mailing_webhook_secret'").run();

    const res = await postWebhook(app, validEvent, 'hook-secret');
    expect(res.status).toBe(501);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.error).toBe('Webhook not configured');
  });

  /**
   * it - Rejects requests without a token.
   */
  it('POST /webhooks/mailing sin token devuelve 401', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await postWebhook(app, validEvent);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.ok).toBe(false);
  });

  /**
   * it - Rejects requests with a wrong token, both via query and header.
   */
  it('POST /webhooks/mailing con token inválido devuelve 401', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const viaQuery = await postWebhook(app, validEvent, 'wrong-token');
    expect(viaQuery.status).toBe(401);

    const viaHeader = await postWebhook(app, validEvent, undefined, 'wrong-token');
    expect(viaHeader.status).toBe(401);
  });

  /**
   * it - Accepts the token via the X-Mailing-Token header.
   */
  it('POST /webhooks/mailing acepta el token por header', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await postWebhook(app, validEvent, undefined, 'hook-secret');
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
  });

  /**
   * it - Rejects malformed JSON with 400.
   */
  it('POST /webhooks/mailing con JSON inválido devuelve 400', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await postWebhook(app, '{not-json', 'hook-secret');
    expect(res.status).toBe(400);
  });

  /**
   * it - Rejects payloads that fail zod validation with 422.
   */
  it('POST /webhooks/mailing con payload inválido devuelve 422', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await postWebhook(app, { id: 'evt-x', type: 'tipo_inventado', ts_event: 1760000000 }, 'hook-secret');
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.error).toBe('Payload inválido');
  });

  /**
   * it - Stores a valid event, audits it, and dedupes re-deliveries by event_id.
   */
  it('POST /webhooks/mailing guarda el evento, audita y deduplica por event_id', async () => {
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const first = await postWebhook(app, validEvent, 'hook-secret');
    expect(first.status).toBe(200);
    const firstJson = await first.json();
    expect(firstJson.ok).toBe(true);
    expect(firstJson.duplicated).toBeUndefined();

    const rows = db.prepare('SELECT * FROM mailing_webhook_events WHERE event_id = ?').all('evt-123') as any[];
    expect(rows.length).toBe(1);
    expect(rows[0].type).toBe('campaign_read');
    expect(rows[0].email).toBe('ana@ejemplo.com');
    expect(rows[0].campaign_name).toBe('Lanzamiento octubre');

    const audits = db.prepare("SELECT * FROM audit_logs WHERE resource = 'mailing_webhook' AND resource_id = ?").all('evt-123') as any[];
    expect(audits.length).toBe(1);
    expect(audits[0].action).toBe('receive');

    // Provider re-delivery: 200 but no duplicate row nor duplicate audit.
    const second = await postWebhook(app, validEvent, 'hook-secret');
    expect(second.status).toBe(200);
    const secondJson = await second.json();
    expect(secondJson.ok).toBe(true);
    expect(secondJson.duplicated).toBe(true);

    const rowsAfter = db.prepare('SELECT * FROM mailing_webhook_events WHERE event_id = ?').all('evt-123') as any[];
    expect(rowsAfter.length).toBe(1);
    const auditsAfter = db.prepare("SELECT * FROM audit_logs WHERE resource = 'mailing_webhook' AND resource_id = ?").all('evt-123') as any[];
    expect(auditsAfter.length).toBe(1);
  });

  /**
   * it - Renders received webhook events on the settings page.
   */
  it('GET settings autenticado muestra el evento recibido', async () => {
    const { user, session } = await buildAdminSession();
    const app = new Hono();
    registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);

    const res = await postWebhook(app, validEvent, 'hook-secret');
    expect(res.status).toBe(200);

    const page = await app.request('/admin/settings/envialosimple', {
      method: 'GET',
      headers: { Cookie: `session=${session}` },
    });
    expect(page.status).toBe(200);
    const text = await page.text();
    expect(text).toContain('Webhooks entrantes');
    expect(text).toContain('Configurado');
    expect(text).toContain('campaign_read');
    expect(text).toContain('ana@ejemplo.com');
    expect(text).toContain('Lanzamiento octubre');
    expect(text).not.toContain('hook-secret');
    deleteUser(user.id);
  });
});
