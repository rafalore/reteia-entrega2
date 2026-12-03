import { assertAgentEnabled } from './agent-killswitch';
/**
 * envialosimple.ts - EnvialoSimple (esmsv) API v4 client and configuration.
 *
 * Loads the EnvialoSimple API key from app_settings (encrypted, write-only in
 * the UI) falling back to the ENVIALOSIMPLE_API_KEY env var, and exposes a
 * small fetch-based client for the API v4 endpoints used by the panel
 * (administrator profile, contact lists and contacts, campaigns, templates
 * and segments). The
 * legacy v3 API is deprecated and intentionally not supported.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getAppSetting } from './db';
import { decryptSecret } from './crypto';
import { config } from './config';
import { logger } from './logger';

export const ENVIALOSIMPLE_BASE_URL = 'https://api.esmsv.com/v1';
const REQUEST_TIMEOUT_MS = 10000;

export interface EnvialoSimpleConfig {
  enabled: boolean;
  apiKey: string;
}

export interface EnvialoSimpleProfile {
  id: number | string;
  name: string;
  username: string;
  email: string;
  subscriptionType?: string;
}

export interface EnvialoSimpleContactList {
  id: number | string;
  name: string;
  count: number;
  lastSend?: string | null;
}

/**
 * Load the current EnvialoSimple configuration.
 * Falls back to the ENVIALOSIMPLE_API_KEY env var when no UI config exists.
 */
export function getEnvialoSimpleConfig(): EnvialoSimpleConfig {
  const rawKey = getAppSetting('envialosimple_api_key');
  const apiKey = rawKey
    ? (decryptSecret(rawKey) || rawKey)
    : (config.notifications.envialoSimpleApiKey || '');
  const enabledRaw = getAppSetting('envialosimple_enabled');
  return {
    enabled: enabledRaw === 'true' || enabledRaw === '1',
    apiKey,
  };
}

interface EnvialoSimpleEnvelope {
  status?: string;
  code?: number | string;
  data?: any;
  message?: string;
  canSend?: boolean;
  errors?: unknown[];
  warnings?: unknown[];
}

/**
 * Result of an EnvialoSimple API call. Error strings are generic and never
 * include the API key. `envelope` exposes the raw {status, code, data, ...}
 * body for endpoints whose relevant fields live at the envelope top level
 * (e.g. campaign/checkstatus).
 */
export interface EnvialoSimpleResult<T> {
  success: boolean;
  data?: T;
  envelope?: EnvialoSimpleEnvelope;
  error?: string;
}

/**
 * envialoSimpleRequest - Low-level wrapper around fetch for the EnvialoSimple API.
 *
 * Sends form-urlencoded POST bodies with the raw API key in the Authorization
 * header (no "Bearer" prefix) and unwraps the {status, code, data} envelope.
 */
async function envialoSimpleRequest<T>(
  apiKey: string,
  method: 'GET' | 'POST',
  path: string,
  params?: Record<string, string | number | string[]>,
): Promise<EnvialoSimpleResult<T>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const init: RequestInit = {
      method,
      headers: { Authorization: apiKey },
      signal: controller.signal,
    };
    let url = `${ENVIALOSIMPLE_BASE_URL}${path}`;
    const appendParam = (target: URLSearchParams, key: string, value: string | number | string[]) => {
      if (Array.isArray(value)) {
        for (const item of value) {
          target.append(`${key}[]`, String(item));
        }
      } else {
        target.append(key, String(value));
      }
    };
    if (method === 'POST') {
      const body = new URLSearchParams();
      for (const [key, value] of Object.entries(params || {})) {
        appendParam(body, key, value);
      }
      init.body = body;
    } else if (params) {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        appendParam(query, key, value);
      }
      url += `?${query.toString()}`;
    }

    const response = await fetch(url, init);
    const text = await response.text().catch(() => '');
    let envelope: EnvialoSimpleEnvelope = {};
    try {
      envelope = text ? JSON.parse(text) : {};
    } catch {
      // Non-JSON body: fall through to the status-code based handling below.
    }

    if (response.ok && envelope.status !== 'error') {
      return { success: true, data: envelope.data as T, envelope };
    }

    const code = envelope.code !== undefined ? ` (code ${envelope.code})` : '';
    const detail = envelope.message ? `: ${String(envelope.message).slice(0, 160)}` : '';
    logger.warn(`[envialosimple] ${method} ${path} failed: HTTP ${response.status}${code}${detail}`);
    return { success: false, error: `HTTP ${response.status}${code}` };
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? 'timeout' : (err?.message || String(err));
    logger.warn(`[envialosimple] ${method} ${path} exception: ${reason}`);
    return { success: false, error: err?.name === 'AbortError' ? 'Request timed out' : 'Network error contacting the mailing service' };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * testEnvialoSimpleConnection - Cheap connectivity check against the API.
 *
 * Calls GET /v1/administrator/profile and returns the account profile on
 * success. Accepts an explicit API key (used by the email-channel wizard,
 * which probes the key typed before it is persisted); when omitted, falls
 * back to the stored configuration.
 */
