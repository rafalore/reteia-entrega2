/**
 * envialosimple-routes.ts - Reteia Mailing (white-label mailing module) routes
 *
 * Registers the /admin/settings/envialosimple UI and endpoints that let
 * administrators configure the mailing API key, run a connectivity test
 * against the account profile, manage contact lists and contacts, and
 * create/send/edit/delete campaigns with per-campaign reports. Also exposes
 * the public inbound webhook receiver POST /webhooks/mailing (token-gated,
 * zod-validated, idempotent by event id, audited). Secrets are persisted
 * encrypted and are write-only from the UI. User-facing strings use the
 * "Reteia Mailing" brand and never name the provider.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { timingSafeEqual } from 'node:crypto';
import type { Hono } from 'hono';
import { getAppSetting, setAppSetting, recordMailingWebhookEvent, getRecentMailingWebhookEvents } from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { audit, createAuditLog } from './rbac';
import { logger } from './logger';
import {
  envialoSimpleSettingsSchema,
  envialoSimpleListCreateSchema,
  envialoSimpleContactCreateSchema,
  envialoSimpleCampaignCreateSchema,
  envialoSimpleCampaignSendSchema,
  envialoSimpleCampaignStatusSchema,
  envialoSimpleIdsSchema,
  envialoSimpleListEditSchema,
  envialoSimpleContactEditSchema,
  envialoSimpleContactUnsubscribeSchema,
  envialoSimpleCampaignEditSchema,
  mailingWebhookSchema,
  parseFormBody,
} from './security';
import { envialoSimpleSettingsPage, envialoSimpleCampaignsPage } from './views';
import {
  getEnvialoSimpleConfig,
  testEnvialoSimpleConnection,
  getEnvialoSimpleLists,
  createList,
  editList,
  deleteLists,
  getListContacts,
  createContact,
  editContact,
  deleteContacts,
  unsubscribeContacts,
  subscribeContacts,
  getCampaigns,
  createCampaign,
  editCampaign,
  deleteCampaigns,
  setCampaignRunningState,
  sendCampaign,
  getCampaignStatus,
  getCampaignReport,
} from './envialosimple';

/**
 * redirectWithMessage - Redirect back to the Reteia Mailing settings page with a flash message.
 * @param c - Hono request context.
 * @param message - Human-readable message to display.
 * @param isError - Whether the message represents an error state.
 * @returns A 302 redirect response.
 */
function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/settings/envialosimple?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * redirectCampaignsWithMessage - Redirect back to the campaigns page with a flash message.
 * @param c - Hono request context.
 * @param message - Human-readable message to display.
 * @param isError - Whether the message represents an error state.
 * @returns A 302 redirect response.
 */
function redirectCampaignsWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/settings/envialosimple/campaigns?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * redirectListsWithMessage - Redirect back to the lists view with a flash message.
 * @param c - Hono request context.
 * @param message - Human-readable message to display.
 * @param isError - Whether the message represents an error state.
 * @returns A 302 redirect response.
 */
function redirectListsWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/settings/envialosimple/lists?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * redirectContactsWithMessage - Redirect back to a list's contacts view with a flash message.
 * @param c - Hono request context.
 * @param listId - Contact list whose contacts view should be reloaded.
 * @param message - Human-readable message to display.
 * @param isError - Whether the message represents an error state.
 * @returns A 302 redirect response.
 */
