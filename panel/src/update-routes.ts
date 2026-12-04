import { buildTenantContext } from './tenant';
/**
 * update-routes.ts - HTTP routes for system updates and release management
 *
 * Registers the admin update settings UI, manual update checks, apply/rollback
 * actions, and an operations dashboard for managing signed releases. It sits
 * between the Hono web layer and the update/release business logic modules.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Hono, Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { verifySession, getUserById } from './auth';
import { hasAnyPermission, audit } from './rbac';
import * as views from './views';
import { escapeHtml } from './views';
import { generateNonce } from './security';
import { logger } from './logger';
import { getAppSetting, setAppSetting } from './db';
import { createRelease, listReleases, deactivateRelease, type ReleaseChannel } from './releases';
import {
  getCurrentVersion,
  getUpdateSettings,
  checkForUpdates,
  applyUpdate,
  rollbackUpdate,
  listUpdateJobs,
  getUpdateJob,
} from './updates';

/**
 * getNonce - Return the request nonce, generating a fresh one if missing.
 * @param c - Hono request context.
 * @returns CSP nonce string for script tagging.
 */
function getNonce(c: Context): string {
  const nonce = c.get('nonce');
  return typeof nonce === 'string' ? nonce : generateNonce();
}

/**
 * injectNonce - Add the CSP nonce to every <script> tag that does not already have one.
 * @param html - Raw HTML response body.
 * @param nonce - CSP nonce to inject.
 * @returns HTML with nonced script tags.
 */
function injectNonce(html: string, nonce: string): string {
  return html.replace(/<script(?![^>]*\bnonce=)([^>]*)>/gi, `<script nonce="${escapeHtml(nonce)}"$1>`);
}

/**
 * renderHtml - Render an HTML response with CSP nonce injection applied.
 * @param c - Hono request context.
 * @param html - HTML body to return.
 * @param status - Optional HTTP status code (cast for Hono compatibility).
 * @returns HTML response.
 */
function renderHtml(c: Context, html: string, status?: number) {
  const body = injectNonce(html, getNonce(c));
  if (status) return c.html(body, status as any);
  return c.html(body);
}

/**
 * getUser - Resolve the current user from the session cookie.
 * @param c - Hono request context.
 * @returns User record or null when unauthenticated.
 */
async function getUser(c: Context) {
  const token = getCookie(c, 'session');
  if (!token) return null;
  const payload = await verifySession(token);
  if (!payload) return null;
  return getUserById(payload.id);
}

/**
 * requireAuth - Wrap a route handler with session and permission checks.
 * @param handler - Route handler that receives the authenticated user.
 * @param permissions - Permissions that grant access; empty means any authenticated user.
 * @returns Hono middleware function.
 */
function requireAuth(handler: (c: Context, user: any) => Promise<Response> | Response, ...permissions: string[]) {
  return async (c: Context) => {
    const user = await getUser(c);
    if (!user) return c.redirect('/admin/login');
    c.set('user', user);
    // 1013 R19 #1: system updates/releases are owner-level; a tenant user never reaches them (and they run unscoped).
    const tctx = buildTenantContext(user);
    if (!tctx || !tctx.isOwner) {
      if (c.req.header('accept')?.includes('application/json')) return c.json({ error: 'Solo el dueño de la instalación.' }, 403);
      return renderHtml(c, views.permissionDeniedPage(user, getNonce(c)), 403);
    }
    if (permissions.length && !hasAnyPermission(user.id, permissions)) {
      // Prefer JSON error for API clients; otherwise render the permission denied page.
      if (c.req.header('accept')?.includes('application/json')) {
        return c.json({ error: 'No tenés permiso para realizar esta acción.' }, 403);
      }
      return renderHtml(c, views.permissionDeniedPage(user, getNonce(c)), 403);
    }
    return handler(c, user);
  };
}

/**
 * formString - Coerce a form field value to a string.
 * @param value - Raw form value.
 * @returns String value or empty string.
 */