export async function testEnvialoSimpleConnection(apiKey?: string): Promise<{ success: boolean; profile?: EnvialoSimpleProfile; error?: string }> {
  const key = apiKey !== undefined ? apiKey.trim() : getEnvialoSimpleConfig().apiKey;
  if (!key) {
    return { success: false, error: 'La API key de mailing no está configurada.' };
  }
  const result = await envialoSimpleRequest<any>(key, 'GET', '/administrator/profile');
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const subscription = data.subscription || {};
  return {
    success: true,
    profile: {
      id: data.id ?? '',
      name: data.name ?? '',
      username: data.username ?? '',
      email: data.email ?? '',
      subscriptionType: subscription.Type ?? subscription.type ?? '',
    },
  };
}

/**
 * getEnvialoSimpleLists - Fetch one page of contact lists.
 *
 * Calls POST /v1/listscontacts/getall (paginated, limit 100 per page).
 */
export async function getEnvialoSimpleLists(
  apiKey: string,
  page: number,
): Promise<{ success: boolean; lists?: EnvialoSimpleContactList[]; error?: string; totalPages?: number }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/listscontacts/getall', {
    name: '',
    limit: 100,
    page,
    orderBy: 'name',
    order: 'asc',
  });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const rawLists = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
  const lists: EnvialoSimpleContactList[] = rawLists.map((l: any) => ({
    id: l.id ?? '',
    name: l.name ?? '',
    count: Number(l.count ?? 0),
    lastSend: l.lastSend ?? null,
  }));
  const totalPages = Number(data?.pages ?? data?.totalPages ?? 0) || undefined;
  return { success: true, lists, totalPages };
}

export interface EnvialoSimpleContact {
  id: number | string;
  email: string;
  name?: string;
  subscribedAt?: string | null;
}

export interface EnvialoSimpleCampaign {
  id: number | string;
  name: string;
  status?: string;
  created?: string | null;
  recipientsCount?: number;
  scheduleSendDate?: string | null;
}

/**
 * createContact - Create a contact (only the email is required).
 *
 * Calls POST /v1/contacts/create.
 */
export async function createContact(
  apiKey: string,
  email: string,
): Promise<{ success: boolean; contact?: EnvialoSimpleContact; error?: string }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/contacts/create', { email });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const raw = data?.contact && typeof data.contact === 'object' ? data.contact : data;
  return {
    success: true,
    contact: {
      id: raw?.id ?? '',
      email: raw?.email ?? email,
      name: raw?.name ?? '',
    },
  };
}

const SUBSCRIBE_MAX_IDS = 100;

/**
 * subscribeContacts - Subscribe up to 100 contact ids to a list.
 *
 * Calls POST /v1/contacts/suscribe (the provider spells it "suscribe").
 * The route layer must chunk or reject larger batches.
 */
export async function subscribeContacts(
  apiKey: string,
  contactsIds: string[],
  listId: string,
): Promise<{ success: boolean; error?: string }> {
  if (contactsIds.length === 0) {
    return { success: false, error: 'No hay contactos para suscribir.' };
  }
  if (contactsIds.length > SUBSCRIBE_MAX_IDS) {
    return { success: false, error: `Se pueden suscribir hasta ${SUBSCRIBE_MAX_IDS} contactos por llamada.` };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/contacts/suscribe', {
    contactsIds,
    listId,
  });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

/**
 * createList - Create a contact list.
 *
 * Calls POST /v1/listscontacts/create (live-verified).
 */