function redirectContactsWithMessage(c: any, listId: string, message: string, isError = false) {
  return c.redirect(`/admin/settings/envialosimple/lists/${encodeURIComponent(listId)}/contacts?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * getMailingWebhookSecret - Load the inbound webhook token (write-only setting).
 * Falls back to the MAILING_WEBHOOK_SECRET env var when no UI config exists.
 */
function getMailingWebhookSecret(): string {
  const raw = getAppSetting('mailing_webhook_secret');
  return raw ? (decryptSecret(raw) || raw) : (process.env.MAILING_WEBHOOK_SECRET || '');
}

/**
 * registerEnvialoSimpleRoutes - Wire Reteia Mailing routes into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and permissions.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 */
export function registerEnvialoSimpleRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  /**
   * renderCampaigns - Load campaigns + lists and render the campaigns page.
   * Both endpoints are live-verified; failures degrade into in-page alerts
   * and the create form stays available whenever the lists could be loaded.
   */
  const renderCampaigns = async (c: any, user: any, extras: Record<string, unknown> = {}, status = 200) => {
    const cfg = getEnvialoSimpleConfig();
    let campaignsResult: Awaited<ReturnType<typeof getCampaigns>> | undefined;
    let listsResult: Awaited<ReturnType<typeof getEnvialoSimpleLists>> | undefined;
    if (cfg.apiKey) {
      [campaignsResult, listsResult] = await Promise.all([
        getCampaigns(cfg.apiKey, Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1)),
        getEnvialoSimpleLists(cfg.apiKey, 1),
      ]);
    }
    return renderHtml(c, envialoSimpleCampaignsPage(user, { config: cfg, campaignsResult, listsResult, ...extras }), status);
  };

  app.get('/admin/settings/envialosimple', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, envialoSimpleSettingsPage(user, {
      config: getEnvialoSimpleConfig(),
      message,
      isError,
      webhook: { configured: Boolean(getMailingWebhookSecret()) },
      webhookEvents: getRecentMailingWebhookEvents(100),
    }));
  }, 'settings.view'));

  app.post('/admin/settings/envialosimple/save', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleSettingsSchema);
    if (!parsed.success) {
      return renderHtml(
        c,
        envialoSimpleSettingsPage(user, { config: getEnvialoSimpleConfig(), message: parsed.errors.join('; '), isError: true }),
        400,
      );
    }

    const data = parsed.data;
    setAppSetting('envialosimple_enabled', data.envialosimple_enabled ? 'true' : 'false');
    // Write-only secret: only overwrite the stored key when a new one is typed.
    if (data.envialosimple_api_key) {
      setAppSetting('envialosimple_api_key', encryptSecret(data.envialosimple_api_key) ?? '');
    }
    if (data.mailing_webhook_secret) {
      setAppSetting('mailing_webhook_secret', encryptSecret(data.mailing_webhook_secret) ?? '');
    }

    audit(c, 'update', 'envialosimple_settings', undefined, 'Configuración de Reteia Mailing actualizada');
    return redirectWithMessage(c, 'Configuración de Reteia Mailing guardada.');
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/test', requireAuth(async (c: any, user: any) => {
    const result = await testEnvialoSimpleConnection();
    return renderHtml(
      c,
      envialoSimpleSettingsPage(user, {
        config: getEnvialoSimpleConfig(),
        testResult: result,
        isError: !result.success,
      }),
      result.success ? 200 : 400,
    );
  }, 'settings.edit'));

  app.get('/admin/settings/envialosimple/lists', requireAuth(async (c: any, user: any) => {
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return renderHtml(
        c,
        envialoSimpleSettingsPage(user, {
          config: cfg,
          message: 'Configurá primero la API key para ver las listas de contactos.',
          isError: true,
        }),
        400,
      );
    }
    const page = Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1);
    const listsResult = await getEnvialoSimpleLists(cfg.apiKey, page);
    return renderHtml(
      c,
      envialoSimpleSettingsPage(user, { config: cfg, listsResult, listsPage: page }),
    );
  }, 'settings.view'));

  app.post('/admin/settings/envialosimple/lists/create', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleListCreateSchema);
    if (!parsed.success) {
      return redirectWithMessage(c, parsed.errors.join('; '), true);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return redirectListsWithMessage(c, 'Configurá primero la API key para crear listas.', true);
    }
    const result = await createList(cfg.apiKey, parsed.data.name);
    if (!result.success) {
      return redirectListsWithMessage(c, `No se pudo crear la lista: ${result.error || 'Error desconocido'}`, true);
    }
    audit(c, 'create', 'envialosimple_list', String(result.list?.id ?? ''), `Lista de mailing creada: ${parsed.data.name}`);
    return redirectListsWithMessage(c, `Lista «${parsed.data.name}» creada.`);
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/lists/edit', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleListEditSchema);
    if (!parsed.success) {
      return redirectListsWithMessage(c, parsed.errors.join('; '), true);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return redirectListsWithMessage(c, 'Configurá primero la API key para editar listas.', true);
    }
    const { id, name } = parsed.data;
    const result = await editList(cfg.apiKey, id, name);
    if (!result.success) {
      return redirectListsWithMessage(c, `No se pudo renombrar la lista: ${result.error || 'Error desconocido'}`, true);
    }
    audit(c, 'update', 'envialosimple_list', id, `Lista de mailing renombrada: ${name}`);
    return redirectListsWithMessage(c, `Lista renombrada a «${name}».`);
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/lists/delete', requireAuth(async (c: any, user: any) => {
    // Repeated checkbox fields (ids) need all:true or only the last value survives.
    const body = await c.req.parseBody({ all: true });
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleIdsSchema);
    if (!parsed.success) {
      return redirectListsWithMessage(c, parsed.errors.join('; '), true);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return redirectListsWithMessage(c, 'Configurá primero la API key para eliminar listas.', true);
    }
    const result = await deleteLists(cfg.apiKey, parsed.data.ids);
    if (!result.success) {
      return redirectListsWithMessage(c, `No se pudieron eliminar las listas: ${result.error || 'Error desconocido'}`, true);
    }
    audit(c, 'delete', 'envialosimple_list', parsed.data.ids.join(','), `Listas de mailing eliminadas (${result.deleted ?? parsed.data.ids.length})`);
    return redirectListsWithMessage(c, result.deleted ? `${result.deleted} lista(s) eliminada(s).` : 'Listas eliminadas.');
  }, 'settings.edit'));

  app.get('/admin/settings/envialosimple/lists/:id/contacts', requireAuth(async (c: any, user: any) => {
    const cfg = getEnvialoSimpleConfig();
    const listId = c.req.param('id');
    if (!cfg.apiKey) {
      return renderHtml(
        c,
        envialoSimpleSettingsPage(user, {
          config: cfg,
          message: 'Configurá primero la API key para ver los contactos.',
          isError: true,
        }),
        400,
      );
    }
    const page = Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1);
    const contactsResult = await getListContacts(cfg.apiKey, listId, page);
    return renderHtml(
      c,
      envialoSimpleSettingsPage(user, { config: cfg, contactsResult, contactsListId: listId, contactsPage: page }),
    );
  }, 'settings.view'));

  app.post('/admin/settings/envialosimple/contacts/create', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleContactCreateSchema);
    if (!parsed.success) {
      return redirectWithMessage(c, parsed.errors.join('; '), true);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return redirectListsWithMessage(c, 'Configurá primero la API key para crear contactos.', true);
    }
    const { email, listId } = parsed.data;
    const created = await createContact(cfg.apiKey, email);
    if (!created.success) {
      return redirectListsWithMessage(c, `No se pudo crear el contacto: ${created.error || 'Error desconocido'}`, true);
    }
    if (listId) {
      const subscribed = await subscribeContacts(cfg.apiKey, [String(created.contact?.id ?? '')], listId);
      if (!subscribed.success) {
        audit(c, 'create', 'envialosimple_contact', String(created.contact?.id ?? ''), `Contacto creado (sin suscripción): ${email}`);
        return redirectListsWithMessage(c, `Contacto «${email}» creado, pero no se pudo suscribir a la lista: ${subscribed.error || 'Error desconocido'}`, true);
      }
      audit(c, 'create', 'envialosimple_contact', String(created.contact?.id ?? ''), `Contacto creado y suscrito a lista ${listId}: ${email}`);
      return redirectListsWithMessage(c, `Contacto «${email}» creado y suscrito a la lista.`);
    }
    audit(c, 'create', 'envialosimple_contact', String(created.contact?.id ?? ''), `Contacto creado: ${email}`);
    return redirectListsWithMessage(c, `Contacto «${email}» creado.`);
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/contacts/edit', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleContactEditSchema);
    if (!parsed.success) {
      return redirectListsWithMessage(c, parsed.errors.join('; '), true);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return redirectListsWithMessage(c, 'Configurá primero la API key para editar contactos.', true);
    }
    const { id, email, name, lastName } = parsed.data;
    const result = await editContact(cfg.apiKey, id, { email, name, lastName });
    if (!result.success) {
      return redirectListsWithMessage(c, `No se pudo editar el contacto: ${result.error || 'Error desconocido'}`, true);
    }
    audit(c, 'update', 'envialosimple_contact', id, `Contacto de mailing editado: ${email || name || id}`);
    return redirectListsWithMessage(c, 'Contacto actualizado.');
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/contacts/delete', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody({ all: true });
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleIdsSchema);
    if (!parsed.success) {
      return redirectListsWithMessage(c, parsed.errors.join('; '), true);
    }
    const listId = String((body as Record<string, unknown>).listId || '');
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return redirectListsWithMessage(c, 'Configurá primero la API key para eliminar contactos.', true);
    }
    const result = await deleteContacts(cfg.apiKey, parsed.data.ids);
    if (!result.success) {
      const msg = `No se pudieron eliminar los contactos: ${result.error || 'Error desconocido'}`;
      if (listId) return redirectContactsWithMessage(c, listId, msg, true);
      return redirectListsWithMessage(c, msg, true);
    }
    audit(c, 'delete', 'envialosimple_contact', parsed.data.ids.join(','), `Contactos de mailing eliminados (${parsed.data.ids.length})`);
    if (listId) return redirectContactsWithMessage(c, listId, 'Contacto(s) eliminado(s).');
    return redirectListsWithMessage(c, 'Contacto(s) eliminado(s).');
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/contacts/unsubscribe', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody({ all: true });
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleContactUnsubscribeSchema);
    if (!parsed.success) {
      return redirectListsWithMessage(c, parsed.errors.join('; '), true);
    }
    const { contactsIds, listId } = parsed.data;
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return redirectListsWithMessage(c, 'Configurá primero la API key para dar de baja contactos.', true);
    }
    const result = await unsubscribeContacts(cfg.apiKey, contactsIds, listId);
    if (!result.success) {
      return redirectContactsWithMessage(c, listId, `No se pudo dar de baja: ${result.error || 'Error desconocido'}`, true);
    }
    audit(c, 'update', 'envialosimple_contact', contactsIds.join(','), `Contactos dados de baja de la lista ${listId} (${contactsIds.length})`);
    return redirectContactsWithMessage(c, listId, 'Contacto(s) dado(s) de baja de la lista.');
  }, 'settings.edit'));

  app.get('/admin/settings/envialosimple/campaigns', requireAuth(async (c: any, user: any) => {
    return renderCampaigns(c, user, {
      message: c.req.query('message') || undefined,
      isError: c.req.query('error') === '1',
    });
  }, 'settings.view'));

  app.post('/admin/settings/envialosimple/campaigns/create', requireAuth(async (c: any, user: any) => {
    // Repeated checkbox fields (mailListsIds) need all:true or only the last value survives.
    const body = await c.req.parseBody({ all: true });
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleCampaignCreateSchema);
    if (!parsed.success) {
      return renderCampaigns(c, user, { message: parsed.errors.join('; '), isError: true }, 422);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return renderCampaigns(c, user, { message: 'Configurá primero la API key para crear campañas.', isError: true }, 400);
    }
    const result = await createCampaign(cfg.apiKey, parsed.data);
    if (!result.success) {
      return renderCampaigns(c, user, { message: `No se pudo crear la campaña: ${result.error || 'Error desconocido'}`, isError: true }, 400);
    }
    audit(c, 'create', 'envialosimple_campaign', String(result.id ?? ''), `Campaña de mailing creada: ${parsed.data.name}`);
    return redirectCampaignsWithMessage(c, `Campaña «${parsed.data.name}» creada.`);
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/campaigns/send', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleCampaignSendSchema);
    if (!parsed.success) {
      return renderCampaigns(c, user, { message: parsed.errors.join('; '), isError: true }, 422);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return renderCampaigns(c, user, { message: 'Configurá primero la API key para enviar campañas.', isError: true }, 400);
    }
    const { id, mode, sendDate } = parsed.data;
    // The provider expects "YYYY-MM-DD HH:mm:ss"; datetime-local gives "YYYY-MM-DDTHH:mm".
    let apiSendDate = sendDate || undefined;
    if (apiSendDate) {
      apiSendDate = apiSendDate.replace('T', ' ');
      if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(apiSendDate)) {
        apiSendDate = `${apiSendDate}:00`;
      }
    }
    const result = await sendCampaign(cfg.apiKey, { id, sendNow: mode === 'now', sendDate: apiSendDate });
    if (!result.success) {
      audit(c, 'update', 'envialosimple_campaign', id, `Envío de campaña fallido (${mode})`);
      return renderCampaigns(c, user, { message: `No se pudo enviar la campaña: ${result.error || 'Error desconocido'}`, isError: true }, 400);
    }
    audit(c, 'update', 'envialosimple_campaign', id, mode === 'now' ? 'Campaña enviada ahora' : `Campaña programada para ${sendDate}`);
    return renderCampaigns(c, user, {
      message: mode === 'now' ? 'Campaña enviada.' : `Campaña programada para el ${sendDate}.`,
    });
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/campaigns/status', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleCampaignStatusSchema);
    if (!parsed.success) {
      return renderCampaigns(c, user, { message: parsed.errors.join('; '), isError: true }, 422);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return renderCampaigns(c, user, { message: 'Configurá primero la API key para consultar el estado.', isError: true }, 400);
    }
    const statusResult = await getCampaignStatus(cfg.apiKey, parsed.data.id);
    return renderCampaigns(c, user, { statusResult }, statusResult.success ? 200 : 400);
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/campaigns/edit', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody({ all: true });
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleCampaignEditSchema);
    if (!parsed.success) {
      return renderCampaigns(c, user, { message: parsed.errors.join('; '), isError: true, editId: (body as Record<string, unknown>).id }, 422);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return renderCampaigns(c, user, { message: 'Configurá primero la API key para editar campañas.', isError: true }, 400);
    }
    const { id, ...input } = parsed.data;
    const result = await editCampaign(cfg.apiKey, { ...input, id });
    if (!result.success) {
      return renderCampaigns(c, user, { message: `No se pudo editar la campaña: ${result.error || 'Error desconocido'}`, isError: true, editId: id }, 400);
    }
    audit(c, 'update', 'envialosimple_campaign', id, `Campaña de mailing editada: ${input.name}`);
    return redirectCampaignsWithMessage(c, `Campaña «${input.name}» actualizada.`);
  }, 'settings.edit'));

  app.post('/admin/settings/envialosimple/campaigns/delete', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody({ all: true });
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleIdsSchema);
    if (!parsed.success) {
      return renderCampaigns(c, user, { message: parsed.errors.join('; '), isError: true }, 422);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return renderCampaigns(c, user, { message: 'Configurá primero la API key para eliminar campañas.', isError: true }, 400);
    }
    const result = await deleteCampaigns(cfg.apiKey, parsed.data.ids);
    if (!result.success) {
      return renderCampaigns(c, user, { message: `No se pudieron eliminar las campañas: ${result.error || 'Error desconocido'}`, isError: true }, 400);
    }
    audit(c, 'delete', 'envialosimple_campaign', parsed.data.ids.join(','), `Campañas de mailing eliminadas (${parsed.data.ids.length})`);
    return redirectCampaignsWithMessage(c, 'Campaña(s) eliminada(s).');
  }, 'settings.edit'));

  for (const action of ['pause', 'resume', 'stop'] as const) {
    app.post(`/admin/settings/envialosimple/campaigns/${action}`, requireAuth(async (c: any, user: any) => {
      const body = await c.req.parseBody();
      const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleCampaignStatusSchema);
      if (!parsed.success) {
        return renderCampaigns(c, user, { message: parsed.errors.join('; '), isError: true }, 422);
      }
      const cfg = getEnvialoSimpleConfig();
      if (!cfg.apiKey) {
        return renderCampaigns(c, user, { message: 'Configurá primero la API key para gestionar campañas.', isError: true }, 400);
      }
      const { id } = parsed.data;
      const result = await setCampaignRunningState(cfg.apiKey, id, action);
      if (!result.success) {
        audit(c, 'update', 'envialosimple_campaign', id, `Acción ${action} fallida en campaña`);
        return renderCampaigns(c, user, { message: `No se pudo ${action === 'pause' ? 'pausar' : action === 'resume' ? 'reanudar' : 'detener'} la campaña: ${result.error || 'Error desconocido'}`, isError: true }, 400);
      }
      audit(c, 'update', 'envialosimple_campaign', id, `Campaña ${action === 'pause' ? 'pausada' : action === 'resume' ? 'reanudada' : 'detenida'}`);
      return redirectCampaignsWithMessage(c, action === 'pause' ? 'Campaña pausada.' : action === 'resume' ? 'Campaña reanudada.' : 'Campaña detenida: quedó como borrador y puede editarse.');
    }, 'settings.edit'));
  }

  app.post('/admin/settings/envialosimple/campaigns/report', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, envialoSimpleCampaignStatusSchema);
    if (!parsed.success) {
      return renderCampaigns(c, user, { message: parsed.errors.join('; '), isError: true }, 422);
    }
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return renderCampaigns(c, user, { message: 'Configurá primero la API key para ver reportes.', isError: true }, 400);
    }
    const { id } = parsed.data;
    const reportResult = await getCampaignReport(cfg.apiKey, id);
    return renderCampaigns(c, user, { reportResult }, reportResult.success ? 200 : 400);
  }, 'settings.view'));

  // Receptor entrante de eventos de mailing (CW-166). Vive fuera de la auth de
  // sesión: la autenticación es el token (query ?token= o header X-Mailing-Token),
  // con comparación timing-safe. El endpoint queda también bajo el rate limit
  // global que aplica a todas las rutas del app. Idempotencia durable por
  // event_id (INSERT OR IGNORE): un reenvío del proveedor se confirma con 200
  // pero no duplica registro ni auditoría.
  app.post('/webhooks/mailing', async (c) => {
    try {
      const secret = getMailingWebhookSecret();
      if (!secret) {
        return c.json({ ok: false, error: 'Webhook not configured' }, 501);
      }
      const given = c.req.query('token') || c.req.header('X-Mailing-Token') || '';
      const tokenOk =
        given.length === secret.length &&
        timingSafeEqual(Buffer.from(given), Buffer.from(secret));
      if (!tokenOk) {
        return c.json({ ok: false, error: 'No autorizado.' }, 401);
      }
      let payload: unknown;
      try {
        payload = await c.req.json();
      } catch {
        return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
      }
      const parsed = mailingWebhookSchema.safeParse(payload);
      if (!parsed.success) {
        return c.json({ ok: false, error: 'Payload inválido' }, 422);
      }
      const event = parsed.data;
      const stored = recordMailingWebhookEvent({
        eventId: event.id,
        type: event.type,
        email: event.email ?? null,
        campaignId: event.campaign_id != null ? String(event.campaign_id) : null,
        campaignName: event.campaign_name ?? null,
        reason: event.reason ?? null,
        tsEvent: event.ts_event,
        rawJson: JSON.stringify(payload),
      });
      if (!stored) {
        return c.json({ ok: true, duplicated: true });
      }
      const ip = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
      createAuditLog({
        user_id: null,
        username: null,
        action: 'receive',
        resource: 'mailing_webhook',
        resource_id: event.id,
        details: `Evento de mailing ${event.type}${event.email ? ` de ${event.email}` : ''}${event.campaign_name ? ` (${event.campaign_name})` : ''}`,
        ip_address: ip,
      });
      return c.json({ ok: true });
    } catch (err: any) {
      logger.error('[webhooks/mailing]', err?.message || String(err));
      return c.json({ ok: false, error: 'Internal error' }, 500);
    }
  });
}
