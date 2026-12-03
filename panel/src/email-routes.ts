/**
 * email-routes.ts - HTTP routes for email provider configuration and campaigns.
 *
 * This file registers admin UI endpoints for managing email provider credentials
 * plus API endpoints to preview, test, schedule, and send email campaigns tied
 * to content drafts. Provider selection falls back to the first enabled config.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import {
  getAllEmailConfigs,
  getEmailConfigById,
  createEmailConfig,
  updateEmailConfig,
  deleteEmailConfig,
  getDraftById,
  createEmailCampaign,
  type EmailAudienceSegment,
} from './db';
import { sendTestEmail, sendCampaign, scheduleCampaign } from './email-sender';
import { markdownToHtml } from './markdown';
import { audit } from './rbac';
import { assertUrlAllowed } from './security';
import { emailConfigsPage, emailConfigFormPage } from './views';

/**
 * redirectWithMessage - Redirect to an email-admin path with a flash message.
 *
 * @param c - Hono request context.
 * @param path - Target admin path.
 * @param message - User-visible flash message.
 * @param isError - Whether the message is an error.
 * @returns 302 redirect response.
 */
function redirectWithMessage(c: any, path: string, message: string, isError = false) {
  return c.redirect(`${path}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * parseAudienceText - Parse a line-separated audience list into segments.
 *
 * Each line is expected as "email, name, tag1, tag2, ...". Lines without a
 * valid '@' character are filtered out.
 *
 * Exportada (CW-172) para reutilizarla en el lanzamiento unificado
 * (`/admin/api/launch/confirm`), con la misma validación que el composer.
 *
 * @param text - Raw audience text.
 * @returns Array of validated audience segments.
 */
export function parseAudienceText(text: string): EmailAudienceSegment[] {
  return text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const parts = line.split(',').map(p => p.trim());
      const email = parts[0];
      const name = parts[1] || '';
      const tags = parts.slice(2).filter(Boolean);
      return { email, name, tags };
    })
    .filter(a => a.email.includes('@'));
}

/**
 * registerEmailRoutes - Register email configuration and campaign routes.
 *
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and RBAC permissions.
 * @param renderHtml - Helper that renders an HTML string into a Response.
 * @param tenantScope - IDOR guard: tenant id for tenant-scoped users, undefined for the owner.
 */
export function registerEmailRoutes(
  app: Hono,
  requireAuth: any,
  renderHtml: (c: any, html: string, status?: number) => Response,
  tenantScope: (c: any) => string | undefined,
) {
  // Admin CRUD for email provider configurations.
  app.get('/admin/email-configs', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, emailConfigsPage(user, getAllEmailConfigs(), undefined, message, isError));
  }, 'email.view'));

  app.get('/admin/email-configs/new', requireAuth(async (c: any, user: any) => {
    return renderHtml(c, emailConfigFormPage(user, undefined));
  }, 'email.manage'));

  app.get('/admin/email-configs/:id/edit', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const config = getEmailConfigById(id);
    if (!config) return c.redirect('/admin/email-configs');
    return renderHtml(c, emailConfigFormPage(user, config));
  }, 'email.manage'));

  app.post('/admin/email-configs', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const name = String(body.name || '').trim();
    const provider = String(body.provider || '').trim();
    const apiKey = String(body.api_key || '').trim();
    const endpoint = String(body.endpoint || '').trim() || undefined;
    const fromName = String(body.from_name || '').trim();
    const fromEmail = String(body.from_email || '').trim();
    const isDefault = body.is_default === 'on' || body.is_default === '1';
    const enabled = body.enabled !== '0';

    if (!name || !provider || !apiKey || !fromEmail) {
      return renderHtml(c, emailConfigFormPage(user, undefined, 'Nombre, proveedor, API key y email remitente son obligatorios.', true), 400);
    }
    const endpointError = endpoint ? await assertUrlAllowed(endpoint) : undefined;
    if (endpointError) return renderHtml(c, emailConfigFormPage(user, undefined, endpointError, true), 400);

    const cfg = createEmailConfig({ name, provider, apiKey, endpoint, fromName, fromEmail, isDefault, enabled });
    audit(c, 'create', 'email_config', cfg.id, `Configuración email ${name} creada`);
    return redirectWithMessage(c, '/admin/email-configs', `Configuración "${name}" creada.`);
  }, 'email.manage'));

  app.post('/admin/email-configs/:id', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const body = await c.req.parseBody();
    const name = String(body.name || '').trim();
    const provider = String(body.provider || '').trim();
    const apiKey = String(body.api_key || '').trim();
    const endpoint = String(body.endpoint || '').trim() || undefined;
    const fromName = String(body.from_name || '').trim();
    const fromEmail = String(body.from_email || '').trim();
    const isDefault = body.is_default === 'on' || body.is_default === '1';
    const enabled = body.enabled !== '0';

    if (!name || !provider || !fromEmail) {
      return renderHtml(c, emailConfigFormPage(user, getEmailConfigById(id), 'Nombre, proveedor y email remitente son obligatorios.', true), 400);
    }
    const endpointError = endpoint ? await assertUrlAllowed(endpoint) : undefined;
    if (endpointError) return renderHtml(c, emailConfigFormPage(user, getEmailConfigById(id), endpointError, true), 400);

    updateEmailConfig(id, {
      name,
      provider,
      apiKey: apiKey || undefined,
      endpoint,
      fromName,
      fromEmail,
      isDefault,
      enabled,
    });
    audit(c, 'update', 'email_config', id, `Configuración email ${name} actualizada`);
    return redirectWithMessage(c, '/admin/email-configs', `Configuración "${name}" actualizada.`);
  }, 'email.manage'));

  app.post('/admin/email-configs/:id/delete', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    deleteEmailConfig(id);
    audit(c, 'delete', 'email_config', id, 'Configuración email eliminada');
    return redirectWithMessage(c, '/admin/email-configs', 'Configuración eliminada.');
  }, 'email.manage'));

  app.post('/admin/email-configs/:id/test', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const config = getEmailConfigById(id);
    if (!config) {
      return redirectWithMessage(c, '/admin/email-configs', 'Configuración no encontrada.', true);
    }
    const body = await c.req.parseBody();
    // Default the test recipient to the logged-in user when no address is supplied.
    const to = String(body.to || user.username).trim();
    const result = await sendTestEmail(config, to);
    audit(c, 'test', 'email_config', id, result.success ? 'Test OK' : `Error: ${result.error}`);
    return redirectWithMessage(
      c,
      '/admin/email-configs',
      result.success ? `Email de prueba enviado vía ${config.provider} a ${to}.` : `Error enviando email de prueba: ${result.error}`,
      !result.success
    );
  }, 'email.manage'));

  app.post('/admin/email-configs/:id/default', requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    updateEmailConfig(id, { isDefault: true });
    audit(c, 'set_default', 'email_config', id, 'Configuración email marcada como default');
    return redirectWithMessage(c, '/admin/email-configs', 'Configuración marcada como default.');
  }, 'email.manage'));

  // Composer API
  app.get('/admin/api/drafts/:id/email/preview', requireAuth(async (c: any, user: any) => {
    const draftId = parseInt(c.req.param('id'));
    const draft = getDraftById(draftId, tenantScope(c));
    if (!draft) return c.json({ error: 'Borrador no encontrado' }, 404);

    const subject = String(c.req.query('subject') || draft.title);
    const variantsParam = String(c.req.query('variants') || '');
    const variants = variantsParam
      .split('\n')
      .map(v => v.trim())
      .filter(Boolean);

    const html = draft.content_html || markdownToHtml(draft.content || '');
    return c.json({
      success: true,
      subject,
      variants,
      html,
      text: draft.content,
    });
  }, 'email.view'));

  app.post('/admin/api/drafts/:id/email/test', requireAuth(async (c: any, user: any) => {
    const draftId = parseInt(c.req.param('id'));
    const draft = getDraftById(draftId, tenantScope(c));
    if (!draft) return c.json({ error: 'Borrador no encontrado' }, 404);

    const body = await c.req.parseBody();
    const configId = parseInt(String(body.config_id || '0'));
    const to = String(body.to || '').trim();
    const subject = String(body.subject || draft.title);

    // Fall back to the first enabled configuration when no explicit config is chosen.
    const config = getEmailConfigById(configId) || getAllEmailConfigs().find(c => c.enabled);
    if (!config) return c.json({ error: 'No hay configuración de email activa' }, 400);

    const html = draft.content_html || markdownToHtml(draft.content || '');
    const result = await sendTestEmail(config, to, { subject, html });
    audit(c, 'test', 'email_campaign', draftId, result.success ? 'Test OK' : `Error: ${result.error}`);
    return c.json({
      success: result.success,
      provider: config.provider,
      to,
      subject,
      error: result.error,
    });
  }, 'email.send'));

  app.post('/admin/api/drafts/:id/email/schedule', requireAuth(async (c: any, user: any) => {
    const draftId = parseInt(c.req.param('id'));
    const draft = getDraftById(draftId, tenantScope(c));
    if (!draft) return c.json({ error: 'Borrador no encontrado' }, 404);

    const body = await c.req.parseBody();
    const configId = parseInt(String(body.config_id || '0'));
    const subject = String(body.subject || draft.title);
    const variantsText = String(body.subject_variants || '');
    const audienceText = String(body.audience || '');
    const scheduledAt = String(body.scheduled_at || '').trim();
    const sendNow = body.send_now === '1' || body.send_now === 'true';
    // A scheduled campaign needs a parseable date, or it would sit in 'scheduled' forever.
    if (!sendNow && (!scheduledAt || Number.isNaN(Date.parse(scheduledAt)))) {
      return c.json({ error: 'scheduled_at inválido: indicá una fecha/hora válida o send_now=1' }, 400);
    }

    // Fall back to the first enabled configuration when no explicit config is chosen.
    const config = getEmailConfigById(configId) || getAllEmailConfigs().find(c => c.enabled);
    if (!config) return c.json({ error: 'No hay configuración de email activa' }, 400);

    const audience = parseAudienceText(audienceText);
    if (audience.length === 0) return c.json({ error: 'La audiencia está vacía o no contiene emails válidos' }, 400);

    const variants = variantsText
      .split('\n')
      .map(v => v.trim())
      .filter(Boolean);

    const campaign = createEmailCampaign({
      draftId,
      subject,
      subjectVariants: variants,
      audience,
      providerId: config.id,
      status: sendNow ? 'draft' : 'scheduled',
      scheduledAt: sendNow ? null : scheduledAt || null,
    });

    // Send immediately when requested; otherwise persist as a scheduled campaign.
    if (sendNow) {
      const result = await sendCampaign(campaign);
      audit(c, 'send', 'email_campaign', campaign.id, result.success ? 'Enviado' : `Error: ${result.error}`);
      return c.json({
        success: result.success,
        campaignId: campaign.id,
        provider: config.provider,
        recipients: audience.length,
        error: result.error,
      });
    }

    const updated = await scheduleCampaign(campaign, scheduledAt);
    audit(c, 'schedule', 'email_campaign', campaign.id, `Programado para ${scheduledAt}`);
    return c.json({
      success: true,
      campaignId: updated.id,
      scheduledAt: updated.scheduled_at,
      recipients: audience.length,
    });
  }, 'email.send'));
}