export async function createList(
  apiKey: string,
  name: string,
): Promise<{ success: boolean; list?: EnvialoSimpleContactList; error?: string }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/listscontacts/create', { name });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const raw = data?.list && typeof data.list === 'object' ? data.list : data;
  return {
    success: true,
    list: {
      id: raw?.id ?? '',
      name: raw?.name ?? name,
      count: Number(raw?.count ?? 0),
      lastSend: raw?.lastSend ?? null,
    },
  };
}

/**
 * getListContacts - Fetch one page of contacts of a list.
 *
 * Calls POST /v1/contacts/getall (live-verified) with form fields listId,
 * limit (max 100) and page. The response is Laravel-style pagination:
 * {status:"ok", data:{current_page, data:[...], last_page}} where each row
 * has id, email, created, lastSend and suscriptions. An optional email
 * filter (live-verified) narrows the page to matching addresses.
 */
export async function getListContacts(
  apiKey: string,
  listId: string,
  page: number,
  email?: string,
): Promise<{ success: boolean; contacts?: EnvialoSimpleContact[]; error?: string; totalPages?: number }> {
  const params: Record<string, string | number> = {
    listId,
    limit: 100,
    page,
  };
  if (email) params.email = email;
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/contacts/getall', params);
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const rawContacts = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
  const contacts: EnvialoSimpleContact[] = rawContacts.map((c: any) => ({
    id: c?.id ?? '',
    email: c?.email ?? c?.mail ?? '',
    name: c?.name ?? '',
    subscribedAt: c?.created ?? c?.subscribedAt ?? c?.date ?? null,
  }));
  const totalPages = Number(data?.last_page ?? data?.pages ?? data?.totalPages ?? 0) || undefined;
  return { success: true, contacts, totalPages };
}

/**
 * getCampaigns - Fetch one page of campaigns.
 *
 * Calls POST /v1/campaign/getAll (live-verified, capital A) with form fields
 * limit and page. Rows carry id, name, type, created, type_send,
 * recipients_count, schedule_send_date, status, start_date and finish_date;
 * totalPages comes from the Laravel-style data.last_page field.
 */
export async function getCampaigns(
  apiKey: string,
  page: number,
): Promise<{ success: boolean; campaigns?: EnvialoSimpleCampaign[]; error?: string; totalPages?: number }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/campaign/getAll', {
    limit: 100,
    page,
  });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const rawCampaigns = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
  const campaigns: EnvialoSimpleCampaign[] = rawCampaigns.map((c: any) => ({
    id: c?.id ?? '',
    name: c?.name ?? '',
    status: c?.status ?? '',
    created: c?.created ?? null,
    recipientsCount: Number(c?.recipients_count ?? 0),
    scheduleSendDate: c?.schedule_send_date ?? null,
  }));
  const totalPages = Number(data?.last_page ?? data?.pages ?? data?.totalPages ?? 0) || undefined;
  return { success: true, campaigns, totalPages };
}

export interface EnvialoSimpleCampaignCreateInput {
  name: string;
  subject: string;
  previewText?: string;
  fromAlias?: string;
  fromEmail?: string;
  replyEmail?: string;
  mailListsIds: string[];
  content: string;
  trackLinkClicks: boolean;
}

/**
 * createCampaign - Create a campaign draft.
 *
 * Calls POST /v1/campaign/create (live-verified) with a flat form: name,
 * subject, optional previewText/fromAlias/fromEmail/replyEmail, the HTML
 * content, mailListsIds[] and trackLinkClicks as 1/0. No schedule/sendDate
 * is sent at create time; scheduling happens on the send endpoint.
 */
export async function createCampaign(
  apiKey: string,
  input: EnvialoSimpleCampaignCreateInput,
): Promise<{ success: boolean; id?: number | string; error?: string }> {
  const params: Record<string, string | number | string[]> = {
    name: input.name,
    subject: input.subject,
    content: input.content,
    mailListsIds: input.mailListsIds,
    trackLinkClicks: input.trackLinkClicks ? '1' : '0',
  };
  // Optional fields are only sent when non-empty.
  if (input.previewText) params.previewText = input.previewText;
  if (input.fromAlias) params.fromAlias = input.fromAlias;
  if (input.fromEmail) params.fromEmail = input.fromEmail;
  if (input.replyEmail) params.replyEmail = input.replyEmail;
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/campaign/create', params);
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  return { success: true, id: data?.id ?? data?.campaign?.id ?? '' };
}

