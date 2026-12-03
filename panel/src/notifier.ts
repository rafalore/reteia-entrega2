/**
 * notifier.ts - Route panel events to email and Slack subscribers
 *
 * Receives notification payloads from the rest of the panel, persists an
 * internal notification record, and fans the event out to configured email
 * subscriptions and Slack channels. Event helpers provide a simple API for
 * generation and publishing lifecycle events.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { config } from './config';
import { getEmailSubscriptionsForEvent, createNotification } from './db';
import { sendEmail } from './email-sender';
import { getEffectiveBrand } from './brand';
import { buildEmailTemplate } from './email-templates';
import { logger } from './logger';
import {
  sendSlackNotification,
  notifySlackPublishError,
  notifySlackPublishSuccess,
} from './slack-notify';

/**
 * NotificationEvent - Supported notification event types.
 */
export type NotificationEvent =
  | 'generation_completed'
  | 'generation_failed'
  | 'scheduled_publish_success'
  | 'scheduled_publish_failed'
  | 'daily_digest'
  | 'weekly_report'
  | 'client_approval'
  | 'inbound_message'
  | 'lead_captured';

/**
 * NotifyPayload - Internal payload describing a notification.
 */
interface NotifyPayload {
  event: NotificationEvent;
  type: 'error' | 'warning' | 'success' | 'info';
  title: string;
  message: string;
  link?: string;
  htmlBody?: string;
  /**
   * CW-144: destinatarios explicitos. Cuando viene no vacio, reemplaza la
   * cadena global (suscriptores del evento ∪ notification_email_to): es el
   * camino de los avisos enrutados por area (responsables del lead). Vacio o
   * ausente = comportamiento previo.
   */
  recipients?: string[];
}

/**
 * buildLink - Convert an internal path into a fully qualified panel URL.
 * @param link - Internal route, e.g. /admin/publications.
 * @returns Absolute URL or empty string when no link is provided.
 */
function buildLink(link?: string): string {
  if (!link) return '';
  // Strip trailing slash from the configured base URL to avoid double slashes.
  const base = config.panelUrl.replace(/\/$/, '');
  return `${base}${link}`;
}

/**
 * sendSlack - Dispatch a notification to Slack if the integration is configured.
 * @param payload - Notification to send.
 */
async function sendSlack(payload: NotifyPayload): Promise<void> {
  // Map event type to Slack alert category for routing/filtering.
  let alertType: 'errors' | 'publishes' | undefined;
  if (payload.event === 'scheduled_publish_failed' || payload.type === 'error') {
    alertType = 'errors';
  } else if (payload.event === 'scheduled_publish_success') {
    alertType = 'publishes';
  }

  const result = await sendSlackNotification({
    message: payload.title,
    level: payload.type,
    details: payload.message,
    link: payload.link,
    alertType,
  });
  if (!result.success) {
    logger.error('[Notifier] Slack error:', result.error);
  }
}

/**
 * @summary Resuelve la lista final de destinatarios de una notificación.
 * @description Une los suscriptores del evento con el email de respaldo
 * (`notification_email_to`, configurable por UI). Si el email de respaldo ya
 * está entre los suscriptores no se duplica.
 */
export function resolveNotificationRecipients(subscribed: string[], emailTo: string): string[] {
  const fallback = (emailTo || '').trim();
  const list = [...subscribed];
  if (fallback && !list.includes(fallback)) list.push(fallback);
  return list;
}

/**
 * sendConfiguredEmails - Send templated emails to subscribers of this event.
 * Falls back to the `notification_email_to` setting when no one is subscribed,
 * so the setting configured in the wizard is a real consumer, not dead config.
 * CW-144: a non-empty `payload.recipients` overrides the whole chain (area
 * responsibles); Slack and the internal notification record still fan out.
 * @param payload - Notification to send.
 */
