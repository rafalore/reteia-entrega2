/**
 * looker-studio-routes.ts - Admin routes for Looker Studio integration
 *
 * Registers the /admin/integrations/looker-studio UI and the OAuth/API routes.
 * Connects with Google Looker Studio (Data Studio) using OAuth 2.0, persists
 * encrypted tokens and updates connection status after exchange and test.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { config } from './config';
import { db } from './db';
import { encryptSecret } from './crypto';
import { audit } from './rbac';
import { getTenantContext, tenantIdForInsert, belongsToOtherTenant } from './tenant';
import {
  listLookerStudioConnections,
  getLookerStudioConnectionById,
  createLookerStudioConnection,
  updateLookerStudioConnection,
  deleteLookerStudioConnection,
  setLookerStudioConnectionStatus,
  validateLookerStudioForm,
  testLookerStudioConnection,
  getLookerStudioAuthUrl,
  exchangeLookerStudioCode,
  extractReportIdFromUrl,
  type LookerStudioFormData,
} from './looker-studio';
import {
  renderLookerStudioListPage,
  renderLookerStudioFormPage,
  renderLookerStudioTestPage,
} from './looker-studio-views';

/**
 * State cookie name used to protect the OAuth callback against CSRF.
 */
const STATE_COOKIE = 'looker_studio_state';

/**
 * Prefix used to encode the connection id inside the OAuth state parameter.
 * Format: conn:<id>:<random-uuid>
 */
const STATE_PREFIX = 'conn:';

/**
 * Default authorized redirect URI shown to the user and used when creating a
 * connection that does not provide an explicit value.
 */
function defaultRedirectUri(): string {
  return `${config.panelUrl}/admin/integrations/looker-studio/callback`;
}

/**
 * lsTenantScope - Tenant filter for queries; undefined for the owner.
 * @param c - Hono request context (must carry the tenant context from requireAuth).
 * @returns Tenant id or undefined when the owner sees everything.
 */
function lsTenantScope(c: any): string | undefined {
  const ctx = getTenantContext(c);
  return ctx.isOwner ? undefined : (ctx.tenantId ?? undefined);
}

/**
 * lsForbidden - Whether a connection belongs to another tenant (403).
 * @param c - Hono request context.
 * @param id - Connection id.
 * @returns True when the current tenant may not touch the connection.
 */
function lsForbidden(c: any, id: number): boolean {
  return belongsToOtherTenant(db, getTenantContext(c), 'looker_studio_connections', id);
}

/**
 * registerLookerStudioRoutes - Wire Looker Studio admin routes into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and permissions.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 */