/**
 * sendCampaign - Send a campaign immediately or schedule it.
 *
 * Calls POST /v1/campaign/send.
 */
export async function sendCampaign(
  apiKey: string,
  input: { id: string; sendNow: boolean; sendDate?: string },
): Promise<{ success: boolean; error?: string }> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  const params: Record<string, string | number | string[]> = {
    id: input.id,
    sendNow: input.sendNow ? '1' : '0',
  };
  if (!input.sendNow && input.sendDate) {
    params.sendDate = input.sendDate;
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/campaign/send', params);
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

/**
 * Known campaign-checkstatus error codes mapped to friendly Spanish hints.
 * Unknown codes are returned verbatim (they never contain the API key).
 */
const CAMPAIGN_STATUS_HINTS: Record<string, string> = {
  'errorMsg_campaignIntegrityFail-schedule': 'La campaña no tiene fecha de envío: usá «Enviar ahora» o programá una fecha.',
  errorMsg_senderDomainNotAuthenticated: 'El dominio del remitente no está autenticado (SPF/DKIM): los envíos pueden caer en spam. Configurá los registros DNS del dominio.',
  errorMsg_senderDomainNotVerified: 'El dominio del remitente no está verificado. Verificá el dominio antes de enviar.',
  errorMsg_noContactsInMailLists: 'Una de las listas no tiene contactos.',
  errorMsg_noListNoSegmentSelected: 'No seleccionaste ninguna lista de destinatarios.',
  errorMsg_noRecipients: 'La campaña no tiene destinatarios: las listas seleccionadas no tienen contactos suscriptos.',
  errorMsg_noContent: 'La campaña no tiene contenido. Editá el HTML del email antes de enviar.',
  errorMsg_noSubject: 'La campaña no tiene asunto. Completá el asunto antes de enviar.',
  errorMsg_accountBlocked: 'La cuenta de envío está bloqueada o suspendida. Contactá al equipo de Reteia.',
  errorMsg_dailyQuotaExceeded: 'Se alcanzó la cuota diaria de envíos. Programá el envío para mañana o consultá por mayor capacidad.',
  errorMsg_campaignNotFound: 'No se encontró la campaña en el servicio.',
  errorMsg_campaignPaused: 'La campaña está pausada.',
  errorMsg_campaignSending: 'La campaña se está enviando: esperá a que termine.',
  errorMsg_campaignCompleted: 'La campaña ya fue enviada.',
};

/**
 * friendlyCampaignError - Map a raw checkstatus error code to a Spanish hint.
 */
export function friendlyCampaignError(code: string): string {
  return CAMPAIGN_STATUS_HINTS[code] || code;
}

/**
 * getCampaignStatus - Check whether a campaign can be sent.
 *
 * Calls POST /v1/campaign/checkstatus (live-verified). The relevant fields
 * live at the envelope top level: {status, canSend, errors[], warnings[]}.
 * senderDomainNotAuthenticated arrives as a warning (non-blocking). Falls
 * back to the data payload for older shapes.
 */
export async function getCampaignStatus(
  apiKey: string,
  id: string,
): Promise<{ success: boolean; canSend?: boolean; errors?: string[]; warnings?: string[]; error?: string }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/campaign/checkstatus', { id });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const env = result.envelope || {};
  const data = result.data || {};
  const readList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const rawErrors = readList(env.errors ?? data?.errors ?? data?.errorMsgs);
  const rawWarnings = readList(env.warnings ?? data?.warnings);
  return {
    success: true,
    canSend: Boolean(env.canSend ?? data?.canSend ?? data?.can_send ?? true),
    errors: rawErrors.map((e: any) => friendlyCampaignError(String(e?.errorMsg ?? e?.code ?? e))),
    warnings: rawWarnings.map((e: any) => friendlyCampaignError(String(e?.errorMsg ?? e?.code ?? e))),
  };
}

/**
 * deleteLists - Delete one or more contact lists.
 *
 * Calls POST /v1/listscontacts/delete (live-verified) with ids[]. The response
 * data.mailListsDeleted carries the number of deleted lists when present.
 */
