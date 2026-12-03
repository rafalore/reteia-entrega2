/**
 * envialosimple.test.ts - Tests for the EnvialoSimple (esmsv) API client.
 *
 * Covers configuration loading from app_settings (encrypted, write-only),
 * env var fallback, the administrator-profile connectivity test and the
 * contact lists retrieval, all with a mocked global fetch.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import {
  ENVIALOSIMPLE_BASE_URL,
  getEnvialoSimpleConfig,
  testEnvialoSimpleConnection,
  getEnvialoSimpleLists,
  createContact,
  subscribeContacts,
  createList,
  getListContacts,
  getCampaigns,
  createCampaign,
  sendCampaign,
  getCampaignStatus,
  friendlyCampaignError,
  deleteLists,
  editList,
  deleteContacts,
  unsubscribeContacts,
  editContact,
  deleteCampaigns,
  setCampaignRunningState,
  editCampaign,
  getCampaignReport,
  getTemplates,
  getSegments,
  getCampaign,
  getCampaignInfo,
  getContact,
  searchContacts,
  getContactsOfList,
  createTemplate,
  editTemplate,
  deleteTemplates,
  importContacts,
  importListContacts,
} from './envialosimple';
import { db, setAppSetting, getAppSetting } from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { config } from './config';

/**
 * envialosimple - Tests the EnvialoSimple client end-to-end.
 *
 * Mocks global fetch so outbound API calls are captured, and resets
 * app_settings and the in-memory config fallback before every test.
 */
