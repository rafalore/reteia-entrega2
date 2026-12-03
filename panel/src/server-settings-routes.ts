/**
 * server-settings-routes.ts - UI and diagnostic routes for server-level configuration.
 *
 * Lets administrators view and edit release/update server settings. Secrets are
 * encrypted at rest and decrypted only when rendering the settings page or
 * sending authenticated outbound requests.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { getAppSetting, setAppSetting } from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { config, reloadServerSettingsFromDb } from './config';
import { serverSettingsSchema, parseFormBody } from './security';
import { serverSettingsPage } from './views';
import { getInstanceId } from './license';
import { getCurrentVersion } from './updates';
import { audit } from './rbac';
import { logger } from './logger';

const SERVER_SETTING_KEYS = [
  'release_server_url',
  'update_public_key',
  'update_channel',
] as const;

type ServerSettingKey = (typeof SERVER_SETTING_KEYS)[number];

/**
 * Build the list of server settings for the UI, decrypting secrets so the
 * user can review/edit them without restarting the process.
 */
function getSettingsForPage(): { key: ServerSettingKey; value: string }[] {
  const defaults: { key: ServerSettingKey; value: string }[] = [
    { key: 'release_server_url', value: '' },
    { key: 'update_public_key', value: '' },
    { key: 'update_channel', value: 'stable' },
  ];
  return defaults.map((d) => {
    const raw = getAppSetting(d.key);
    let value = raw ?? d.value;
    if (d.key === 'update_public_key' && value) {
      value = decryptSecret(value) ?? '';
    }
    return { key: d.key, value };
  });
}

/**
 * buildPageData - Assemble the data payload rendered by the settings page.
 *
 * @param message - Optional flash message.
 * @param isError - Whether the flash message represents an error.
 * @returns Settings page data object.
 */
async function buildPageData(message?: string, isError = false) {
  return {
    settings: getSettingsForPage(),
    instanceId: getInstanceId(),
    version: getCurrentVersion(),
    message,
    isError,
  };
}

/**
 * redirectWithMessage - Redirect back to /admin/server-settings with a flash message.
 *
 * @param c - Hono request context.
 * @param message - Message to display.
 * @param isError - Whether the message represents an error.
 * @returns A 302 redirect Response.
 */
function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/server-settings?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * normalizeUrl - Remove a trailing slash from a URL.
 *
 * @param url - Raw URL string.
 * @returns URL without a trailing slash.
 */
function normalizeUrl(url: string): string {
  return url.replace(/\/$/, '');
}

/**
 * registerServerSettingsRoutes - Register the /admin/server-settings UI and
 * diagnostic test endpoints.
 *
 * @param app - Parent Hono application.
 * @param requireAuth - Permission-aware middleware factory.
 * @param renderHtml - Helper that renders HTML into a Response.
 */
export function registerServerSettingsRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  app.get('/admin/server-settings', requireAuth(async (c: any, user: any) => {
    if (user.role !== 'admin') return c.redirect('/admin');
    const pageData = await buildPageData(c.req.query('message'), c.req.query('error') === '1');
    return renderHtml(c, serverSettingsPage(user, pageData));
  }, 'settings.view'));

  app.post('/admin/server-settings/save', requireAuth(async (c: any, user: any) => {
    if (user.role !== 'admin') return c.redirect('/admin');
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, serverSettingsSchema);
    if (!parsed.success) {
      const pageData = await buildPageData(parsed.errors.join('; '), true);
      return renderHtml(c, serverSettingsPage(user, pageData), 400);
    }

    const data = parsed.data;
    setAppSetting('release_server_url', data.release_server_url || '');
    setAppSetting('update_public_key', encryptSecret(data.update_public_key) ?? '');
    setAppSetting('update_channel', data.update_channel);

    reloadServerSettingsFromDb();
    audit(c, 'update', 'server_settings', undefined, 'Configuración del servidor actualizada');
    return redirectWithMessage(c, 'Configuración guardada.');
  }, 'settings.edit'));

  app.post('/admin/server-settings/test/release', requireAuth(async (c: any, user: any) => {
    if (user.role !== 'admin') return c.redirect('/admin');
    const url = config.server.releaseServerUrl;
    if (!url) return redirectWithMessage(c, 'Release server URL no configurada.', true);

    try {
      const res = await fetch(
        `${normalizeUrl(url)}/api/v1/releases?channel=${encodeURIComponent(config.server.updateChannel)}`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        },
      );
      const text = await res.text().catch(() => '');
      const ok = res.ok;
      return redirectWithMessage(
        c,
        ok ? `Release server responde OK (${res.status}).` : `Release server responde HTTP ${res.status}: ${text.slice(0, 200)}`,
        !ok,
      );
    } catch (err: any) {
      logger.warn('[server-settings] Release server test failed:', err.message);
      return redirectWithMessage(c, `No se pudo contactar el release server: ${err.message}`, true);
    }
  }, 'settings.view'));
}