export async function deleteLists(
  apiKey: string,
  ids: string[],
): Promise<{ success: boolean; deleted?: number; error?: string }> {
  if (ids.length === 0) {
    return { success: false, error: 'No hay listas para eliminar.' };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/listscontacts/delete', { ids });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const deleted = Number(result.data?.mailListsDeleted ?? 0);
  return { success: true, deleted: Number.isFinite(deleted) ? deleted : undefined };
}

/**
 * editList - Rename a contact list.
 *
 * Calls POST /v1/listscontacts/edit (live-verified) with id and name. The
 * provider rejects names with special characters; the route layer validates.
 */
export async function editList(
  apiKey: string,
  id: string,
  name: string,
): Promise<{ success: boolean; error?: string }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/listscontacts/edit', { id, name });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

/**
 * deleteContacts - Delete one or more contacts (global delete).
 *
 * Calls POST /v1/contacts/delete (live-verified) with contactsIds[].
 */
export async function deleteContacts(
  apiKey: string,
  contactsIds: string[],
): Promise<{ success: boolean; error?: string }> {
  if (contactsIds.length === 0) {
    return { success: false, error: 'No hay contactos para eliminar.' };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/contacts/delete', { contactsIds });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

/**
 * unsubscribeContacts - Unsubscribe contact ids from a single list.
 *
 * Calls POST /v1/contacts/unsuscribe (live-verified, the provider spells it
 * "unsuscribe") with contactsIds[] and listId. The contact itself is kept.
 */
export async function unsubscribeContacts(
  apiKey: string,
  contactsIds: string[],
  listId: string,
): Promise<{ success: boolean; error?: string }> {
  if (contactsIds.length === 0) {
    return { success: false, error: 'No hay contactos para dar de baja.' };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/contacts/unsuscribe', { contactsIds, listId });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

/**
 * editContact - Update optional fields of a contact.
 *
 * Calls POST /v1/contacts/edit (live-verified) with id plus whichever optional
 * fields (email, name, ...) are non-empty; empty fields are not sent.
 */
export async function editContact(
  apiKey: string,
  id: string,
  fields: { email?: string; name?: string; lastName?: string },
): Promise<{ success: boolean; error?: string }> {
  const params: Record<string, string> = { id };
  if (fields.email) params.email = fields.email;
  if (fields.name) params.name = fields.name;
  if (fields.lastName) params.lastName = fields.lastName;
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/contacts/edit', params);
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

const DELETE_CAMPAIGNS_MAX_IDS = 100;

/**
 * deleteCampaigns - Delete one or more campaigns.
 *
 * Calls POST /v1/campaign/delete (live-verified) with ids[] (a single id is
 * wrapped into an array). The provider accepts at most 100 ids per call.
 */
export async function deleteCampaigns(
  apiKey: string,
  ids: string[],
): Promise<{ success: boolean; error?: string }> {
  if (ids.length === 0) {
    return { success: false, error: 'No hay campañas para eliminar.' };
  }
  if (ids.length > DELETE_CAMPAIGNS_MAX_IDS) {
    return { success: false, error: `Se pueden eliminar hasta ${DELETE_CAMPAIGNS_MAX_IDS} campañas por llamada.` };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/campaign/delete', { ids });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

/**
 * setCampaignRunningState - Pause, resume or stop a campaign.
 *
 * Calls POST /v1/campaign/{pause|resume|stop} (live-verified) with id.
 */
export async function setCampaignRunningState(
  apiKey: string,
  id: string,
  action: 'pause' | 'resume' | 'stop',
): Promise<{ success: boolean; error?: string }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', `/campaign/${action}`, { id });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

/**
 * editCampaign - Edit a campaign draft (a stopped campaign goes back to Draft).
 *
 * Calls POST /v1/campaign/edit (live-verified) with the same flat fields as
 * /campaign/create plus id. Only Draft or Stopped campaigns can be edited;
 * optional sender fields are only sent when non-empty.
 */
export async function editCampaign(
  apiKey: string,
  input: EnvialoSimpleCampaignCreateInput & { id: string },
): Promise<{ success: boolean; error?: string }> {
  const params: Record<string, string | number | string[]> = {
    id: input.id,
    name: input.name,
    subject: input.subject,
    content: input.content,
    mailListsIds: input.mailListsIds,
    trackLinkClicks: input.trackLinkClicks ? '1' : '0',
  };
  if (input.previewText) params.previewText = input.previewText;
  if (input.fromAlias) params.fromAlias = input.fromAlias;
  if (input.fromEmail) params.fromEmail = input.fromEmail;
  if (input.replyEmail) params.replyEmail = input.replyEmail;
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/campaign/edit', params);
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

export interface EnvialoSimpleCampaignReport {
  campaign: { name: string; sendDate: string | null };
  delivery: {
    total: number;
    totalAudience: number;
    repeated: number;
    bounces: { hard: number; soft: number; total: number };
    pending: number;
    delivered: number;
  };
  performance: {
    reads: number;
    uniqueReads: number;
    clicks: number;
    uniqueClicks: number;
    unsubscriptions: { total: number };
    complaints: number;
    shared: number;
  };
}

/**
 * getCampaignReport - Fetch the delivery + performance report of a campaign.
 *
 * Calls GET /v1/report/campaign/:campaignId (live-verified). The payload is
 * data.campaign {name, sendDate}, data.delivery {total, totalAudience,
 * repeated, bounces {hard, soft, total}, pending, delivered} and
 * data.performance {reads, uniqueReads, clicks, uniqueClicks,
 * unsubscriptions {total}, complaints, shared}.
 */
export async function getCampaignReport(
  apiKey: string,
  campaignId: string,
): Promise<{ success: boolean; report?: EnvialoSimpleCampaignReport; error?: string }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'GET', `/report/campaign/${encodeURIComponent(campaignId)}`);
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const campaign = data.campaign || {};
  const delivery = data.delivery || {};
  const bounces = delivery.bounces || {};
  const performance = data.performance || {};
  const unsubscriptions = performance.unsubscriptions || {};
  return {
    success: true,
    report: {
      campaign: {
        name: String(campaign.name ?? ''),
        sendDate: campaign.sendDate != null ? String(campaign.sendDate) : null,
      },
      delivery: {
        total: Number(delivery.total ?? 0),
        totalAudience: Number(delivery.totalAudience ?? 0),
        repeated: Number(delivery.repeated ?? 0),
        bounces: {
          hard: Number(bounces.hard ?? 0),
          soft: Number(bounces.soft ?? 0),
          total: Number(bounces.total ?? 0),
        },
        pending: Number(delivery.pending ?? 0),
        delivered: Number(delivery.delivered ?? 0),
      },
      performance: {
        reads: Number(performance.reads ?? 0),
        uniqueReads: Number(performance.uniqueReads ?? 0),
        clicks: Number(performance.clicks ?? 0),
        uniqueClicks: Number(performance.uniqueClicks ?? 0),
        unsubscriptions: { total: Number(unsubscriptions.total ?? 0) },
        complaints: Number(performance.complaints ?? 0),
        shared: Number(performance.shared ?? 0),
      },
    },
  };
}

export interface EnvialoSimpleTemplate {
  id: number | string;
  name: string;
  creation?: string | null;
  thumbUrl?: string | null;
  tags?: string[];
}

/**
 * getTemplates - Fetch one page of email templates.
 *
 * Calls POST /v1/template/getAll (live-verified) with form fields limit
 * (max 100) and page. The response is Laravel-style pagination where each
 * row carries id, name, creation, thumbUrl and tags.
 */
export async function getTemplates(
  apiKey: string,
  page: number,
): Promise<{ success: boolean; templates?: EnvialoSimpleTemplate[]; error?: string; totalPages?: number }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/template/getAll', {
    limit: 100,
    page,
  });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const rawTemplates = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
  const templates: EnvialoSimpleTemplate[] = rawTemplates.map((t: any) => ({
    id: t?.id ?? '',
    name: t?.name ?? '',
    creation: t?.creation ?? null,
    thumbUrl: t?.thumbUrl ?? null,
    tags: Array.isArray(t?.tags) ? t.tags.map(String) : [],
  }));
  const totalPages = Number(data?.last_page ?? data?.pages ?? data?.totalPages ?? 0) || undefined;
  return { success: true, templates, totalPages };
}

export interface EnvialoSimpleSegment {
  id: number | string;
  name: string;
  count?: number;
}

/**
 * getSegments - Fetch one page of contact segments.
 *
 * Calls POST /v1/segments/getall (live-verified as an existing route, but
 * the account has no segments yet so the row shape is best-effort): the
 * response is Laravel-style pagination where each row should carry id,
 * name and count.
 */
export async function getSegments(
  apiKey: string,
  page: number,
): Promise<{ success: boolean; segments?: EnvialoSimpleSegment[]; error?: string; totalPages?: number }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/segments/getall', {
    limit: 100,
    page,
  });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const rawSegments = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
  const segments: EnvialoSimpleSegment[] = rawSegments.map((s: any) => ({
    id: s?.id ?? '',
    name: s?.name ?? '',
    count: s?.count !== undefined ? Number(s.count) : undefined,
  }));
  const totalPages = Number(data?.last_page ?? data?.pages ?? data?.totalPages ?? 0) || undefined;
  return { success: true, segments, totalPages };
}

/**
 * getCampaign - Fetch a single campaign by id.
 *
 * Calls GET /v1/campaign/get (route live-verified; the parameter contract
 * is not, the provider answers errorMsg_campaignNotFound for unknown ids).
 * The row shape is returned verbatim as data for the route layer to map.
 */
export async function getCampaign(
  apiKey: string,
  id: string,
): Promise<{ success: boolean; data?: any; error?: string }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'GET', '/campaign/get', { id });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true, data: result.data };
}

