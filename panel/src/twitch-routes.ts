/**
 * twitch-routes.ts - Twitch connector HTTP routes
 *
 * Wires the Twitch OAuth flow, account management UI, stream status page and
 * JSON API into the Hono app. The module delegates Twitch API calls to
 * twitch.ts and persists accounts through the db helpers.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { randomUUID } from 'crypto';
import {
  getAllTwitchAccounts,
  getTwitchAccountById,
  createTwitchAccount,
  updateTwitchAccount,
  deleteTwitchAccount,
} from './db';
import {
  getTwitchAuthUrl,
  exchangeTwitchCode,
  getTwitchUser,
  getTwitchChannelInfo,
  fetchTwitchStreamStatus,
  testTwitchConnection,
  publishToTwitch,
  isTwitchClipFactoryEnabled,
  listTwitchVods,
  proposeTwitchVodClips,
  requestTwitchClipApproval,
  approveTwitchClip,
} from './twitch';
import { audit } from './rbac';
import {
  getSocialInboxItems,
} from './db';
import {
  twitchAccountsPage,
  twitchAuthPage,
  twitchAccountDetailPage,
  twitchStreamStatusPage,
  twitchVodsPage,
} from './twitch-views';

/**
 * formatTestResult - Build a compact flash message for connection tests.
 */
function formatTestResult(success: boolean, message: string, error?: string): string {
  return success ? message : `${message}${error ? `: ${error}` : ''}`;
}

/**
 * redirectWithMessage - Redirect to an admin path with a flash message.
 */
