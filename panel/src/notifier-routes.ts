/**
 * notifier-routes.ts - Admin routes for the panel notifier settings (CW-202).
 *
 * Registers GET /admin/settings/notifications plus the POST endpoints that
 * back its forms: recipient CRUD (email_subscriptions, same storage the
 * notifier.ts fan-out reads), the fallback address (app_settings key
 * notification_email_to, same pattern as /admin/app-settings/save) and a test
 * send through the transactional email channel. Permissions mirror the Slack
 * notification settings (settings.view to read, settings.edit to write); POSTs
 * pass through csrfMiddleware (/admin/*) and the token is injected into the
 * forms by the global script in views.ts.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import {
  getAllEmailSubscriptions,
  getEmailSubscriptionById,
  createEmailSubscription,
  updateEmailSubscription,
  deleteEmailSubscription,
  getAllEmailProviders,
  setAppSetting,
  EMAIL_EVENTS,
} from './db';
import { config, reloadConfigFromDb } from './config';
import { audit } from './rbac';
import { notifierSettingsPage } from './views';
import { getSlackConfig } from './slack-notify';
import { sendEmail } from './email-sender';
import { buildEmailTemplate } from './email-templates';
import { getEffectiveBrand } from './brand';

/**
 * redirectWithMessage - Redirect back to the notifier settings page with a flash message.
 * @param c - Hono request context.
 * @param message - Human-readable message to display.
 * @param isError - Whether the message represents an error state.
 * @returns A 302 redirect response.
 */
function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/settings/notifications?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/** Page data assembled from the same sources notifier.ts reads at send time. */
function pageData(message?: string, isError = false) {
  const slack = getSlackConfig();
  return {
    emailProvidersActive: getAllEmailProviders().filter((p: any) => p.enabled || p.is_active).length,
    slackEnabled: slack.enabled,
    slackWebhookSet: !!slack.webhookUrl,
    fallbackEmail: config.notifications.emailTo || '',
    subscriptions: getAllEmailSubscriptions(),
    events: EMAIL_EVENTS,
    message,
    isError,
  };
}

/**
 * registerNotifierRoutes - Wire notifier settings routes into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and permissions.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 */
export function registerNotifierRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  app.get('/admin/settings/notifications', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, notifierSettingsPage(user, pageData(message, isError)));
  }, 'settings.view'));

  app.post('/admin/settings/notifications/recipients', requireAuth(async (c: any, user: any) => {
    // URLSearchParams sobre el body crudo: parseBody de Hono descarta keys
    // repetidas (los checkboxes de eventos viajan repetidos) y perdería todos
    // menos el último.
    const params = new URLSearchParams(await c.req.text());
    const email = (params.get('email') || '').trim();
    const name = (params.get('name') || '').trim();
    const events = params.getAll('events');
    if (!email) {
      return redirectWithMessage(c, 'El email es obligatorio.', true);
    }
    createEmailSubscription(email, name, events);
    audit(c, 'create', 'notification_recipient', undefined, `Destinatario ${email} agregado`);
    return redirectWithMessage(c, `Destinatario ${email} agregado.`);
  }, 'settings.edit'));

  app.post('/admin/settings/notifications/recipients/:id', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const sub = getEmailSubscriptionById(id);
    if (!sub) return redirectWithMessage(c, 'Destinatario no encontrado.', true);
    // Mismo parseo por URLSearchParams que el alta (events repetidos).
    const params = new URLSearchParams(await c.req.text());
    const email = (params.get('email') || '').trim();
    const name = (params.get('name') || '').trim();
    const events = params.getAll('events');
    const enabled = params.get('enabled') === 'on';
    if (!email) {
      return redirectWithMessage(c, 'El email es obligatorio.', true);
    }
    updateEmailSubscription(id, { email, name, events, enabled });
    audit(c, 'update', 'notification_recipient', id, `Destinatario ${email} actualizado`);
    return redirectWithMessage(c, `Destinatario ${email} actualizado.`);
  }, 'settings.edit'));

  app.post('/admin/settings/notifications/recipients/:id/toggle', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const sub = getEmailSubscriptionById(id);
    if (sub) {
      updateEmailSubscription(id, { enabled: !sub.enabled });
      audit(c, 'update', 'notification_recipient', id, `Destinatario ${sub.email} ${sub.enabled ? 'desactivado' : 'activado'}`);
    }
    return redirectWithMessage(c, 'Estado del destinatario actualizado.');
  }, 'settings.edit'));

  app.post('/admin/settings/notifications/recipients/:id/delete', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const sub = getEmailSubscriptionById(id);
    if (sub) {
      deleteEmailSubscription(id);
      audit(c, 'delete', 'notification_recipient', id, `Destinatario ${sub.email} eliminado`);
    }
    return redirectWithMessage(c, 'Destinatario eliminado.');
  }, 'settings.edit'));

  app.post('/admin/settings/notifications/fallback', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const emailTo = String(body.notification_email_to || '').trim();
    // Mismo patrón que /admin/app-settings/save: app_settings + recarga en caliente.
    setAppSetting('notification_email_to', emailTo);
    reloadConfigFromDb();
    audit(c, 'update', 'app_settings', undefined, 'Email de respaldo de notificaciones actualizado');
    return redirectWithMessage(c, 'Email de respaldo guardado.');
  }, 'settings.edit'));

  app.post('/admin/settings/notifications/test', requireAuth(async (c: any, user: any) => {
    const subscriptions = getAllEmailSubscriptions().filter((s: any) => s.enabled);
    const to = config.notifications.emailTo || subscriptions[0]?.email || '';
    if (!to) {
      return renderHtml(
        c,
        notifierSettingsPage(user, pageData('No hay destinatario de prueba: cargá el email de respaldo o agregá un destinatario.', true)),
        400,
      );
    }
    try {
      const brand = getEffectiveBrand();
      const subject = `Prueba de notificaciones — ${brand.panel_title || brand.company_name || 'Panel'}`;
      const { html: htmlBody, text: textBody } = buildEmailTemplate({
        brand,
        subject,
        bodyHtml: '<p>Este es un aviso de prueba desde la configuración de notificaciones del panel.</p><p>Si lo recibiste, el canal de email funciona correctamente.</p>',
      });
      const result = await sendEmail({ to, subject, textBody, htmlBody });
      if (!result.success) {
        return renderHtml(c, notifierSettingsPage(user, pageData(`No se pudo enviar el aviso de prueba: ${result.error}`, true)), 400);
      }
      audit(c, 'test', 'notification_settings', undefined, `Aviso de prueba enviado a ${to}`);
      return renderHtml(c, notifierSettingsPage(user, pageData(`Aviso de prueba enviado a ${to} vía ${result.provider}.`)));
    } catch (err: any) {
      return renderHtml(c, notifierSettingsPage(user, pageData(`No se pudo enviar el aviso de prueba: ${err.message}`, true)), 400);
    }
  }, 'settings.edit'));
}