/**
 * getCampaignInfo - Fetch extended info of a single campaign by id.
 *
 * Calls GET /v1/campaign/getinfo (route live-verified; the parameter
 * contract is not). The payload is returned verbatim as data.
 */
export async function getCampaignInfo(
  apiKey: string,
  id: string,
): Promise<{ success: boolean; data?: any; error?: string }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'GET', '/campaign/getinfo', { id });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true, data: result.data };
}

/**
 * getContact - Fetch a single contact by id or email.
 *
 * Calls GET /v1/contacts/get (route live-verified; the parameter contract
 * is not, the provider answers errorMsg_contactNotFound for unknown
 * contacts). Exactly one of id or email must be provided.
 */
export async function getContact(
  apiKey: string,
  query: { id?: string; email?: string },
): Promise<{ success: boolean; data?: any; error?: string }> {
  const params: Record<string, string> = {};
  if (query.id) params.id = query.id;
  if (query.email) params.email = query.email;
  if (!query.id && !query.email) {
    return { success: false, error: 'Hay que indicar el id o el email del contacto.' };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'GET', '/contacts/get', params);
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true, data: result.data };
}

/**
 * searchContacts - Search contacts by free text.
 *
 * Calls GET /v1/contacts/search (route live-verified; the parameter
 * contract is not). Matches are returned verbatim as data (array when the
 * provider returns a list).
 */