async function sendConfiguredEmails(payload: NotifyPayload): Promise<void> {
  const explicit = (payload.recipients || []).map((r) => r.trim()).filter(Boolean);
  const subscriptions = getEmailSubscriptionsForEvent(payload.event);
  const recipients = explicit.length
    ? explicit
    : resolveNotificationRecipients(
        subscriptions.map((s) => s.email),
        config.notifications.emailTo || ''
      );
  if (!recipients.length) return;

  const brand = getEffectiveBrand();
  const subject = `[${brand.panel_title || brand.company_name}] ${payload.title}`;
  const bodyHtml = payload.htmlBody || `<p>${payload.message.replace(/\n/g, '<br>')}</p>`;
  const actionText = payload.link ? 'Abrir panel' : undefined;
  const actionUrl = payload.link ? buildLink(payload.link) : undefined;

  const { html: htmlBodyFinal, text: textBody } = buildEmailTemplate({
    brand,
    subject,
    previewText: payload.message.slice(0, 160),
    bodyHtml,
    actionText,
    actionUrl,
  });

  for (const email of recipients) {
    try {
      const result = await sendEmail({
        to: email,
        subject,
        textBody,
        htmlBody: htmlBodyFinal,
        fromAddress: config.notifications.emailFrom || undefined,
      });
      if (result.success) {
        logger.info(`[Notifier] Email enviado a ${email} por evento ${payload.event} vía ${result.provider}`);
      } else {
        logger.error(`[Notifier] Error enviando email a ${email}:`, result.error);
      }
    } catch (err: any) {
      logger.error(`[Notifier] Error enviando email a ${email}:`, err.message);
    }
  }
}

/**
 * notifyExternal - Persist an internal notification and dispatch to email and Slack.
 * @param payload - Notification to route.
 */
export async function notifyExternal(payload: NotifyPayload): Promise<void> {
  try {
    // Internal notification record for the panel UI.
    createNotification(payload.type, payload.title, payload.message, payload.link);

    // Run email and Slack delivery concurrently; failures are logged per channel.
    await Promise.allSettled([sendConfiguredEmails(payload), sendSlack(payload)]);
  } catch (err: any) {
    logger.error('[Notifier] Error enviando notificación externa:', err.message);
  }
}

// Common event helpers.

/**
 * notifyGenerationCompleted - Notify subscribers that a content generation job finished.
 * @param jobId - Identifier of the generation job.
 * @param format - Content format that was generated.
 * @param link - Optional internal link; defaults to the job detail page.
 */
export function notifyGenerationCompleted(jobId: number, format: string, link?: string) {
  notifyExternal({
    event: 'generation_completed',
    type: 'success',
    title: 'Generación de contenido lista',
    message: `La generación #${jobId} (${format}) finalizó correctamente.`,
    link: link || `/admin/generate/job/${jobId}`,
  });
}

/**
 * notifyGenerationFailed - Notify subscribers that a content generation job failed.
 * @param jobId - Identifier of the generation job.
 * @param format - Content format that was requested.
 * @param error - Error message to include in the notification.
 * @param link - Optional internal link; defaults to the job detail page.
 */
export function notifyGenerationFailed(jobId: number, format: string, error: string, link?: string) {
  notifyExternal({
    event: 'generation_failed',
    type: 'error',
    title: 'Generación de contenido fallida',
    message: `La generación #${jobId} (${format}) falló: ${error}`,
    link: link || `/admin/generate/job/${jobId}`,
  });
}

/**
 * notifyScheduledPublishSuccess - Notify subscribers of a successful scheduled publication.
 * @param draftId - Identifier of the published draft.
 * @param channel - Target social channel.
 * @param url - Optional published post URL.
 */
export function notifyScheduledPublishSuccess(draftId: number, channel: string, url?: string | null) {
  notifyExternal({
    event: 'scheduled_publish_success',
    type: 'success',
    title: 'Publicación agendada exitosa',
    message: `El borrador #${draftId} se publicó correctamente en ${channel}.${url ? ` URL: ${url}` : ''}`,
    link: `/admin/publications`,
  });
}

/**
 * notifyScheduledPublishFailed - Notify subscribers of a failed scheduled publication.
 * @param draftId - Identifier of the draft that failed to publish.
 * @param channel - Target social channel.
 * @param error - Error message describing the failure.
 */
export function notifyScheduledPublishFailed(draftId: number, channel: string, error: string) {
  notifyExternal({
    event: 'scheduled_publish_failed',
    type: 'error',
    title: 'Publicación agendada fallida',
    message: `El borrador #${draftId} no se pudo publicar en ${channel}: ${error}`,
    link: `/admin/publications`,
  });
}