export function registerLookerStudioRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  // List
  app.get('/admin/integrations/looker-studio', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const connections = listLookerStudioConnections(lsTenantScope(c));
    return renderHtml(c, renderLookerStudioListPage(user, { connections, message, isError }));
  }, 'analytics.view'));

  // New form
  app.get('/admin/integrations/looker-studio/new', requireAuth(async (c: any, user: any) => {
    return renderHtml(c, renderLookerStudioFormPage(user, { connections: [] }));
  }, 'analytics.view'));

  // Create
  app.post('/admin/integrations/looker-studio/new', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const formData = parseForm(body);
    const errors = validateLookerStudioForm(formData);
    if (errors.length > 0) {
      return renderHtml(c, renderLookerStudioFormPage(user, {
        connections: [],
        formData: formData as any,
        errors,
      }), 400);
    }

    const connection = createLookerStudioConnection({
      tenant_id: tenantIdForInsert(getTenantContext(c)),
      name: formData.name!,
      project_id: formData.project_id!,
      report_id: normalizeReportId(formData.report_id) || null,
      data_source_id: formData.data_source_id || null,
      embed_url: formData.embed_url || null,
      client_id_encrypted: formData.client_id ? (encryptSecret(formData.client_id) ?? null) : null,
      client_secret_encrypted: formData.client_secret ? (encryptSecret(formData.client_secret) ?? null) : null,
      redirect_uri: formData.redirect_uri || defaultRedirectUri(),
      scopes: formData.scopes || 'https://www.googleapis.com/auth/datastudio',
      enabled: formData.enabled !== false,
    });

    audit(c, 'create', 'looker_studio_connections', String(connection.id), `Conexión Looker Studio creada: ${connection.name}`);
    return c.redirect(`/admin/integrations/looker-studio?message=${encodeURIComponent('Conexión creada.')}`);
  }, 'analytics.view'));

  // Edit form
  app.get('/admin/integrations/looker-studio/:id/edit', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    if (lsForbidden(c, id)) return c.text('Prohibido', 403);
    const connection = getLookerStudioConnectionById(id, lsTenantScope(c));
    if (!connection) return c.notFound();
    return renderHtml(c, renderLookerStudioFormPage(user, { connections: [], connection }));
  }, 'analytics.view'));

  // Update
  app.post('/admin/integrations/looker-studio/:id/edit', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    if (lsForbidden(c, id)) return c.text('Prohibido', 403);
    const connection = getLookerStudioConnectionById(id, lsTenantScope(c));
    if (!connection) return c.notFound();

    const body = await c.req.parseBody();
    const formData = parseForm(body);
    const errors = validateLookerStudioForm(formData);
    if (errors.length > 0) {
      return renderHtml(c, renderLookerStudioFormPage(user, {
        connections: [],
        connection,
        formData: { ...connection, ...formData } as any,
        errors,
      }), 400);
    }

    const update: Partial<LookerStudioFormData> = {
      name: formData.name,
      project_id: formData.project_id,
      report_id: normalizeReportId(formData.report_id) ?? null,
      data_source_id: formData.data_source_id || null,
      embed_url: formData.embed_url || null,
      redirect_uri: formData.redirect_uri || connection.redirect_uri,
      scopes: formData.scopes,
      enabled: formData.enabled,
    };
    if (formData.client_id) update.client_id = formData.client_id;
    if (formData.client_secret) update.client_secret = formData.client_secret;

    updateLookerStudioConnection(id, {
      name: update.name,
      project_id: update.project_id,
      report_id: update.report_id,
      data_source_id: update.data_source_id,
      embed_url: update.embed_url,
      redirect_uri: update.redirect_uri,
      scopes: update.scopes,
      enabled: update.enabled,
      client_id_encrypted: update.client_id ? (encryptSecret(update.client_id) ?? undefined) : undefined,
      client_secret_encrypted: update.client_secret ? (encryptSecret(update.client_secret) ?? undefined) : undefined,
    });

    audit(c, 'update', 'looker_studio_connections', String(id), `Conexión Looker Studio actualizada: ${connection.name}`);
    return c.redirect(`/admin/integrations/looker-studio?message=${encodeURIComponent('Conexión actualizada.')}`);
  }, 'analytics.view'));

  // OAuth connect: starts the Google OAuth flow for a given connection.
  app.get('/admin/integrations/looker-studio/:id/connect', requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    if (lsForbidden(c, id)) return c.text('Prohibido', 403);
    const connection = getLookerStudioConnectionById(id, lsTenantScope(c));
    if (!connection) return c.notFound();
    if (!connection.client_id_encrypted) {
      return c.redirect(`/admin/integrations/looker-studio?message=${encodeURIComponent('Falta configurar el OAuth Client ID antes de conectar.')}&error=1`);
    }

    const state = `${STATE_PREFIX}${id}:${crypto.randomUUID()}`;
    setCookie(c, STATE_COOKIE, state, {
      path: '/',
      maxAge: 600,
      httpOnly: true,
      sameSite: 'Lax',
    });

    return c.redirect(getLookerStudioAuthUrl(connection, state));
  }, 'analytics.view'));

  // OAuth callback: exchanges the authorization code and persists tokens.
  app.get('/admin/integrations/looker-studio/callback', requireAuth(async (c: any, _user: any) => {
    const code = c.req.query('code');
    const state = c.req.query('state');
    const savedState = getCookie(c, STATE_COOKIE);

    if (!code || !state || state !== savedState) {
      return c.redirect(`/admin/integrations/looker-studio?message=${encodeURIComponent('Error de autenticación: el state no coincide.')}&error=1`);
    }

    const match = state.match(/^conn:(\d+):/);
    if (!match) {
      return c.redirect(`/admin/integrations/looker-studio?message=${encodeURIComponent('Error de autenticación: state inválido.')}&error=1`);
    }

    const id = parseInt(match[1], 10);
    // Scoped lookup: a connection owned by another tenant is treated as missing.
    const connection = getLookerStudioConnectionById(id, lsTenantScope(c));
    if (!connection) {
      return c.redirect(`/admin/integrations/looker-studio?message=${encodeURIComponent('No se encontró la conexión asociada al flujo OAuth.')}&error=1`);
    }

    const exchange = await exchangeLookerStudioCode(connection, code);
    if (!exchange.success) {
      setLookerStudioConnectionStatus(id, 'error', exchange.error || 'Error al intercambiar el código OAuth');
      return c.redirect(`/admin/integrations/looker-studio?message=${encodeURIComponent('No se pudo conectar con Google: ' + (exchange.error || 'Error desconocido'))}&error=1`);
    }

    updateLookerStudioConnection(id, {
      access_token_encrypted: exchange.accessToken ? (encryptSecret(exchange.accessToken) ?? undefined) : undefined,
      refresh_token_encrypted: exchange.refreshToken ? (encryptSecret(exchange.refreshToken) ?? undefined) : undefined,
      token_expires_at: exchange.expiresIn ? new Date(Date.now() + exchange.expiresIn * 1000).toISOString() : undefined,
      scopes: exchange.scopes,
    });

    // Re-fetch the connection so the test uses the freshly persisted tokens.
    const refreshed = getLookerStudioConnectionById(id);
    const test = refreshed ? await testLookerStudioConnection(refreshed) : { ok: false, message: 'No se pudo recargar la conexión' };
    setLookerStudioConnectionStatus(id, test.ok ? 'connected' : 'error', test.error || null);
    deleteCookie(c, STATE_COOKIE, { path: '/' });

    const message = test.ok
      ? 'Conexión con Looker Studio exitosa.'
      : `Conexión guardada pero el test falló: ${test.error || test.message}`;
    return c.redirect(`/admin/integrations/looker-studio?message=${encodeURIComponent(message)}&error=${test.ok ? '0' : '1'}`);
  }, 'analytics.view'));

  // Test
  app.post('/admin/integrations/looker-studio/:id/test', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    if (lsForbidden(c, id)) return c.text('Prohibido', 403);
    const connection = getLookerStudioConnectionById(id, lsTenantScope(c));
    if (!connection) return c.notFound();

    // testLookerStudioConnection refreshes and persists tokens internally when
    // a refresh token is available.
    const result = await testLookerStudioConnection(connection);
    setLookerStudioConnectionStatus(id, result.ok ? 'connected' : 'error', result.error || null);
    audit(c, 'test', 'looker_studio_connections', String(id), `Test Looker Studio: ${result.ok ? 'ok' : 'error'}`);
    return renderHtml(c, renderLookerStudioTestPage(user, { connection, result }));
  }, 'analytics.view'));

  // Delete
  app.post('/admin/integrations/looker-studio/:id/delete', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'), 10);
    if (lsForbidden(c, id)) return c.text('Prohibido', 403);
    const connection = getLookerStudioConnectionById(id, lsTenantScope(c));
    if (!connection) return c.notFound();
    deleteLookerStudioConnection(id);
    audit(c, 'delete', 'looker_studio_connections', String(id), `Conexión Looker Studio eliminada: ${connection.name}`);
    return c.redirect(`/admin/integrations/looker-studio?message=${encodeURIComponent('Conexión eliminada.')}`);
  }, 'analytics.view'));
}

function parseForm(body: Record<string, any>): LookerStudioFormData {
  return {
    name: String(body.name || '').trim(),
    project_id: String(body.project_id || '').trim(),
    report_id: String(body.report_id || '').trim() || undefined,
    data_source_id: String(body.data_source_id || '').trim() || undefined,
    embed_url: String(body.embed_url || '').trim() || undefined,
    client_id: String(body.client_id || '').trim() || undefined,
    client_secret: String(body.client_secret || '').trim() || undefined,
    redirect_uri: String(body.redirect_uri || '').trim() || undefined,
    scopes: String(body.scopes || '').trim() || undefined,
    enabled: body.enabled === '1' || body.enabled === true || body.enabled === 'on',
  };
}

/**
 * normalizeReportId - Extracts a Looker Studio report id from a full URL.
 * Bare ids are returned as-is.
 */
function normalizeReportId(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const extracted = extractReportIdFromUrl(trimmed);
  return extracted || trimmed;
}