function formString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * normalizeMigrationScripts - Split a newline/comma separated migration list into clean entries.
 * @param value - Raw migration scripts form value.
 * @returns Array of non-empty script identifiers.
 */
function normalizeMigrationScripts(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return value
    .split(/[\n,]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * redirectWithMessage - Redirect with an encoded flash message.
 * @param c - Hono request context.
 * @param path - Destination path.
 * @param message - Message to display on the target page.
 * @param isError - Whether the message should be styled as an error.
 * @returns Redirect response.
 */
function redirectWithMessage(c: Context, path: string, message: string, isError = false) {
  return c.redirect(`${path}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * registerUpdateRoutes - Wire update and release endpoints into the Hono app.
 * @param app - Hono application instance.
 */
export function registerUpdateRoutes(app: Hono) {
  // --------------------------------------------------------------------------
  // Admin update UI
  // --------------------------------------------------------------------------

  // Render the update settings page with current version, configured channel,
  // cached latest release, and recent background jobs.
  app.get('/admin/settings/updates', requireAuth(async (c, user) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const currentVersion = getCurrentVersion();
    const settings = getUpdateSettings();
    const latestRelease = getAppSetting('update_available_version') || null;
    const lastCheck = getAppSetting('update_last_check_at') || null;
    const jobs = listUpdateJobs(20);
    return renderHtml(c, views.updatesPage(user, {
      currentVersion,
      channel: settings.channel,
      serverUrl: settings.serverUrl,
      publicKeyConfigured: !!settings.publicKey,
      latestRelease,
      lastCheck,
      jobs,
      message,
      isError,
    }));
  }, 'settings.view'));

  // Persist update channel, release server URL, and optional verification key.
  app.post('/admin/settings/updates/configure', requireAuth(async (c, user) => {
    const body = await c.req.parseBody();
    setAppSetting('update_channel', (formString(body.channel) || 'stable'));
    setAppSetting('release_server_url', formString(body.server_url));
    const publicKey = formString(body.public_key).trim();
    if (publicKey) {
      setAppSetting('update_public_key', publicKey);
    }
    audit(c, 'update', 'update_settings', undefined, 'Updated update settings');
    return redirectWithMessage(c, '/admin/settings/updates', 'Configuración de actualizaciones guardada.', false);
  }, 'settings.edit'));

  // Force an immediate update check against the configured release server.
  app.post('/admin/settings/updates/check', requireAuth(async (c, user) => {
    audit(c, 'check', 'updates', undefined, 'Forced update check');
    const result = await checkForUpdates();
    if (result.error) {
      return redirectWithMessage(c, '/admin/settings/updates', `Error al buscar actualizaciones: ${result.error}`, true);
    }
    const message = result.available
      ? `Actualización disponible: ${result.latestRelease?.version}`
      : 'No hay actualizaciones disponibles.';
    return redirectWithMessage(c, '/admin/settings/updates', message, false);
  }, 'settings.edit'));

  // Apply the latest available update. The actual work runs in the background
  // so the HTTP request returns immediately and cannot be aborted by the client.
  app.post('/admin/settings/updates/apply', requireAuth(async (c, user) => {
    audit(c, 'apply', 'updates', undefined, 'Started update apply');
    const check = await checkForUpdates();
    if (!check.available || !check.latestRelease) {
      return redirectWithMessage(c, '/admin/settings/updates', 'No hay una actualización disponible para aplicar.', true);
    }
    const version = check.latestRelease.version;
    // Start the update in the background so the HTTP response is not blocked.
    applyUpdate(version).catch(err => {
      logger.error('[update-routes] Background update failed:', err.message);
    });
    return redirectWithMessage(c, '/admin/settings/updates', `Actualización a ${version} iniciada en segundo plano.`, false);
  }, 'settings.edit'));

  // Roll back to the previously installed version.
  app.post('/admin/settings/updates/rollback', requireAuth(async (c, user) => {
    audit(c, 'rollback', 'updates', undefined, 'Started update rollback');
    try {
      await rollbackUpdate();
      return redirectWithMessage(c, '/admin/settings/updates', 'Rollback completado.', false);
    } catch (err: any) {
      return redirectWithMessage(c, '/admin/settings/updates', `Rollback falló: ${err.message}`, true);
    }
  }, 'settings.edit'));

  // Return the plain-text log for a single update job.
  app.get('/admin/settings/updates/jobs/:id/log', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const job = getUpdateJob(id);
    if (!job) return c.notFound();
    return c.text(job.log || 'Sin registros.', 200, { 'Content-Type': 'text/plain; charset=utf-8' });
  }, 'settings.view'));

  // --------------------------------------------------------------------------
  // Release server (ops dashboard)
  // --------------------------------------------------------------------------

  // Admin-only list of all releases in the local release store.
  app.get('/admin/ops/releases', requireAuth(async (c, user) => {
    if (user.role !== 'admin') {
      return renderHtml(c, views.permissionDeniedPage(user, getNonce(c)), 403);
    }
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const releases = listReleases();
    return renderHtml(c, views.opsReleasesPage(user, releases, message, isError));
  }));

  // Create a new signed release entry. Requires admin role beyond the permission check.
  app.post('/admin/ops/releases', requireAuth(async (c, user) => {
    if (user.role !== 'admin') {
      return c.json({ error: 'No autorizado' }, 403);
    }
    const body = await c.req.parseBody();
    try {
      createRelease({
        version: formString(body.version),
        channel: (formString(body.channel) || 'stable') as ReleaseChannel,
        changelog: formString(body.changelog),
        download_url: formString(body.download_url),
        checksum: formString(body.checksum),
        signature: formString(body.signature),
        required_migration_scripts: normalizeMigrationScripts(body.required_migration_scripts),
        is_active: formString(body.is_active) === 'on' || formString(body.is_active) === 'true',
      });
      audit(c, 'create', 'release', undefined, `Created release ${formString(body.version)}`);
      return redirectWithMessage(c, '/admin/ops/releases', 'Release creado.', false);
    } catch (err: any) {
      return redirectWithMessage(c, '/admin/ops/releases', `Error: ${err.message}`, true);
    }
  }));

  // Soft-delete (deactivate) a release by id.
  app.post('/admin/ops/releases/:id/delete', requireAuth(async (c, user) => {
    if (user.role !== 'admin') {
      return c.json({ error: 'No autorizado' }, 403);
    }
    const id = parseInt(c.req.param('id') || '', 10);
    deactivateRelease(id);
    audit(c, 'delete', 'release', id, 'Deactivated release');
    return redirectWithMessage(c, '/admin/ops/releases', 'Release desactivado.', false);
  }));

  // Public release feed used by client installations; no authentication required.
  app.get('/api/v1/releases', async (c) => {
    const channel = (c.req.query('channel') || undefined) as ReleaseChannel | undefined;
    try {
      const releases = listReleases(channel);
      return c.json(releases);
    } catch (err: any) {
      return c.json({ error: err.message }, 500);
    }
  });

  // Serve a release payload. External URLs are redirected; local paths are
  // resolved against siteRoot for relative paths or served as absolute paths.
  app.get('/admin/ops/releases/:id/download', requireAuth(async (c, user) => {
    if (user.role !== 'admin') {
      return c.json({ error: 'No autorizado' }, 403);
    }
    const id = parseInt(c.req.param('id') || '', 10);
    const release = listReleases().find(r => r.id === id);
    if (!release) return c.notFound();

    if (release.download_url.startsWith('http://') || release.download_url.startsWith('https://')) {
      return c.redirect(release.download_url);
    }

    const filePath = release.download_url.startsWith('/')
      ? release.download_url
      : (await import('./config')).config.siteRoot + '/' + release.download_url;
    const file = Bun.file(filePath);
    if (!(await file.exists())) return c.notFound();
    return new Response(file);
  }));
}