function redirectWithMessage(c: any, path: string, message: string, isError = false) {
  return c.redirect(`${path}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * registerTwitchRoutes - Wire Twitch routes into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 */
export function registerTwitchRoutes(
  app: Hono,
  requireAuth: any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  // === UI routes ===

  app.get('/admin/twitch', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, twitchAccountsPage(user, getAllTwitchAccounts(), message, isError));
  }, 'accounts.view'));

  app.get('/admin/twitch/auth-url', requireAuth(async (c: any, user: any) => {
    const name = String(c.req.query('name') || '').trim();
    if (!name) {
      return redirectWithMessage(c, '/admin/twitch', 'El nombre descriptivo es obligatorio.', true);
    }
    const state = randomUUID();
    setCookie(c, 'twitch_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
    setCookie(c, 'twitch_name', name, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
    const authUrl = getTwitchAuthUrl(state);
    return renderHtml(c, twitchAuthPage(user, authUrl, name));
  }, 'accounts.manage'));

  app.get('/admin/twitch/callback', requireAuth(async (c: any, user: any) => {
    const code = c.req.query('code');
    const state = c.req.query('state');
    const savedState = getCookie(c, 'twitch_state');
    const name = getCookie(c, 'twitch_name');

    if (!code || state !== savedState) {
      return renderHtml(c, twitchAccountsPage(user, getAllTwitchAccounts(), 'Error de autenticación con Twitch', true));
    }

    const exchange = await exchangeTwitchCode(code);
    if (!exchange.success) {
      return renderHtml(c, twitchAccountsPage(user, getAllTwitchAccounts(), exchange.error || 'Error al intercambiar el código de Twitch', true));
    }

    const accessToken = exchange.data!.access_token;
    const refreshToken = exchange.data!.refresh_token;
    const scopes = exchange.data!.scope?.join(' ') || '';

    const userResult = await getTwitchUser(accessToken);
    if (!userResult.success) {
      return renderHtml(c, twitchAccountsPage(user, getAllTwitchAccounts(), userResult.error || 'No se pudo leer el usuario de Twitch', true));
    }

    const twitchUser = userResult.data!;
    const account = createTwitchAccount({
      name: name || twitchUser.display_name || twitchUser.login,
      clientId: undefined,
      clientSecret: undefined,
      accessToken,
      refreshToken,
      broadcasterId: twitchUser.id,
      login: twitchUser.login,
      scopes,
      status: 'active',
    });

    deleteCookie(c, 'twitch_state', { path: '/' });
    deleteCookie(c, 'twitch_name', { path: '/' });

    audit(c, 'create', 'twitch_account', account.id, `Cuenta Twitch ${account.name} conectada`);
    return redirectWithMessage(c, '/admin/twitch', `Cuenta "${account.name}" conectada.`);
  }, 'accounts.manage'));

  app.get('/admin/twitch/:id', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTwitchAccountById(id);
    if (!account) return c.notFound();
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, twitchAccountDetailPage(user, account, message, isError));
  }, 'accounts.view'));

  app.get('/admin/twitch/:id/stream', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTwitchAccountById(id);
    if (!account) return c.notFound();

    const accessToken = account.access_token;
    if (!accessToken) {
      return renderHtml(c, twitchStreamStatusPage(user, account, { success: false, error: 'Cuenta sin token de acceso' }, { success: false, error: 'Cuenta sin token de acceso' }));
    }

    const clientId = account.client_id;
    const broadcasterId = account.broadcaster_id;
    const [stream, channel] = await Promise.all([
      fetchTwitchStreamStatus(accessToken, clientId ?? undefined, broadcasterId ?? undefined),
      getTwitchChannelInfo(accessToken, clientId ?? undefined, broadcasterId ?? undefined),
    ]);

    return renderHtml(c, twitchStreamStatusPage(user, account, stream, channel));
  }, 'accounts.view'));

  app.post('/admin/twitch/:id/test', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTwitchAccountById(id);
    if (!account) return c.notFound();

    const result = await testTwitchConnection(account);
    updateTwitchAccount(id, { status: result.success ? 'active' : 'expired' });

    audit(c, 'test', 'twitch_account', id, result.success ? 'Test OK' : `Error: ${result.error}`);

    const message = formatTestResult(
      result.success,
      result.success ? 'Cuenta activa: ' + (account.login ? `@${account.login}` : account.name) : 'Error al validar la cuenta',
      result.error
    );
    return redirectWithMessage(c, `/admin/twitch/${id}`, message, !result.success);
  }, 'accounts.manage'));

  // CW-116: Clip factory desde VOD con aprobación humana (HITL).

  app.get('/admin/twitch/:id/vods', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTwitchAccountById(id);
    if (!account) return c.notFound();
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';

    if (!isTwitchClipFactoryEnabled()) {
      return renderHtml(c, twitchVodsPage(user, account, [], [], 'Activalo desde Módulos → Redes: "Clip factory desde VOD con aprobación (HITL)".', true));
    }
    if (!account.access_token) {
      return renderHtml(c, twitchVodsPage(user, account, [], [], 'Cuenta sin token de acceso.', true));
    }

    const vods = await listTwitchVods(account.access_token, {
      clientId: account.client_id ?? undefined,
      userId: account.broadcaster_id ?? undefined,
      limit: 10,
    });
    if (!vods.success) {
      return renderHtml(c, twitchVodsPage(user, account, [], [], vods.error || 'No se pudieron listar los VODs de Twitch.', true));
    }
    const pending = getSocialInboxItems({ channel: 'twitch', itemType: 'review', accountId: id })
      .filter((item: any) => String(item.external_item_id || '').startsWith('clip:'));
    return renderHtml(c, twitchVodsPage(user, account, vods.data!.map(vod => ({ vod, proposals: proposeTwitchVodClips(vod) })), pending, message, isError));
  }, 'accounts.view'));

  app.post('/admin/api/twitch/:id/clips/request', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTwitchAccountById(id);
    if (!account) return c.notFound();

    const body = await c.req.parseBody();
    const vod = {
      id: String(body.vod_id || ''),
      title: String(body.vod_title || ''),
      url: String(body.vod_url || ''),
      durationSec: Number(body.vod_duration) || 0,
    };
    const index = Number(body.index) || 0;
    const proposals = proposeTwitchVodClips(vod);
    const proposal = proposals[index];
    if (!vod.id || !proposal) {
      return redirectWithMessage(c, `/admin/twitch/${id}/vods`, 'Propuesta de clip inválida.', true);
    }

    const result = await requestTwitchClipApproval(account, vod, proposal);
    audit(
      c,
      result.success ? 'create' : 'publish_error',
      'twitch_clip_request',
      id,
      result.success ? `Propuesta de clip encolada para aprobación (item #${result.data!.reviewItemId})` : `Error: ${result.error}`
    );
    return redirectWithMessage(
      c,
      `/admin/twitch/${id}/vods`,
      result.success ? 'Propuesta enviada a la bandeja de aprobación. El clip se crea cuando una persona la aprueba.' : (result.error || 'No se pudo encolar la propuesta.'),
      !result.success
    );
  }, 'accounts.manage'));

  app.post('/admin/api/twitch/:id/clips/approve', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTwitchAccountById(id);
    if (!account) return c.notFound();

    const body = await c.req.parseBody();
    const reviewItemId = Number(body.review_item_id) || 0;
    const result = await approveTwitchClip(account, reviewItemId);
    audit(
      c,
      result.success ? 'publish' : 'publish_error',
      'twitch_clip',
      id,
      result.success ? `Clip aprobado y creado: ${result.data!.url}` : `Error: ${result.error}`
    );
    return redirectWithMessage(
      c,
      `/admin/twitch/${id}/vods`,
      result.success ? `Clip creado: ${result.data!.url}` : (result.error || 'No se pudo crear el clip.'),
      !result.success
    );
  }, 'accounts.manage'));

  app.post('/admin/twitch/:id/delete', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    deleteTwitchAccount(id);
    audit(c, 'delete', 'twitch_account', id, 'Cuenta Twitch eliminada');
    return redirectWithMessage(c, '/admin/twitch', 'Cuenta eliminada.');
  }, 'accounts.manage'));

  // === API routes ===

  app.get('/admin/api/twitch/accounts', requireAuth(async (c: any, _user: any) => {
    const accounts = getAllTwitchAccounts().map(a => ({
      id: a.id,
      name: a.name,
      login: a.login,
      broadcaster_id: a.broadcaster_id,
      scopes: a.scopes,
      status: a.status,
      created_at: a.created_at,
      updated_at: a.updated_at,
    }));
    return c.json({ success: true, accounts });
  }, 'accounts.view'));

  app.delete('/admin/api/twitch/accounts/:id', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    deleteTwitchAccount(id);
    audit(c, 'delete', 'twitch_account', id, 'Cuenta Twitch eliminada vía API');
    return c.json({ success: true });
  }, 'accounts.manage'));

  app.post('/admin/api/twitch/:id/test', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTwitchAccountById(id);
    if (!account) return c.json({ success: false, error: 'Cuenta no encontrada' }, 404);

    const result = await testTwitchConnection(account);
    updateTwitchAccount(id, { status: result.success ? 'active' : 'expired' });

    audit(c, 'test', 'twitch_account', id, result.success ? 'Test OK' : `Error: ${result.error}`);
    return c.json({ success: result.success, message: result.message, error: result.error });
  }, 'accounts.manage'));

  app.post('/admin/api/twitch/:id/publish', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTwitchAccountById(id);
    if (!account) return c.json({ success: false, error: 'Cuenta no encontrada' }, 404);

    const body = await c.req.parseBody();
    const message = String(body.message || '').trim();
    if (!message) return c.json({ success: false, error: 'El mensaje es obligatorio' }, 400);

    const result = await publishToTwitch(account, message);

    audit(
      c,
      result.success ? 'publish' : 'publish_error',
      'twitch_chat',
      id,
      result.success ? `Mensaje enviado a Twitch: ${account.name}` : `Error: ${result.error}`
    );

    return c.json({
      success: result.success,
      sent: result.data?.sent,
      clipUrl: result.data?.clipUrl,
      error: result.error,
    });
  }, 'accounts.manage'));

  app.get('/admin/api/twitch/:id/stream', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    const account = getTwitchAccountById(id);
    if (!account) return c.json({ success: false, error: 'Cuenta no encontrada' }, 404);

    const accessToken = account.access_token;
    if (!accessToken) {
      return c.json({ success: false, error: 'Cuenta sin token de acceso' }, 400);
    }

    const clientId = account.client_id;
    const broadcasterId = account.broadcaster_id;
    const [stream, channel] = await Promise.all([
      fetchTwitchStreamStatus(accessToken, clientId ?? undefined, broadcasterId ?? undefined),
      getTwitchChannelInfo(accessToken, clientId ?? undefined, broadcasterId ?? undefined),
    ]);

    return c.json({
      success: stream.success && channel.success,
      stream: stream.data,
      channel: channel.data,
      streamError: stream.error,
      channelError: channel.error,
    });
  }, 'accounts.view'));
}
