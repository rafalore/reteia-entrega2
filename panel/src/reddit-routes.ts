/**
 * reddit-routes.ts - Admin UI and JSON API routes for Reddit accounts.
 *
 * Registers list, connect, OAuth callback, detail, test and delete routes under
 * /admin/reddit plus JSON endpoints under /admin/api/reddit. The module is
 * designed to be mounted via registerRedditRoutes() without touching the main
 * application entry point.
 *
 * Related files:
 *   - panel/src/reddit.ts        OAuth / publishing connector functions.
 *   - panel/src/reddit-views.ts  Spanish server-rendered pages.
 *   - panel/src/db.ts            RedditAccount persistence helpers.
 */

import type { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { config } from './config';
import { audit } from './rbac';
import {
  getAllRedditAccounts,
  getRedditAccountById,
  createRedditAccount,
  updateRedditAccount,
  deleteRedditAccount,
} from './db';
import {
  getRedditAuthUrl,
  exchangeRedditCode,
  getRedditIdentity,
  testRedditConnection,
} from './reddit';
import {
  renderRedditAccountsPage,
  renderRedditConnectPage,
  renderRedditAccountDetailPage,
  renderRedditTestPage,
} from './reddit-views';

const STATE_COOKIE = 'reddit_state';

/**
 * Register Reddit admin routes on the provided Hono app.
 *
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory from the main app.
 * @param renderHtml - HTML rendering helper from the main app.
 */
export function registerRedditRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  // List UI
  app.get('/admin/reddit', requireAuth(async (c: any, user: any) => {
    const accounts = getAllRedditAccounts();
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, renderRedditAccountsPage(user, { accounts, message, isError }));
  }, 'accounts.view'));

  // Connect/start OAuth UI
  app.get('/admin/reddit/connect', requireAuth(async (c: any, user: any) => {
    return renderHtml(c, renderRedditConnectPage(user));
  }, 'accounts.view'));

  // Start OAuth: generate state and redirect to Reddit.
  app.post('/admin/reddit/auth-url', requireAuth(async (c: any, _user: any) => {
    if (!config.reddit.clientId) {
      return c.redirect(`/admin/reddit/connect?message=${encodeURIComponent('Falta configurar REDDIT_CLIENT_ID')}&error=1`);
    }
    const state = crypto.randomUUID();
    setCookie(c, STATE_COOKIE, state, {
      path: '/',
      maxAge: 600,
      httpOnly: true,
      sameSite: 'Lax',
    });
    return c.redirect(getRedditAuthUrl(state));
  }, 'accounts.manage'));

  // OAuth callback: exchange code and persist the account.
  app.get('/admin/reddit/callback', requireAuth(async (c: any, user: any) => {
    const code = c.req.query('code');
    const state = c.req.query('state');
    const savedState = getCookie(c, STATE_COOKIE);

    if (!code || !state || state !== savedState) {
      return renderHtml(c, renderRedditAccountsPage(user, {
        accounts: getAllRedditAccounts(),
        message: 'Error de autenticación con Reddit: state no coincide',
        isError: true,
      }));
    }

    const exchange = await exchangeRedditCode(code);
    if (!exchange.success) {
      return renderHtml(c, renderRedditAccountsPage(user, {
        accounts: getAllRedditAccounts(),
        message: exchange.error || 'No se pudo conectar con Reddit',
        isError: true,
      }));
    }

    const identity = await getRedditIdentity(exchange.accessToken!);
    const accountName = identity.success
      ? `/u/${identity.user!.username}`
      : 'Cuenta Reddit';

    const account = createRedditAccount({
      name: accountName,
      username: identity.success ? identity.user!.username : undefined,
      clientId: config.reddit.clientId,
      accessToken: exchange.accessToken,
      refreshToken: exchange.refreshToken,
      expiresAt: exchange.expiresAt,
      scopes: exchange.scopes,
      profileUrl: identity.success && identity.user!.url ? identity.user!.url : undefined,
      metadata: identity.success ? { icon_img: identity.user!.icon_img } : {},
    });

    // Validate the saved tokens immediately and reflect the real status.
    const test = await testRedditConnection({ access_token: account.access_token || '' });
    updateRedditAccount(account.id, { status: test.success ? 'active' : 'expired' });

    deleteCookie(c, STATE_COOKIE, { path: '/' });
    audit(c, 'connect', 'reddit', String(account.id), `Cuenta de Reddit conectada: ${accountName}`);
    return c.redirect('/admin/reddit');
  }, 'accounts.manage'));

  // Detail UI
  app.get('/admin/reddit/:id', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    const account = getRedditAccountById(id);
    if (!account) return c.notFound();
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, renderRedditAccountDetailPage(user, { account, message, isError }));
  }, 'accounts.view'));

  // Test connection UI
  app.post('/admin/reddit/:id/test', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    const account = getRedditAccountById(id);
    if (!account) return c.notFound();
    if (!account.access_token) {
      updateRedditAccount(id, { status: 'expired' });
      return c.redirect(`/admin/reddit/${id}?message=${encodeURIComponent('Cuenta sin token de acceso')}&error=1`);
    }
    const result = await testRedditConnection({ access_token: account.access_token });
    updateRedditAccount(id, { status: result.success ? 'active' : 'expired' });
    audit(c, 'test', 'reddit', String(id), `Test Reddit: ${result.success ? 'ok' : 'error'}`);
    return renderHtml(c, renderRedditTestPage(user, { account, result }));
  }, 'accounts.manage'));

  // Delete account
  app.post('/admin/reddit/:id/delete', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    const account = getRedditAccountById(id);
    if (!account) return c.notFound();
    deleteRedditAccount(id);
    audit(c, 'delete', 'reddit', String(id), `Cuenta de Reddit eliminada: ${account.name}`);
    return c.redirect(`/admin/reddit?message=${encodeURIComponent('Cuenta eliminada.')}`);
  }, 'accounts.manage'));

  // JSON API: list accounts
  app.get('/admin/api/reddit/accounts', requireAuth(async (_c: any, _user: any) => {
    const accounts = getAllRedditAccounts().map((a) => ({
      id: a.id,
      name: a.name,
      username: a.username,
      status: a.status,
      scopes: a.scopes,
      profile_url: a.profile_url,
      created_at: a.created_at,
    }));
    return Response.json({ success: true, accounts });
  }, 'accounts.view'));

  // JSON API: single account
  app.get('/admin/api/reddit/accounts/:id', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    const account = getRedditAccountById(id);
    if (!account) return c.notFound();
    return Response.json({
      success: true,
      account: {
        id: account.id,
        name: account.name,
        username: account.username,
        status: account.status,
        scopes: account.scopes,
        profile_url: account.profile_url,
        created_at: account.created_at,
      },
    });
  }, 'accounts.view'));

  // JSON API: test account
  app.post('/admin/api/reddit/accounts/:id/test', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    const account = getRedditAccountById(id);
    if (!account) return c.notFound();
    const result = await testRedditConnection({ access_token: account.access_token || '' });
    updateRedditAccount(id, { status: result.success ? 'active' : 'expired' });
    return Response.json({ success: result.success, message: result.message, error: result.error });
  }, 'accounts.manage'));

  // JSON API: delete account
  app.delete('/admin/api/reddit/accounts/:id', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    const account = getRedditAccountById(id);
    if (!account) return c.notFound();
    deleteRedditAccount(id);
    return Response.json({ success: true });
  }, 'accounts.manage'));
}
