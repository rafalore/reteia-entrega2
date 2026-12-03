/**
 * wordpress-routes.ts - WordPress site management and publishing routes
 *
 * Provides CRUD endpoints for registered WordPress sites (/admin/wordpress-sites)
 * and the API used by the editorial workflow to publish drafts directly to
 * WordPress via application passwords. The module delegates remote calls to the
 * wordpress-connector and audits every create, update, delete, test, and publish
 * action through RBAC.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import {
  getAllWordPressSites,
  getWordPressSiteById,
  createWordPressSite,
  updateWordPressSite,
  deleteWordPressSite,
  getDraftById,
} from './db';
import { publishToWordPress, testWordPressConnection } from './wordpress-connector';
import { audit } from './rbac';
import { wordPressSitesPage, wordPressSiteFormPage } from './views';

/**
 * redirectWithMessage - Redirect to an arbitrary admin path with a flash message.
 * @param c - Hono request context.
 * @param path - Target path for the redirect.
 * @param message - Human-readable message to display.
 * @param isError - Whether the message represents an error state.
 * @returns A 302 redirect response.
 */
function redirectWithMessage(c: any, path: string, message: string, isError = false) {
  return c.redirect(`${path}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * parseTags - Split a comma-separated tag string into a clean array of tags.
 * @param input - Raw comma-separated tags from the form.
 * @returns Array of non-empty trimmed tag strings.
 */
function parseTags(input: string): string[] {
  return input
    .split(',')
    .map(t => t.trim())
    .filter(Boolean);
}

/**
 * registerWordPressRoutes - Wire WordPress site and publishing routes into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and permissions.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 * @param tenantScope - IDOR guard: tenant id for tenant-scoped users, undefined for the owner.
 */
export function registerWordPressRoutes(
  app: Hono,
  requireAuth: any,
  renderHtml: (c: any, html: string, status?: number) => Response,
  tenantScope: (c: any) => string | undefined,
) {
  app.get('/admin/wordpress-sites', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, wordPressSitesPage(user, getAllWordPressSites(), undefined, message, isError));
  }, 'wordpress.view'));

  app.get('/admin/wordpress-sites/new', requireAuth(async (c: any, user: any) => {
    return renderHtml(c, wordPressSiteFormPage(user, undefined));
  }, 'wordpress.manage'));

  app.get('/admin/wordpress-sites/:id/edit', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const site = getWordPressSiteById(id);
    if (!site) return c.redirect('/admin/wordpress-sites');
    return renderHtml(c, wordPressSiteFormPage(user, site));
  }, 'wordpress.manage'));

  app.post('/admin/wordpress-sites', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const name = String(body.name || '').trim();
    const url = String(body.url || '').trim();
    const username = String(body.username || '').trim();
    const appPassword = String(body.app_password || '').trim();
    const defaultCategory = parseInt(String(body.default_category || '0')) || null;
    const defaultTags = parseTags(String(body.default_tags || ''));
    // Checkboxes are omitted when unchecked, so absence means enabled.
    const enabled = body.enabled !== '0';

    if (!name || !url || !username || !appPassword) {
      return renderHtml(c, wordPressSiteFormPage(user, undefined, 'Nombre, URL, usuario y contraseña de aplicación son obligatorios.', true), 400);
    }

    const site = createWordPressSite({ name, url, username, appPassword, defaultCategory, defaultTags, enabled });
    audit(c, 'create', 'wordpress_site', site.id, `Sitio WordPress ${name} creado`);
    return redirectWithMessage(c, '/admin/wordpress-sites', `Sitio "${name}" creado.`);
  }, 'wordpress.manage'));

  app.post('/admin/wordpress-sites/:id', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const body = await c.req.parseBody();
    const name = String(body.name || '').trim();
    const url = String(body.url || '').trim();
    const username = String(body.username || '').trim();
    const appPassword = String(body.app_password || '').trim();
    const defaultCategory = parseInt(String(body.default_category || '0')) || null;
    const defaultTags = parseTags(String(body.default_tags || ''));
    const enabled = body.enabled !== '0';

    if (!name || !url || !username) {
      return renderHtml(c, wordPressSiteFormPage(user, getWordPressSiteById(id), 'Nombre, URL y usuario son obligatorios.', true), 400);
    }

    // Leave the existing password unchanged if the user left the field empty on edit.
    updateWordPressSite(id, {
      name,
      url,
      username,
      appPassword: appPassword || undefined,
      defaultCategory,
      defaultTags,
      enabled,
    });
    audit(c, 'update', 'wordpress_site', id, `Sitio WordPress ${name} actualizado`);
    return redirectWithMessage(c, '/admin/wordpress-sites', `Sitio "${name}" actualizado.`);
  }, 'wordpress.manage'));

  app.post('/admin/wordpress-sites/:id/delete', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    deleteWordPressSite(id);
    audit(c, 'delete', 'wordpress_site', id, 'Sitio WordPress eliminado');
    return redirectWithMessage(c, '/admin/wordpress-sites', 'Sitio eliminado.');
  }, 'wordpress.manage'));

  app.post('/admin/wordpress-sites/:id/test', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const result = await testWordPressConnection(id);
    audit(c, 'test', 'wordpress_site', id, result.success ? 'Test OK' : `Error: ${result.error}`);
    return redirectWithMessage(
      c,
      '/admin/wordpress-sites',
      result.success ? 'Conexión exitosa con WordPress.' : `Error de conexión: ${result.error}`,
      !result.success
    );
  }, 'wordpress.manage'));

  app.post('/admin/api/drafts/:id/wordpress/publish', requireAuth(async (c: any, user: any) => {
    const draftId = parseInt(c.req.param('id'));
    const draft = getDraftById(draftId, tenantScope(c));
    if (!draft) return c.json({ error: 'Borrador no encontrado' }, 404);

    const body = await c.req.parseBody();
    const siteId = parseInt(String(body.site_id || '0'));
    const status = String(body.status || 'publish') as 'publish' | 'draft' | 'future' | 'pending' | 'private';

    // If no explicit site is selected, fall back to the first enabled site.
    const site = getWordPressSiteById(siteId) || getAllWordPressSites().find(s => s.enabled);
    if (!site) return c.json({ error: 'No hay sitio WordPress configurado o activo' }, 400);

    const result = await publishToWordPress(site.id, {
      title: draft.title,
      content: draft.content,
      content_html: draft.content_html,
      status,
    });

    audit(
      c,
      result.success ? 'publish' : 'publish_error',
      'wordpress_post',
      draftId,
      result.success ? `Publicado en ${site.url}: ${result.postUrl}` : `Error: ${result.error}`
    );

    return c.json({
      success: result.success,
      postUrl: result.postUrl,
      postId: result.postId,
      siteId: site.id,
      siteName: site.name,
      error: result.error,
    });
  }, 'wordpress.publish'));
}
