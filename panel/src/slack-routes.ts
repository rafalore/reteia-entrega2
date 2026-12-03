/**
 * slack-routes.ts - Slack notification settings routes
 *
 * Registers the /admin/settings/slack UI and API endpoints that let
 * administrators configure Slack incoming-webhook notifications. The module
 * persists encrypted secrets, toggles individual alert channels, and provides a
 * connection test. It depends on the slack-notify module for runtime config and
 * message delivery.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { setAppSetting } from './db';
import { encryptSecret } from './crypto';
import { audit } from './rbac';
import { slackSettingsSchema, parseFormBody } from './security';
import { slackSettingsPage } from './views';
import { getSlackConfig, testSlackConnection } from './slack-notify';

/**
 * redirectWithMessage - Redirect back to the Slack settings page with a flash message.
 * @param c - Hono request context.
 * @param message - Human-readable message to display.
 * @param isError - Whether the message represents an error state.
 * @returns A 302 redirect response.
 */
function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/settings/slack?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * registerSlackRoutes - Wire Slack notification settings routes into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and permissions.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 */
export function registerSlackRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  app.get('/admin/settings/slack', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, slackSettingsPage(user, { config: getSlackConfig(), message, isError }));
  }, 'settings.view'));

  app.post('/admin/settings/slack/save', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, slackSettingsSchema);
    if (!parsed.success) {
      return renderHtml(
        c,
        slackSettingsPage(user, { config: getSlackConfig(), message: parsed.errors.join('; '), isError: true }),
        400,
      );
    }

    const data = parsed.data;
    // Persist boolean flags and encrypted secrets as plain string app settings.
    setAppSetting('slack_enabled', data.slack_enabled ? 'true' : 'false');
    setAppSetting('slack_webhook_url', data.slack_webhook_url ? encryptSecret(data.slack_webhook_url) ?? '' : '');
    setAppSetting('slack_channel', data.slack_channel || '');
    setAppSetting('slack_emoji', data.slack_emoji || ':bell:');
    setAppSetting('slack_username', data.slack_username || 'Reteia Panel');
    setAppSetting('slack_alert_errors', data.slack_alert_errors ? 'true' : 'false');
    setAppSetting('slack_alert_publishes', data.slack_alert_publishes ? 'true' : 'false');
    setAppSetting('slack_alert_security', data.slack_alert_security ? 'true' : 'false');
    setAppSetting('slack_alert_watchdog', data.slack_alert_watchdog ? 'true' : 'false');
    setAppSetting('slack_alert_scheduled_reports', data.slack_alert_scheduled_reports ? 'true' : 'false');

    audit(c, 'update', 'slack_settings', undefined, 'Configuración de Slack actualizada');
    return redirectWithMessage(c, 'Configuración de Slack guardada.');
  }, 'settings.edit'));

  app.post('/admin/settings/slack/test', requireAuth(async (c: any, user: any) => {
    // Attempt a real webhook call using the currently stored configuration.
    const result = await testSlackConnection();
    const message = result.success
      ? 'Mensaje de prueba enviado a Slack.'
      : `Error en test de Slack: ${result.error}`;
    return renderHtml(
      c,
      slackSettingsPage(user, { config: getSlackConfig(), message, isError: !result.success }),
      result.success ? 200 : 400,
    );
  }, 'settings.edit'));
}