describe('envialosimple', () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls: { url: string; init: RequestInit }[] = [];

  /**
   * beforeAll - Creates the app_settings table if it does not exist.
   *
   * This file may run in isolation without the project-wide migrate step.
   */
  beforeAll(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
  });

  /**
   * beforeEach - Resets EnvialoSimple settings, app_settings, and fetch mock state.
   */
  beforeEach(() => {
    fetchCalls = [];
    db.prepare("DELETE FROM app_settings WHERE key LIKE 'envialosimple_%'").run();
    setAppSetting('envialosimple_enabled', 'false');
    setAppSetting('envialosimple_api_key', '');
    config.notifications.envialoSimpleApiKey = '';
  });

  /**
   * afterEach - Restores the original fetch and in-memory config fallback.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
    config.notifications.envialoSimpleApiKey = '';
  });

  /**
   * mockFetch - Replaces global fetch and records outgoing API requests.
   *
   * @param response - Static Response or factory to return per call.
   */
  function mockFetch(response: Response | (() => Response)) {
    const handler = async (url: unknown, init?: RequestInit) => {
      fetchCalls.push({ url: String(url), init: init || {} });
      return typeof response === 'function' ? response() : response;
    };
    globalThis.fetch = handler as any;
  }

  /**
   * returns disabled defaults when no EnvialoSimple settings are stored.
   */
  it('returns default config when no UI settings are stored', () => {
    const cfg = getEnvialoSimpleConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.apiKey).toBe('');
  });

  /**
   * decrypts and exposes the key persisted through the UI settings.
   */
  it('reads UI settings from app_settings', () => {
    setAppSetting('envialosimple_enabled', 'true');
    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');

    const cfg = getEnvialoSimpleConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.apiKey).toBe('ESMS-TEST-KEY');
  });

  /**
   * keeps a plaintext key readable if it was stored without encryption.
   */
  it('keeps legacy plaintext key readable', () => {
    setAppSetting('envialosimple_api_key', 'ESMS-LEGACY');
    const cfg = getEnvialoSimpleConfig();
    expect(cfg.apiKey).toBe('ESMS-LEGACY');
  });

  /**
   * falls back to the ENVIALOSIMPLE_API_KEY env var-derived config value.
   */
  it('falls back to env var when no UI key is stored', () => {
    config.notifications.envialoSimpleApiKey = 'ESMS-ENV-KEY';
    const cfg = getEnvialoSimpleConfig();
    expect(cfg.apiKey).toBe('ESMS-ENV-KEY');
  });

  /**
   * prefers the UI key over the env var fallback.
   */
  it('prefers UI key over env fallback', () => {
    config.notifications.envialoSimpleApiKey = 'ESMS-ENV-KEY';
    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-UI-KEY') ?? '');
    const cfg = getEnvialoSimpleConfig();
    expect(cfg.apiKey).toBe('ESMS-UI-KEY');
  });

  /**
   * reports an error when no API key is configured.
   */
  it('testEnvialoSimpleConnection returns error when key is missing', async () => {
    const result = await testEnvialoSimpleConnection();
    expect(result.success).toBe(false);
    expect(result.error).toContain('API key');
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * verifies a successful profile call: raw Authorization header and parsed profile.
   */
  it('testEnvialoSimpleConnection hits /administrator/profile with raw Authorization header', async () => {
    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        id: 7,
        name: 'Comway SRL',
        username: 'comway',
        email: 'info@comway.com.ar',
        subscription: { Type: 'Pro', Quota: 5000 },
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await testEnvialoSimpleConnection();
    expect(result.success).toBe(true);
    expect(result.profile?.name).toBe('Comway SRL');
    expect(result.profile?.email).toBe('info@comway.com.ar');
    expect(result.profile?.subscriptionType).toBe('Pro');

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/administrator/profile`);
    expect(fetchCalls[0].init.method).toBe('GET');
    const headers = fetchCalls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('ESMS-TEST-KEY');
    expect(headers.Authorization).not.toContain('Bearer');
  });

  /**
   * surfaces a generic error (no key leak) on HTTP 400 business errors.
   */
  it('testEnvialoSimpleConnection returns generic error on HTTP 400', async () => {
    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 401, data: 'Invalid API key' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await testEnvialoSimpleConnection();
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 400');
    expect(result.error).not.toContain('ESMS-TEST-KEY');
  });

  /**
   * converts network failures into a generic network error string.
   */
  it('testEnvialoSimpleConnection returns network error on fetch exception', async () => {
    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-TEST-KEY') ?? '');
    globalThis.fetch = (async () => {
      throw new Error('connection refused');
    }) as any;

    const result = await testEnvialoSimpleConnection();
    expect(result.success).toBe(false);
    expect(result.error).toContain('Network error');
    expect(result.error).not.toContain('ESMS-TEST-KEY');
  });

  /**
   * prefers the explicit API key argument over the stored configuration,
   * which is what the email-channel wizard uses to probe an unsaved key.
   */
  it('testEnvialoSimpleConnection uses the explicit apiKey argument when provided', async () => {
    setAppSetting('envialosimple_api_key', encryptSecret('ESMS-STORED-KEY') ?? '');
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 1, name: 'X', username: 'x', email: 'x@x.com' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await testEnvialoSimpleConnection('ESMS-EXPLICIT-KEY');
    expect(result.success).toBe(true);
    expect(fetchCalls.length).toBe(1);
    const headers = fetchCalls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('ESMS-EXPLICIT-KEY');
  });

  /**
   * fetches contact lists with a form-encoded body and unwraps data.data.
   */
  it('getEnvialoSimpleLists posts form body and parses lists', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        pages: 2,
        data: [
          { id: 1, name: 'Clientes', count: 120, lastSend: '2026-10-01T10:00:00Z' },
          { id: 2, name: 'Prospectos', count: 45, lastSend: null },
        ],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getEnvialoSimpleLists('ESMS-TEST-KEY', 1);
    expect(result.success).toBe(true);
    expect(result.lists?.length).toBe(2);
    expect(result.lists?.[0]).toEqual({ id: 1, name: 'Clientes', count: 120, lastSend: '2026-10-01T10:00:00Z' });
    expect(result.totalPages).toBe(2);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/listscontacts/getall`);
    expect(fetchCalls[0].init.method).toBe('POST');
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('limit')).toBe('100');
    expect(body.get('page')).toBe('1');
    const headers = fetchCalls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('ESMS-TEST-KEY');
  });

  /**
   * surfaces a generic error when the lists endpoint fails.
   */
  it('getEnvialoSimpleLists returns error on HTTP 422 validation error', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 422 }), {
      status: 422,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await getEnvialoSimpleLists('ESMS-TEST-KEY', 1);
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 422');
  });

  /**
   * creates a contact posting only the email and unwraps the created contact.
   */
  it('createContact posts email to /contacts/create and parses the contact', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 42, email: 'cliente@ejemplo.com' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await createContact('ESMS-TEST-KEY', 'cliente@ejemplo.com');
    expect(result.success).toBe(true);
    expect(result.contact?.id).toBe(42);
    expect(result.contact?.email).toBe('cliente@ejemplo.com');

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/create`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('email')).toBe('cliente@ejemplo.com');
    const headers = fetchCalls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('ESMS-TEST-KEY');
  });

  /**
   * surfaces wrapped API errors when contact creation fails.
   */
  it('createContact returns generic error on API failure without leaking the key', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 400 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await createContact('ESMS-TEST-KEY', 'cliente@ejemplo.com');
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 400');
    expect(result.error).not.toContain('ESMS-TEST-KEY');
  });

  /**
   * subscribes contact ids using the provider's "suscribe" endpoint with array params.
   */
  it('subscribeContacts posts contactsIds[] and listId to /contacts/suscribe', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await subscribeContacts('ESMS-TEST-KEY', ['1', '2', '3'], '9');
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/suscribe`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.getAll('contactsIds[]')).toEqual(['1', '2', '3']);
    expect(body.get('listId')).toBe('9');
  });

  /**
   * refuses batches over 100 contact ids without hitting the API.
   */
  it('subscribeContacts rejects more than 100 ids without calling the API', async () => {
    const ids = Array.from({ length: 101 }, (_, i) => String(i + 1));
    const result = await subscribeContacts('ESMS-TEST-KEY', ids, '9');
    expect(result.success).toBe(false);
    expect(result.error).toContain('100');
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * refuses empty batches without hitting the API.
   */
  it('subscribeContacts rejects an empty id list', async () => {
    const result = await subscribeContacts('ESMS-TEST-KEY', [], '9');
    expect(result.success).toBe(false);
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * creates a list posting the name field and parsing the created list.
   */
  it('createList posts name to /listscontacts/create', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 5, name: 'Clientes', count: 0 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await createList('ESMS-TEST-KEY', 'Clientes');
    expect(result.success).toBe(true);
    expect(result.list?.id).toBe(5);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/listscontacts/create`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('name')).toBe('Clientes');
  });

  /**
   * surfaces wrapped errors gracefully when list creation fails.
   */
  it('createList returns generic error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await createList('ESMS-TEST-KEY', 'Clientes');
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 500');
  });

  /**
   * fetches list contacts from /contacts/getall with Laravel pagination.
   */
  it('getListContacts posts listId/limit/page and parses contacts', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        current_page: 1,
        last_page: 1,
        data: [
          { id: 1, email: 'ana@ejemplo.com', created: '2026-10-01 10:00:00', lastSend: null, suscriptions: [] },
          { id: 2, email: 'ben@ejemplo.com', created: '2026-10-02 10:00:00' },
        ],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getListContacts('ESMS-TEST-KEY', '9', 1);
    expect(result.success).toBe(true);
    expect(result.contacts?.length).toBe(2);
    expect(result.contacts?.[0]).toEqual({ id: 1, email: 'ana@ejemplo.com', name: '', subscribedAt: '2026-10-01 10:00:00' });
    expect(result.contacts?.[1].email).toBe('ben@ejemplo.com');
    expect(result.totalPages).toBe(1);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/getall`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('listId')).toBe('9');
    expect(body.get('limit')).toBe('100');
    expect(body.get('page')).toBe('1');
  });

  /**
   * returns an empty contact list without error when the list has no contacts.
   */
  it('getListContacts returns empty array when the list has no contacts', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { current_page: 1, last_page: 0, data: [] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getListContacts('ESMS-TEST-KEY', '9', 1);
    expect(result.success).toBe(true);
    expect(result.contacts).toEqual([]);
  });

  /**
   * surfaces wrapped errors gracefully when the contacts query fails.
   */
  it('getListContacts returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 405 }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await getListContacts('ESMS-TEST-KEY', '9', 1);
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 405');
  });

  /**
   * fetches campaigns from /campaign/getAll with the live row shape.
   */
  it('getCampaigns posts limit/page and parses campaigns', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        current_page: 1,
        last_page: 2,
        data: [
          { id: 10, name: 'Lanzamiento', type: 'normal', created: '2026-10-01 10:00:00', type_send: 'schedule', recipients_count: 250, schedule_send_date: '2026-10-25 09:00:00', status: 'pending', start_date: null, finish_date: null },
          { id: 11, name: 'Newsletter octubre', type: 'normal', created: '2026-10-05 12:00:00', type_send: 'now', recipients_count: 0, schedule_send_date: null, status: 'completed', start_date: '2026-10-05 12:05:00', finish_date: '2026-10-05 12:10:00' },
        ],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getCampaigns('ESMS-TEST-KEY', 1);
    expect(result.success).toBe(true);
    expect(result.campaigns?.length).toBe(2);
    expect(result.campaigns?.[0]).toEqual({
      id: 10,
      name: 'Lanzamiento',
      status: 'pending',
      created: '2026-10-01 10:00:00',
      recipientsCount: 250,
      scheduleSendDate: '2026-10-25 09:00:00',
    });
    expect(result.campaigns?.[1].recipientsCount).toBe(0);
    expect(result.campaigns?.[1].scheduleSendDate).toBeNull();
    expect(result.totalPages).toBe(2);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/campaign/getAll`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('page')).toBe('1');
    expect(body.get('limit')).toBe('100');
  });

  /**
   * surfaces wrapped errors gracefully when campaigns cannot be listed.
   */
  it('getCampaigns returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 405 }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await getCampaigns('ESMS-TEST-KEY', 1);
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 405');
  });

  /**
   * creates a campaign posting the flat live form with subject and 1/0 flags.
   */
  it('createCampaign posts mailListsIds[] array params', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 77 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await createCampaign('ESMS-TEST-KEY', {
      name: 'Lanzamiento',
      subject: 'Lanzamos en octubre',
      previewText: 'Vení a ver las novedades',
      fromAlias: 'Reteia',
      fromEmail: 'novedades@comway.com.ar',
      replyEmail: 'consultas@comway.com.ar',
      mailListsIds: ['1', '2'],
      content: '<html><body><h1>Hola</h1></body></html>',
      trackLinkClicks: true,
    });
    expect(result.success).toBe(true);
    expect(result.id).toBe(77);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/campaign/create`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('name')).toBe('Lanzamiento');
    expect(body.get('subject')).toBe('Lanzamos en octubre');
    expect(body.get('previewText')).toBe('Vení a ver las novedades');
    expect(body.get('fromAlias')).toBe('Reteia');
    expect(body.get('fromEmail')).toBe('novedades@comway.com.ar');
    expect(body.get('replyEmail')).toBe('consultas@comway.com.ar');
    expect(body.getAll('mailListsIds[]')).toEqual(['1', '2']);
    expect(body.get('content')).toContain('<h1>Hola</h1>');
    expect(body.get('trackLinkClicks')).toBe('1');
  });

  /**
   * omits optional sender fields when they are empty.
   */
  it('createCampaign omits empty optional fields', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 78 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await createCampaign('ESMS-TEST-KEY', {
      name: 'Mínima',
      subject: 'Solo lo esencial',
      mailListsIds: ['1'],
      content: '<html><body>Hi</body></html>',
      trackLinkClicks: false,
    });
    expect(result.success).toBe(true);

    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('previewText')).toBeNull();
    expect(body.get('fromAlias')).toBeNull();
    expect(body.get('fromEmail')).toBeNull();
    expect(body.get('replyEmail')).toBeNull();
    expect(body.get('trackLinkClicks')).toBe('0');
  });

  /**
   * sends a campaign immediately with sendNow=1 and no sendDate.
   */
  it('sendCampaign posts sendNow=1 without sendDate', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await sendCampaign('ESMS-TEST-KEY', { id: '77', sendNow: true });
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/campaign/send`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('id')).toBe('77');
    expect(body.get('sendNow')).toBe('1');
    expect(body.get('sendDate')).toBeNull();
  });

  /**
   * schedules a campaign with sendNow=0 and the sendDate field.
   */
  it('sendCampaign posts sendNow=0 and sendDate when scheduled', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await sendCampaign('ESMS-TEST-KEY', { id: '77', sendNow: false, sendDate: '2026-10-25 09:00:00' });
    expect(result.success).toBe(true);

    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('sendNow')).toBe('0');
    expect(body.get('sendDate')).toBe('2026-10-25 09:00:00');
  });

  /**
   * maps known checkstatus error codes to friendly Spanish hints.
   */
  it('friendlyCampaignError maps senderDomainNotAuthenticated to a Spanish hint', () => {
    const hint = friendlyCampaignError('errorMsg_senderDomainNotAuthenticated');
    expect(hint).toContain('SPF/DKIM');
    expect(hint).toContain('dominio del remitente');
  });

  /**
   * returns unknown codes verbatim (they never contain the API key).
   */
  it('friendlyCampaignError returns unknown codes verbatim', () => {
    expect(friendlyCampaignError('errorMsg_somethingNew')).toBe('errorMsg_somethingNew');
  });

  /**
   * reads canSend/errors/warnings from the envelope top level (live shape).
   */
  it('getCampaignStatus parses canSend, errors and warnings', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      canSend: false,
      errors: ['errorMsg_noListNoSegmentSelected'],
      warnings: ['errorMsg_senderDomainNotAuthenticated'],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getCampaignStatus('ESMS-TEST-KEY', '77');
    expect(result.success).toBe(true);
    expect(result.canSend).toBe(false);
    expect(result.errors?.length).toBe(1);
    expect(result.errors?.[0]).toContain('lista de destinatarios');
    expect(result.warnings?.length).toBe(1);
    expect(result.warnings?.[0]).toContain('SPF/DKIM');

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/campaign/checkstatus`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('id')).toBe('77');
  });

  /**
   * surfaces wrapped errors gracefully when checkstatus fails.
   */
  it('getCampaignStatus returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 400 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await getCampaignStatus('ESMS-TEST-KEY', '77');
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 400');
  });

  /**
   * posts ids[] to /listscontacts/delete and parses mailListsDeleted.
   */
  it('deleteLists posts ids[] and returns the deleted count', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: { mailListsDeleted: 2 } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await deleteLists('ESMS-TEST-KEY', ['9', '10']);
    expect(result.success).toBe(true);
    expect(result.deleted).toBe(2);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/listscontacts/delete`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.getAll('ids[]')).toEqual(['9', '10']);
  });

  /**
   * refuses to call the provider with an empty id list.
   */
  it('deleteLists rejects an empty id list without calling the API', async () => {
    const result = await deleteLists('ESMS-TEST-KEY', []);
    expect(result.success).toBe(false);
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * surfaces HTTP errors from /listscontacts/delete.
   */
  it('deleteLists returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await deleteLists('ESMS-TEST-KEY', ['9']);
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 500');
  });

  /**
   * posts id and name to /listscontacts/edit.
   */
  it('editList posts id and name', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await editList('ESMS-TEST-KEY', '9', 'Clientes VIP');
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/listscontacts/edit`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('id')).toBe('9');
    expect(body.get('name')).toBe('Clientes VIP');
  });

  /**
   * surfaces HTTP errors from /listscontacts/edit.
   */
  it('editList returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 400 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await editList('ESMS-TEST-KEY', '9', 'x');
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 400');
  });

  /**
   * posts contactsIds[] to /contacts/delete.
   */
  it('deleteContacts posts contactsIds[]', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await deleteContacts('ESMS-TEST-KEY', ['1', '2']);
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/delete`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.getAll('contactsIds[]')).toEqual(['1', '2']);
  });

  /**
   * refuses to call the provider with an empty contact id list.
   */
  it('deleteContacts rejects an empty id list without calling the API', async () => {
    const result = await deleteContacts('ESMS-TEST-KEY', []);
    expect(result.success).toBe(false);
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * posts contactsIds[] plus listId to the provider's "unsuscribe" endpoint.
   */
  it('unsubscribeContacts posts contactsIds[] and listId to /contacts/unsuscribe', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await unsubscribeContacts('ESMS-TEST-KEY', ['1', '2'], '9');
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/unsuscribe`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.getAll('contactsIds[]')).toEqual(['1', '2']);
    expect(body.get('listId')).toBe('9');
  });

  /**
   * refuses to call the provider with an empty contact id list.
   */
  it('unsubscribeContacts rejects an empty id list without calling the API', async () => {
    const result = await unsubscribeContacts('ESMS-TEST-KEY', [], '9');
    expect(result.success).toBe(false);
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * sends only the non-empty optional fields to /contacts/edit.
   */
  it('editContact sends only non-empty fields', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await editContact('ESMS-TEST-KEY', '1', { email: 'nuevo@test.com', name: '', lastName: 'Perez' });
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/edit`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('id')).toBe('1');
    expect(body.get('email')).toBe('nuevo@test.com');
    expect(body.get('lastName')).toBe('Perez');
    expect(body.get('name')).toBeNull();
  });

  /**
   * wraps a single id into ids[] for /campaign/delete.
   */
  it('deleteCampaigns wraps a single id into ids[]', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await deleteCampaigns('ESMS-TEST-KEY', ['77']);
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/campaign/delete`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.getAll('ids[]')).toEqual(['77']);
  });

  /**
   * refuses to send more than 100 ids in one call (provider hard cap).
   */
  it('deleteCampaigns rejects more than 100 ids without calling the API', async () => {
    const ids = Array.from({ length: 101 }, (_, i) => String(i + 1));
    const result = await deleteCampaigns('ESMS-TEST-KEY', ids);
    expect(result.success).toBe(false);
    expect(result.error).toContain('100');
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * surfaces HTTP errors from /campaign/delete.
   */
  it('deleteCampaigns returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await deleteCampaigns('ESMS-TEST-KEY', ['77']);
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 500');
  });

  /**
   * posts id to each campaign state endpoint.
   */
  it('setCampaignRunningState posts id to pause/resume/stop', async () => {
    for (const action of ['pause', 'resume', 'stop'] as const) {
      fetchCalls = [];
      mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }));

      const result = await setCampaignRunningState('ESMS-TEST-KEY', '77', action);
      expect(result.success).toBe(true);

      expect(fetchCalls.length).toBe(1);
      expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/campaign/${action}`);
      const body = fetchCalls[0].init.body as URLSearchParams;
      expect(body.get('id')).toBe('77');
    }
  });

  /**
   * surfaces HTTP errors from campaign state endpoints.
   */
  it('setCampaignRunningState returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 400 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await setCampaignRunningState('ESMS-TEST-KEY', '77', 'pause');
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 400');
  });

  /**
   * posts id plus the create fields to /campaign/edit.
   */
  it('editCampaign posts id, subject and mailListsIds[]', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await editCampaign('ESMS-TEST-KEY', {
      id: '77',
      name: 'Lanzamiento',
      subject: 'Novedades',
      content: '<html><body><h1>Hola</h1></body></html>',
      mailListsIds: ['1', '2'],
      trackLinkClicks: true,
    });
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/campaign/edit`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('id')).toBe('77');
    expect(body.get('subject')).toBe('Novedades');
    expect(body.getAll('mailListsIds[]')).toEqual(['1', '2']);
    expect(body.get('trackLinkClicks')).toBe('1');
  });

  /**
   * GETs /report/campaign/:id and parses delivery and performance numbers.
   */
  it('getCampaignReport fetches the report with GET and parses numbers', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        campaign: { name: 'Lanzamiento', sendDate: '2026-10-15 10:00:00' },
        delivery: {
          total: '100', totalAudience: '98', repeated: '2',
          bounces: { hard: '1', soft: '1', total: '2' },
          pending: '5', delivered: '93',
        },
        performance: {
          reads: '50', uniqueReads: '45', clicks: '10', uniqueClicks: '9',
          unsubscriptions: { total: '1' }, complaints: '0', shared: '2',
        },
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getCampaignReport('ESMS-TEST-KEY', '77');
    expect(result.success).toBe(true);
    expect(result.report?.campaign.name).toBe('Lanzamiento');
    expect(result.report?.campaign.sendDate).toBe('2026-10-15 10:00:00');
    expect(result.report?.delivery.total).toBe(100);
    expect(result.report?.delivery.bounces.total).toBe(2);
    expect(result.report?.delivery.delivered).toBe(93);
    expect(result.report?.performance.uniqueReads).toBe(45);
    expect(result.report?.performance.unsubscriptions.total).toBe(1);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/report/campaign/77`);
    expect(fetchCalls[0].init.method).toBe('GET');
    expect(fetchCalls[0].init.body).toBeUndefined();
  });

  /**
   * surfaces HTTP errors from the report endpoint.
   */
  it('getCampaignReport returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 404 }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await getCampaignReport('ESMS-TEST-KEY', '77');
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 404');
  });

  /**
   * fetches templates from /template/getAll with the live row shape.
   */
  it('getTemplates posts limit/page and parses templates', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        current_page: 1,
        last_page: 1,
        data: [
          { id: 'tpl1', name: 'Bienvenida', creation: '2026-07-14T20:48:37.981Z', thumbUrl: 'https://cdn.example/tpl1.thumb.jpg', tags: ['onboarding'] },
          { id: 'tpl2', name: 'Oferta', creation: null, thumbUrl: null, tags: [] },
        ],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getTemplates('ESMS-TEST-KEY', 1);
    expect(result.success).toBe(true);
    expect(result.templates?.length).toBe(2);
    expect(result.templates?.[0]).toEqual({
      id: 'tpl1',
      name: 'Bienvenida',
      creation: '2026-07-14T20:48:37.981Z',
      thumbUrl: 'https://cdn.example/tpl1.thumb.jpg',
      tags: ['onboarding'],
    });
    expect(result.templates?.[1].tags).toEqual([]);
    expect(result.totalPages).toBe(1);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/template/getAll`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('limit')).toBe('100');
    expect(body.get('page')).toBe('1');
  });

  /**
   * surfaces wrapped errors gracefully when templates cannot be listed.
   */
  it('getTemplates returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 405 }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await getTemplates('ESMS-TEST-KEY', 1);
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 405');
  });

  /**
   * fetches segments from /segments/getall with Laravel pagination.
   */
  it('getSegments posts limit/page and parses segments', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        current_page: 1,
        last_page: 1,
        data: [{ id: 3, name: 'Clientes activos', count: 120 }],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getSegments('ESMS-TEST-KEY', 1);
    expect(result.success).toBe(true);
    expect(result.segments?.length).toBe(1);
    expect(result.segments?.[0]).toEqual({ id: 3, name: 'Clientes activos', count: 120 });
    expect(result.totalPages).toBe(1);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/segments/getall`);
  });

  /**
   * returns an empty segment list without error when there are none.
   */
  it('getSegments returns empty array when there are no segments', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { current_page: 1, last_page: 1, data: [] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getSegments('ESMS-TEST-KEY', 1);
    expect(result.success).toBe(true);
    expect(result.segments).toEqual([]);
  });

  /**
   * GETs /campaign/get with the id as a query param and returns the payload.
   */
  it('getCampaign GETs /campaign/get?id=...', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 15, name: 'Presentacion', status: 'Draft' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getCampaign('ESMS-TEST-KEY', '15');
    expect(result.success).toBe(true);
    expect(result.data).toEqual({ id: 15, name: 'Presentacion', status: 'Draft' });

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/campaign/get?id=15`);
    expect(fetchCalls[0].init.method).toBe('GET');
  });

  /**
   * surfaces "not found" envelopes from /campaign/get as errors.
   */
  it('getCampaign returns error on not-found envelope', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 'errorMsg_campaignNotFound' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await getCampaign('ESMS-TEST-KEY', '999');
    expect(result.success).toBe(false);
  });

  /**
   * GETs /campaign/getinfo with the id as a query param.
   */
  it('getCampaignInfo GETs /campaign/getinfo?id=...', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 15, info: 'extended' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getCampaignInfo('ESMS-TEST-KEY', '15');
    expect(result.success).toBe(true);
    expect(result.data?.info).toBe('extended');

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/campaign/getinfo?id=15`);
  });

  /**
   * GETs /contacts/get by id and by email.
   */
  it('getContact GETs /contacts/get with id or email', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 6689, email: 'cliente@ejemplo.com' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const byId = await getContact('ESMS-TEST-KEY', { id: '6689' });
    expect(byId.success).toBe(true);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/get?id=6689`);

    const byEmail = await getContact('ESMS-TEST-KEY', { email: 'cliente@ejemplo.com' });
    expect(byEmail.success).toBe(true);
    expect(fetchCalls[1].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/get?email=cliente%40ejemplo.com`);
  });

  /**
   * refuses to call the provider when neither id nor email is given.
   */
  it('getContact rejects an empty query without calling the API', async () => {
    const result = await getContact('ESMS-TEST-KEY', {});
    expect(result.success).toBe(false);
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * GETs /contacts/search with the search text as a query param.
   */
  it('searchContacts GETs /contacts/search?search=...', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: [{ id: 6689, email: 'cliente@ejemplo.com' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await searchContacts('ESMS-TEST-KEY', 'cliente');
    expect(result.success).toBe(true);
    expect(Array.isArray(result.data)).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/search?search=cliente`);
  });

  /**
   * refuses to search with blank text without calling the API.
   */
  it('searchContacts rejects blank search text', async () => {
    const result = await searchContacts('ESMS-TEST-KEY', '   ');
    expect(result.success).toBe(false);
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * GETs /listscontacts/getcontacts with listId and parses contacts.
   */
  it('getContactsOfList GETs list contacts with pagination', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: {
        current_page: 1,
        last_page: 2,
        data: [{ id: 1, email: 'ana@ejemplo.com', created: '2026-10-01 10:00:00' }],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await getContactsOfList('ESMS-TEST-KEY', '14', 1);
    expect(result.success).toBe(true);
    expect(result.contacts?.length).toBe(1);
    expect(result.contacts?.[0].email).toBe('ana@ejemplo.com');
    expect(result.totalPages).toBe(2);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/listscontacts/getcontacts?listId=14&limit=100&page=1`);
  });

  /**
   * posts name/content/tags to /template/create and parses the created id.
   */
  it('createTemplate posts name, content and tags[]', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 'tpl9' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await createTemplate('ESMS-TEST-KEY', {
      name: 'Bienvenida',
      content: '<html><body><h1>Hola</h1></body></html>',
      tags: ['onboarding', 'bienvenida'],
    });
    expect(result.success).toBe(true);
    expect(result.id).toBe('tpl9');

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/template/create`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('name')).toBe('Bienvenida');
    expect(body.get('content')).toContain('<h1>Hola</h1>');
    expect(body.getAll('tags[]')).toEqual(['onboarding', 'bienvenida']);
  });

  /**
   * omits tags when the template has none.
   */
  it('createTemplate omits empty tags', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 'tpl10' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await createTemplate('ESMS-TEST-KEY', { name: 'Simple', content: '<p>Hi</p>' });
    expect(result.success).toBe(true);

    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('tags[]')).toBeNull();
  });

  /**
   * surfaces HTTP errors from /template/create without leaking the key.
   */
  it('createTemplate returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 400 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await createTemplate('ESMS-TEST-KEY', { name: 'X', content: '<p>x</p>' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 400');
    expect(result.error).not.toContain('ESMS-TEST-KEY');
  });

  /**
   * posts id plus the template fields to /template/edit.
   */
  it('editTemplate posts id, name and content', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await editTemplate('ESMS-TEST-KEY', {
      id: 'tpl9',
      name: 'Bienvenida v2',
      content: '<html><body><h1>Hola de nuevo</h1></body></html>',
    });
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/template/edit`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('id')).toBe('tpl9');
    expect(body.get('name')).toBe('Bienvenida v2');
  });

  /**
   * surfaces HTTP errors from /template/edit.
   */
  it('editTemplate returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await editTemplate('ESMS-TEST-KEY', { id: 'tpl9', name: 'X', content: '<p>x</p>' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 500');
  });

  /**
   * posts ids[] to /template/delete and enforces the batch cap.
   */
  it('deleteTemplates posts ids[] and rejects oversized batches', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const ok = await deleteTemplates('ESMS-TEST-KEY', ['tpl1', 'tpl2']);
    expect(ok.success).toBe(true);
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/template/delete`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.getAll('ids[]')).toEqual(['tpl1', 'tpl2']);

    fetchCalls = [];
    const tooMany = await deleteTemplates('ESMS-TEST-KEY', Array.from({ length: 101 }, (_, i) => `tpl${i}`));
    expect(tooMany.success).toBe(false);
    expect(tooMany.error).toContain('100');
    expect(fetchCalls.length).toBe(0);

    const empty = await deleteTemplates('ESMS-TEST-KEY', []);
    expect(empty.success).toBe(false);
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * posts the JSON-encoded batch to /contacts/import.
   */
  it('importContacts posts listId and the JSON contacts batch', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: { imported: 2 } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await importContacts('ESMS-TEST-KEY', '14', [
      { email: 'ana@ejemplo.com', name: 'Ana' },
      { email: 'ben@ejemplo.com' },
    ]);
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/contacts/import`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('listId')).toBe('14');
    expect(JSON.parse(body.get('contacts') || '[]')).toEqual([
      { email: 'ana@ejemplo.com', name: 'Ana' },
      { email: 'ben@ejemplo.com', name: '' },
    ]);
  });

  /**
   * refuses empty or oversized import batches without calling the API.
   */
  it('importContacts rejects empty and oversized batches', async () => {
    const empty = await importContacts('ESMS-TEST-KEY', '14', []);
    expect(empty.success).toBe(false);
    expect(fetchCalls.length).toBe(0);

    const tooMany = await importContacts('ESMS-TEST-KEY', '14', Array.from({ length: 1001 }, (_, i) => ({ email: `c${i}@ejemplo.com` })));
    expect(tooMany.success).toBe(false);
    expect(tooMany.error).toContain('1000');
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * posts the same payload to /listscontacts/import.
   */
  it('importListContacts posts listId and the JSON contacts batch', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'ok', code: 200, data: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await importListContacts('ESMS-TEST-KEY', '14', [{ email: 'ana@ejemplo.com' }]);
    expect(result.success).toBe(true);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(`${ENVIALOSIMPLE_BASE_URL}/listscontacts/import`);
    const body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('listId')).toBe('14');
    expect(JSON.parse(body.get('contacts') || '[]')).toEqual([{ email: 'ana@ejemplo.com', name: '' }]);
  });

  /**
   * surfaces HTTP errors from the import endpoints.
   */
  it('importContacts returns error when the API fails', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 422 }), {
      status: 422,
      headers: { 'Content-Type': 'application/json' },
    }));

    const result = await importContacts('ESMS-TEST-KEY', '14', [{ email: 'ana@ejemplo.com' }]);
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 422');
  });

  /**
   * applies the email filter to /contacts/getall when provided.
   */
  it('getListContacts sends the email filter when provided', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { current_page: 1, last_page: 1, data: [{ id: 1, email: 'ana@ejemplo.com' }] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const filtered = await getListContacts('ESMS-TEST-KEY', '14', 1, 'ana@ejemplo.com');
    expect(filtered.success).toBe(true);
    let body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('email')).toBe('ana@ejemplo.com');

    fetchCalls = [];
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { current_page: 1, last_page: 1, data: [] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const unfiltered = await getListContacts('ESMS-TEST-KEY', '14', 1);
    expect(unfiltered.success).toBe(true);
    body = fetchCalls[0].init.body as URLSearchParams;
    expect(body.get('email')).toBeNull();
  });
});