export async function searchContacts(
  apiKey: string,
  search: string,
): Promise<{ success: boolean; data?: any; error?: string }> {
  if (!search.trim()) {
    return { success: false, error: 'Hay que indicar un texto para buscar contactos.' };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'GET', '/contacts/search', { search });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true, data: result.data };
}

/**
 * getContactsOfList - Fetch one page of contacts of a list (alternative route).
 *
 * Calls GET /v1/listscontacts/getcontacts (route live-verified; the
 * parameter contract is not, the provider answers
 * errorMsg_contactListNotFound for unknown lists). Prefer getListContacts
 * (POST /contacts/getall), which is fully live-verified; this route exists
 * as a fallback with the same pagination envelope.
 */
export async function getContactsOfList(
  apiKey: string,
  listId: string,
  page: number,
): Promise<{ success: boolean; contacts?: EnvialoSimpleContact[]; error?: string; totalPages?: number }> {
  const result = await envialoSimpleRequest<any>(apiKey, 'GET', '/listscontacts/getcontacts', {
    listId,
    limit: 100,
    page,
  });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  const rawContacts = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
  const contacts: EnvialoSimpleContact[] = rawContacts.map((c: any) => ({
    id: c?.id ?? '',
    email: c?.email ?? c?.mail ?? '',
    name: c?.name ?? '',
    subscribedAt: c?.created ?? c?.subscribedAt ?? c?.date ?? null,
  }));
  const totalPages = Number(data?.last_page ?? data?.pages ?? data?.totalPages ?? 0) || undefined;
  return { success: true, contacts, totalPages };
}

export interface EnvialoSimpleTemplateCreateInput {
  name: string;
  content: string;
  tags?: string[];
}

/**
 * createTemplate - Create an email template.
 *
 * Calls POST /v1/template/create (NOT live-verified: write endpoint, the
 * params follow the listscontacts/campaign conventions of the provider).
 * The created template id is returned when the envelope carries it.
 */
export async function createTemplate(
  apiKey: string,
  input: EnvialoSimpleTemplateCreateInput,
): Promise<{ success: boolean; id?: number | string; error?: string }> {
  const params: Record<string, string | number | string[]> = {
    name: input.name,
    content: input.content,
  };
  if (input.tags && input.tags.length > 0) params.tags = input.tags;
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/template/create', params);
  if (!result.success) {
    return { success: false, error: result.error };
  }
  const data = result.data || {};
  return { success: true, id: data?.id ?? data?.template?.id ?? '' };
}

/**
 * editTemplate - Edit an email template.
 *
 * Calls POST /v1/template/edit (NOT live-verified: write endpoint, the
 * params follow the provider conventions). Optional fields are only sent
 * when non-empty.
 */
export async function editTemplate(
  apiKey: string,
  input: EnvialoSimpleTemplateCreateInput & { id: string },
): Promise<{ success: boolean; error?: string }> {
  const params: Record<string, string | number | string[]> = {
    id: input.id,
    name: input.name,
    content: input.content,
  };
  if (input.tags && input.tags.length > 0) params.tags = input.tags;
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/template/edit', params);
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

const DELETE_TEMPLATES_MAX_IDS = 100;

/**
 * deleteTemplates - Delete one or more email templates.
 *
 * Calls POST /v1/template/delete (NOT live-verified: write endpoint) with
 * ids[] (a single id is wrapped into an array), following the same
 * convention as /campaign/delete.
 */
export async function deleteTemplates(
  apiKey: string,
  ids: string[],
): Promise<{ success: boolean; error?: string }> {
  if (ids.length === 0) {
    return { success: false, error: 'No hay plantillas para eliminar.' };
  }
  if (ids.length > DELETE_TEMPLATES_MAX_IDS) {
    return { success: false, error: `Se pueden eliminar hasta ${DELETE_TEMPLATES_MAX_IDS} plantillas por llamada.` };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/template/delete', { ids });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

export interface EnvialoSimpleContactImportInput {
  email: string;
  name?: string;
  [field: string]: string | undefined;
}

/**
 * buildImportParams - Serialize a contact import batch into form params.
 *
 * The contacts array travels as a JSON-encoded form field (the provider's
 * import endpoints expect the batch payload in a single field rather than
 * indexed array keys). NOT live-verified: the import endpoints are write
 * operations and were never called against the real account.
 */
function buildImportParams(listId: string, contacts: EnvialoSimpleContactImportInput[]): Record<string, string> {
  return {
    listId,
    contacts: JSON.stringify(contacts.map((c) => ({ name: '', ...c }))),
  };
}

const IMPORT_MAX_CONTACTS = 1000;

/**
 * importContacts - Bulk-import contacts into a list.
 *
 * Calls POST /v1/contacts/import (NOT live-verified: write endpoint) with
 * listId and the contacts batch as a JSON-encoded form field. The route
 * layer must chunk or reject larger batches.
 */
export async function importContacts(
  apiKey: string,
  listId: string,
  contacts: EnvialoSimpleContactImportInput[],
): Promise<{ success: boolean; error?: string }> {
  if (contacts.length === 0) {
    return { success: false, error: 'No hay contactos para importar.' };
  }
  if (contacts.length > IMPORT_MAX_CONTACTS) {
    return { success: false, error: `Se pueden importar hasta ${IMPORT_MAX_CONTACTS} contactos por llamada.` };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/contacts/import', buildImportParams(listId, contacts));
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}

/**
 * importListContacts - Bulk-import contacts into a list (lists route).
 *
 * Calls POST /v1/listscontacts/import (NOT live-verified: write endpoint)
 * with the same payload as /contacts/import.
 */
export async function importListContacts(
  apiKey: string,
  listId: string,
  contacts: EnvialoSimpleContactImportInput[],
): Promise<{ success: boolean; error?: string }> {
  if (contacts.length === 0) {
    return { success: false, error: 'No hay contactos para importar.' };
  }
  if (contacts.length > IMPORT_MAX_CONTACTS) {
    return { success: false, error: `Se pueden importar hasta ${IMPORT_MAX_CONTACTS} contactos por llamada.` };
  }
  const result = await envialoSimpleRequest<any>(apiKey, 'POST', '/listscontacts/import', buildImportParams(listId, contacts));
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true };
}
