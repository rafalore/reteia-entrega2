/*
 * mailing-studio.test.ts - Rutas de Mailing Studio (CW-190 fase 2b).
 *
 * Cubre con un Hono en memoria + requireAuth/renderHtml stubs:
 *   - hub con 4 tarjetas y link de ayuda;
 *   - editor compose: listas, generación IA (asunto/preview/html), hero IA,
 *     guardado de borrador (createCampaign sin send), validaciones 422;
 *   - granularidad IA por checkbox (compose y variantes A/B): solo lo tildado
 *     se regenera y el resto se preserva; nada tildado → 422 sin llamar a la IA;
 *   - guard de API key (sin key → 400 con indicación, nunca imprime la key);
 *   - test-send obligatorio: lista TEST-*, contacto con el email del usuario,
 *     campaña de test y envío;
 *   - envío real: getCampaignStatus antes que sendCampaign; errores bloquean;
 *   - upload sin archivo → redirect con error;
 *   - wizard A/B: paso 1 → paso 2; create con reparto round-robin (listas
 *     AB-<slug>-A/-B/-RESTO, muestra por samplePct, resto reservado),
 *     idempotencia por nombre; seguimiento comparativo con sugerencia por
 *     aperturas únicas; winner clona la variante ganadora a la lista RESTO,
 *     envía y es idempotente (winner_campaign_id);
 *   - tracking por campaña: estado + reporte con barras + eventos webhook.
 *
 * Nunca toca api.esmsv.com: el cliente envialosimple entero está mockeado.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, mock } from 'bun:test';
import { Hono } from 'hono';

// Módulos reales capturados ANTES de los mock.module de abajo, para
// restaurarlos en afterAll. Sin esto los mock.module quedan activos para todo
// el proceso de test y rompen los archivos que corren después (uploads.test,
// envialosimple-routes.test, knowledge, etc.) — contaminación cruzada
// detectada en la suite completa CW-190/191.
import * as actualEnvialosimple from './envialosimple';
import * as actualUploads from './uploads';
import * as actualMailingAi from './mailing-ai';
import * as actualTemplatesStore from './mailing-templates-store';

// Snapshot de las exportaciones reales ANTES de los mock.module. Hay que
// copiar los valores (spread) y no guardar el namespace: en Bun mock.module
// muta el namespace en el registry, de modo que el objeto `* as` queda con
// las propiedades pisadas por el mock y "restaurarlo" devuelve el mock.
const realEnvialosimpleExports = { ...actualEnvialosimple };
const realUploadsExports = { ...actualUploads };
const realMailingAiExports = { ...actualMailingAi };
const realTemplatesStoreExports = { ...actualTemplatesStore };

// === Estado del fake EnvialoSimple ===
const es = {
  lists: [] as { id: string; name: string; count: number }[],
  contactsByList: new Map<string, { id: string; email: string }[]>(),
  campaigns: [] as { id: string; input: any }[],
  sends: [] as { id: string; sendNow: boolean; sendDate?: string }[],
  subscriptions: [] as { listId: string; ids: string[] }[],
  contactsCreated: [] as string[],
  callOrder: [] as string[],
  statusById: new Map<string, { success: boolean; canSend: boolean; errors: string[]; warnings: string[] }>(),
  reports: new Map<string, any>(),
  nextListId: 1,
  nextContactId: 1,
  nextCampaignId: 1,
};

let apiKeyPresent = true;

function resetEs() {
  es.lists = [];
  es.contactsByList = new Map();
  es.campaigns = [];
  es.sends = [];
  es.subscriptions = [];
  es.contactsCreated = [];
  es.callOrder = [];
  es.statusById = new Map();
  es.reports = new Map();
  es.nextListId = 1;
  es.nextContactId = 1;
  es.nextCampaignId = 1;
  apiKeyPresent = true;
}

function seedSourceList(name: string, emails: string[]) {
  const id = String(es.nextListId++);
  es.lists.push({ id, name, count: emails.length });
  es.contactsByList.set(id, emails.map((email, i) => ({ id: `c${i + 1}`, email })));
  return id;
}

function defaultReport(uniqueReads = 0) {
  return {
    campaign: { name: 'Campaña', sendDate: '2026-10-21 10:00:00' },
    delivery: { total: 10, totalAudience: 10, repeated: 0, bounces: { hard: 0, soft: 0, total: 0 }, pending: 0, delivered: 10 },
    performance: {
      reads: uniqueReads, uniqueReads, clicks: 0, uniqueClicks: 0,
      unsubscriptions: { total: 0 }, complaints: 0, shared: 0,
    },
  };
}

// Mocks registrados ANTES de importar el módulo bajo test (hoisting de mock.module).
// Cada mock extiende las exportaciones reales para no romper a los archivos
// que corren después en el mismo proceso (mock.module es global en Bun).
mock.module('./envialosimple', () => ({
  ...realEnvialosimpleExports,
  getEnvialoSimpleConfig: () => ({ enabled: apiKeyPresent, apiKey: apiKeyPresent ? 'test-key' : '' }),
  testEnvialoSimpleConnection: async () => ({ success: true, profile: { id: 1, name: 'Remitente', username: 'rem', email: 'from@test.com', subscriptionType: 'free' } }),
  getEnvialoSimpleLists: async (_key: string, _page: number) => ({ success: true, lists: es.lists, totalPages: 1 }),
  createList: async (_key: string, name: string) => {
    const id = String(es.nextListId++);
    es.lists.push({ id, name, count: 0 });
    return { success: true, list: { id, name, count: 0, lastSend: null } };
  },
  createContact: async (_key: string, email: string) => {
    const id = String(es.nextContactId++);
    es.contactsCreated.push(email);
    return { success: true, contact: { id, email, name: '' } };
  },
  subscribeContacts: async (_key: string, contactsIds: string[], listId: string) => {
    if (!contactsIds.length) return { success: false, error: 'No hay contactos para suscribir.' };
    es.subscriptions.push({ listId, ids: contactsIds });
    const current = es.contactsByList.get(listId) || [];
    es.contactsByList.set(listId, current.concat(contactsIds.map((cid) => ({ id: cid, email: `contact-${cid}@list.com` }))));
    const list = es.lists.find((l) => l.id === listId);
    if (list) list.count = (es.contactsByList.get(listId) || []).length;
    return { success: true };
  },
  getContactsOfList: async (_key: string, listId: string, _page: number) => ({
    success: true,
    contacts: es.contactsByList.get(listId) || [],
    totalPages: 1,
  }),
  createCampaign: async (_key: string, input: any) => {
    const id = String(es.nextCampaignId++);
    es.campaigns.push({ id, input });
    return { success: true, id };
  },
  sendCampaign: async (_key: string, input: { id: string; sendNow: boolean; sendDate?: string }) => {
    es.callOrder.push('send');
    es.sends.push(input);
    return { success: true };
  },
  getCampaignStatus: async (_key: string, id: string) => {
    es.callOrder.push('status');
    return es.statusById.get(id) || { success: true, canSend: true, errors: [], warnings: [] };
  },
  getCampaignReport: async (_key: string, id: string) => ({ success: true, report: es.reports.get(id) || defaultReport() }),
  friendlyCampaignError: (code: string) => code,
}));

class FakeUploadError extends Error {}

mock.module('./uploads', () => ({
  ...realUploadsExports,
  saveUploadedFile: async () => '/static/uploads/image/x.png',
  maxUploadBytes: () => 2 * 1024 * 1024,
  UploadError: FakeUploadError,
  validateUpload: () => ({ ok: true }),
  sanitizeBaseName: (name: string) =>
    String(name || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, ''),
}));

export const aiGenerate = mock(async (_input: any) => ({
  subject: 'Asunto IA',
  previewText: 'Preview IA',
  html: '<p>HTML IA</p>',
}));

export const aiHero = mock(async (_prompt: string) => ({ success: true, url: 'https://img.example/hero.png' }));

mock.module('./mailing-ai', () => ({
  ...realMailingAiExports,
  generateCampaignWithAI: aiGenerate,
  generateCampaignHeroImage: aiHero,
  absoluteMediaUrl: (p: string) => p,
}));

const tplState = {
  templates: [] as { id: number; name: string; subject: string | null; preview_text: string | null; html: string }[],
  next: 1,
  pushed: [] as number[],
};

export const tplSave = mock((tenant: string, input: any) => {
  const tpl = {
    id: tplState.next++,
    name: input.name,
    subject: input.subject ?? null,
    preview_text: input.previewText ?? null,
    html: input.html,
  };
  tplState.templates.push(tpl);
  return tpl;
});

mock.module('./mailing-templates-store', () => ({
  ...realTemplatesStoreExports,
  listMailingTemplates: (_tenant: string) => tplState.templates,
  getMailingTemplate: (id: number, _tenant: string) => tplState.templates.find((t) => t.id === id) || null,
  saveMailingTemplate: tplSave,
  deleteMailingTemplate: (_id: number, _tenant: string) => true,
  pushTemplateToEnvialoSimple: async (_tenant: string, id: number, _apiKey: string) => {
    tplState.pushed.push(id);
    return { success: true, esmsvTemplateId: 99 };
  },
}));

// === App en memoria ===
const FAKE_USER = { id: 1, username: 'admin', role: 'admin', tenant_id: 't1', email: 'admin@test.com' };

// Restauración de los mock.module para no contaminar el resto de la suite
// (mock.module es global por proceso en Bun). Se restaura con objetos NUEVOS
// construidos desde el snapshot tomado antes de los mocks.
afterAll(() => {
  mock.module('./envialosimple', () => ({ ...realEnvialosimpleExports }));
  mock.module('./uploads', () => ({ ...realUploadsExports }));
  mock.module('./mailing-ai', () => ({ ...realMailingAiExports }));
  mock.module('./mailing-templates-store', () => ({ ...realTemplatesStoreExports }));
});

const requireAuthStub = ((handler: any) => async (c: any) => handler(c, FAKE_USER)) as any;
const renderHtmlStub = (c: any, html: string, status = 200) => c.html(html, status);

let app: Hono;

const { registerMailingStudioRoutes } = await import('./mailing-studio-routes');
const { db } = await import('./db');

app = new Hono();
registerMailingStudioRoutes(app, requireAuthStub, renderHtmlStub);

function get(path: string): Promise<Response> | Response {
  return app.request(`http://localhost${path}`);
}

function post(path: string, fields: Record<string, string | string[]>): Promise<Response> | Response {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    for (const item of Array.isArray(v) ? v : [v]) body.append(k, item);
  }
  return app.request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
}

async function bodyOf(res: Response): Promise<string> {
  return res.text();
}

beforeEach(() => {
  resetEs();
  tplState.templates = [];
  tplState.next = 1;
  tplState.pushed = [];
  aiGenerate.mockClear();
  aiHero.mockClear();
  tplSave.mockClear();
  db.prepare('DELETE FROM mailing_ab_tests').run();
  db.prepare("DELETE FROM mailing_webhook_events WHERE campaign_id LIKE 'ms-test%'").run();
});

describe('Mailing Studio - hub', () => {
  it('GET /admin/mailing-studio muestra las 4 tarjetas y el link de ayuda', async () => {
    const res = await get('/admin/mailing-studio');
    expect(res.status).toBe(200);
    const html = await bodyOf(res);
    expect(html).toContain('Mailing Studio');
    expect(html).toContain('href="/admin/mailing-studio/compose"');
    expect(html).toContain('href="/admin/mailing-studio/compose?template=1"');
    expect(html).toContain('href="/admin/mailing-studio/ab"');
    expect(html).toContain('href="/admin/settings/envialosimple/campaigns"');
    expect(html).toContain('/admin/help/guides/ENVIALOSIMPLE.md');
  });
});

describe('Mailing Studio - compose', () => {
  it('GET compose muestra el editor con las listas disponibles', async () => {
    seedSourceList('Clientes', ['a@x.com']);
    const res = await get('/admin/mailing-studio/compose');
    expect(res.status).toBe(200);
    const html = await bodyOf(res);
    expect(html).toContain('Nueva campaña');
    expect(html).toContain('Clientes');
    expect(html).toContain('name="subject"');
    expect(html).toContain('Generar con IA');
  });

  it('sin API key responde 400 con indicación y sin imprimir la key', async () => {
    apiKeyPresent = false;
    const res = await get('/admin/mailing-studio/compose');
    expect(res.status).toBe(400);
    const html = await bodyOf(res);
    expect(html).toContain('API key');
    expect(html).not.toContain('test-key');
  });

  it('POST compose/ai genera asunto/preview/html y re-renderiza', async () => {
    const res = await post('/admin/mailing-studio/compose/ai', {
      brief: 'Lanzamiento de fibra', goal: 'ventas',
      genSubject: 'on', genPreview: 'on', genBody: 'on',
    });
    expect(res.status).toBe(200);
    expect(aiGenerate).toHaveBeenCalledTimes(1);
    const arg = aiGenerate.mock.calls[0][0] as any;
    expect(arg.brief).toBe('Lanzamiento de fibra');
    const html = await bodyOf(res);
    expect(html).toContain('value="Asunto IA"');
    expect(html).toContain('Preview IA');
    expect(html).toContain('HTML IA');
  });

  it('POST compose/ai con solo asunto tildado conserva el resto del form', async () => {
    const res = await post('/admin/mailing-studio/compose/ai', {
      brief: 'Lanzamiento de fibra',
      subject: '', previewText: 'Mi previa', html: '<p>Mi cuerpo</p>',
      genSubject: 'on',
    });
    expect(res.status).toBe(200);
    expect(aiGenerate).toHaveBeenCalledTimes(1);
    expect(aiHero).toHaveBeenCalledTimes(0);
    const html = await bodyOf(res);
    expect(html).toContain('value="Asunto IA"');
    expect(html).toContain('Mi previa');
    expect(html).toContain('Mi cuerpo');
    expect(html).not.toContain('HTML IA');
  });

  it('POST compose/ai con solo hero tildado genera la imagen sin llamar al LLM', async () => {
    const res = await post('/admin/mailing-studio/compose/ai', {
      brief: 'Lanzamiento de fibra', subject: 'Mi asunto', genHero: 'on',
    });
    expect(res.status).toBe(200);
    expect(aiGenerate).toHaveBeenCalledTimes(0);
    expect(aiHero).toHaveBeenCalledTimes(1);
    const html = await bodyOf(res);
    expect(html).toContain('https://img.example/hero.png');
    expect(html).toContain('value="Mi asunto"');
  });

  it('POST compose/ai con todo tildado llama al LLM y a la imagen', async () => {
    const res = await post('/admin/mailing-studio/compose/ai', {
      brief: 'Lanzamiento de fibra',
      genSubject: 'on', genPreview: 'on', genBody: 'on', genHero: 'on',
    });
    expect(res.status).toBe(200);
    expect(aiGenerate).toHaveBeenCalledTimes(1);
    expect(aiHero).toHaveBeenCalledTimes(1);
  });

  it('POST compose/ai sin nada tildado devuelve 422 sin llamar a la IA', async () => {
    const res = await post('/admin/mailing-studio/compose/ai', { brief: 'Lanzamiento de fibra' });
    expect(res.status).toBe(422);
    const html = await bodyOf(res);
    expect(html).toContain('Elegí al menos qué generar');
    expect(aiGenerate).toHaveBeenCalledTimes(0);
    expect(aiHero).toHaveBeenCalledTimes(0);
  });

  it('POST compose/hero setea la URL de la imagen generada', async () => {
    const res = await post('/admin/mailing-studio/compose/hero', { brief: 'Hero para campaña' });
    expect(res.status).toBe(200);
    expect(aiHero).toHaveBeenCalledTimes(1);
    const html = await bodyOf(res);
    expect(html).toContain('https://img.example/hero.png');
  });

  it('POST compose/save crea el borrador (createCampaign, sin send) y redirige con created', async () => {
    const listId = seedSourceList('Clientes', ['a@x.com']);
    const res = await post('/admin/mailing-studio/compose/save', {
      name: 'Mi campaña', subject: 'Hola', html: '<p>Hola</p>', mailListsIds: listId, trackLinkClicks: 'on',
    });
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('/admin/mailing-studio/compose?');
    expect(location).toContain('created=1');
    expect(es.campaigns).toHaveLength(1);
    expect(es.campaigns[0].input.name).toBe('Mi campaña');
    expect(es.campaigns[0].input.trackLinkClicks).toBe(true);
    expect(es.sends).toHaveLength(0);
  });

  it('POST compose/save sin listas devuelve 422', async () => {
    const res = await post('/admin/mailing-studio/compose/save', {
      name: 'Mi campaña', subject: 'Hola', html: '<p>Hola</p>',
    });
    expect(res.status).toBe(422);
    const html = await bodyOf(res);
    expect(html).toContain('Elegí al menos una lista');
    expect(es.campaigns).toHaveLength(0);
  });

  it('POST compose/save con saveAsTemplate guarda la plantilla local', async () => {
    const listId = seedSourceList('Clientes', ['a@x.com']);
    await post('/admin/mailing-studio/compose/save', {
      name: 'Mi campaña', subject: 'Hola', html: '<p>Hola</p>', mailListsIds: listId,
      saveAsTemplate: 'on', templateName: 'Base fibra',
    });
    expect(tplSave).toHaveBeenCalledTimes(1);
    expect(tplState.templates).toHaveLength(1);
    expect(tplState.templates[0].name).toBe('Base fibra');
  });

  it('POST compose/test-send crea lista TEST-, contacto del usuario y envía la campaña de test', async () => {
    const res = await post('/admin/mailing-studio/compose/test-send', {
      created: '5', name: 'Mi campaña', subject: 'Hola', html: '<p>Hola</p>',
    });
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('testOk=1');
    const testList = es.lists.find((l) => l.name.startsWith('TEST-'));
    expect(testList).toBeDefined();
    expect(es.contactsCreated).toContain('admin@test.com');
    expect(es.subscriptions).toHaveLength(1);
    expect(es.subscriptions[0].listId).toBe(testList!.id);
    expect(es.campaigns).toHaveLength(1);
    expect(es.campaigns[0].input.name.startsWith('TEST-')).toBe(true);
    expect(es.campaigns[0].input.mailListsIds).toEqual([testList!.id]);
    expect(es.sends).toHaveLength(1);
  });

  it('POST compose/test-send sin campaña guardada redirige con error', async () => {
    const res = await post('/admin/mailing-studio/compose/test-send', { name: 'X', subject: 'S', html: '<p>x</p>' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
    expect(es.sends).toHaveLength(0);
  });

  it('POST compose/send verifica estado ANTES de enviar y envía cuando puede', async () => {
    es.statusById.set('7', { success: true, canSend: true, errors: [], warnings: [] });
    const res = await post('/admin/mailing-studio/compose/send', { created: '7', mode: 'now' });
    expect(res.status).toBe(302);
    expect(es.callOrder).toEqual(['status', 'send']);
    expect(es.sends).toEqual([{ id: '7', sendNow: true, sendDate: undefined }]);
  });

  it('POST compose/send con errores de estado NO envía y muestra los errores', async () => {
    es.statusById.set('8', { success: true, canSend: false, errors: ['La campaña no tiene asunto.'], warnings: [] });
    const res = await post('/admin/mailing-studio/compose/send', { created: '8', mode: 'now' });
    expect(res.status).toBe(400);
    const html = await bodyOf(res);
    expect(html).toContain('La campaña no tiene asunto.');
    expect(es.sends).toHaveLength(0);
  });

  it('POST compose/send programado normaliza la fecha a YYYY-MM-DD HH:mm:ss', async () => {
    es.statusById.set('9', { success: true, canSend: true, errors: [], warnings: [] });
    const res = await post('/admin/mailing-studio/compose/send', { created: '9', mode: 'schedule', sendDate: '2026-11-01T09:30' });
    expect(res.status).toBe(302);
    expect(es.sends[0].sendNow).toBe(false);
    expect(es.sends[0].sendDate).toBe('2026-11-01 09:30:00');
  });

  it('POST compose/upload sin archivo redirige con error', async () => {
    const res = await post('/admin/mailing-studio/compose/upload', {});
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('error=1');
    expect(location).toContain('archivo');
  });

  it('GET compose con ?created= y campos repuebla el editor y muestra el panel de test', async () => {
    const res = await get('/admin/mailing-studio/compose?created=3&name=Camp&subject=Asu&previewText=Prev&html=%3Cp%3EH%3C%2Fp%3E&heroImageUrl=https%3A%2F%2Fimg%2Fx.png');
    expect(res.status).toBe(200);
    const html = await bodyOf(res);
    expect(html).toContain('value="3"');
    expect(html).toContain('value="Asu"');
    expect(html).toContain('Enviar test a mi email');
    // sin testOk=1 el botón de envío real NO aparece
    expect(html).not.toContain('action="/admin/mailing-studio/compose/send"');
    const resOk = await get('/admin/mailing-studio/compose?created=3&testOk=1');
    const htmlOk = await bodyOf(resOk);
    expect(htmlOk).toContain('action="/admin/mailing-studio/compose/send"');
  });
});

describe('Mailing Studio - tests A/B', () => {
  const createFields = (overrides: Record<string, string> = {}) => ({
    action: 'create',
    name: 'Lanzamiento', sourceListId: '', samplePct: '20',
    briefA: '', briefB: '', goalA: '', goalB: '', toneA: '', toneB: '', ctaA: '', ctaB: '',
    subjectA: 'Asunto A', subjectB: 'Asunto B',
    previewA: 'Prev A', previewB: 'Prev B',
    htmlA: '<p>A</p>', htmlB: '<p>B</p>',
    fromAlias: '', fromEmail: '', replyEmail: '',
    confirmSend: 'on',
    ...overrides,
  });

  it('GET /ab muestra el paso 1 con las listas', async () => {
    seedSourceList('Clientes', ['a@x.com']);
    const res = await get('/admin/mailing-studio/ab');
    expect(res.status).toBe(200);
    const html = await bodyOf(res);
    expect(html).toContain('Tests A/B');
    expect(html).toContain('Clientes');
  });

  it('POST /ab action=step2 renderiza el paso 2 con ambas variantes', async () => {
    const res = await post('/admin/mailing-studio/ab', { action: 'step2', name: 'Lanzamiento', sourceListId: 'l1', samplePct: '20' });
    expect(res.status).toBe(200);
    const html = await bodyOf(res);
    expect(html).toContain('Variante A');
    expect(html).toContain('Variante B');
  });

  it('POST /ab action=ai_a con solo cuerpo tildado reemplaza solo el HTML de la variante A', async () => {
    const res = await post('/admin/mailing-studio/ab', createFields({
      action: 'ai_a', briefA: 'Brief A', genBodyA: 'on',
      subjectA: 'Asunto propio A', previewA: 'Prev propio A', htmlA: '<p>propio</p>',
    }));
    expect(res.status).toBe(200);
    expect(aiGenerate).toHaveBeenCalledTimes(1);
    const arg = aiGenerate.mock.calls[0][0] as any;
    expect(arg.brief).toBe('Brief A');
    const html = await bodyOf(res);
    expect(html).toContain('HTML IA');
    expect(html).toContain('value="Asunto propio A"');
    expect(html).toContain('Prev propio A');
    expect(html).not.toContain('propio</p>');
  });

  it('POST /ab action=ai_a sin nada tildado devuelve 422 sin llamar a la IA', async () => {
    const res = await post('/admin/mailing-studio/ab', createFields({
      action: 'ai_a', briefA: 'Brief A', genSubjectA: '', genPreviewA: '', genBodyA: '',
    }));
    expect(res.status).toBe(422);
    const html = await bodyOf(res);
    expect(html).toContain('Elegí al menos qué generar de la variante A');
    expect(aiGenerate).toHaveBeenCalledTimes(0);
  });

  it('POST /ab action=create reparte round-robin, crea y envía las dos variantes', async () => {
    const sourceId = seedSourceList('Clientes', Array.from({ length: 10 }, (_, i) => `u${i + 1}@x.com`));
    const res = await post('/admin/mailing-studio/ab', createFields({ sourceListId: sourceId }));
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('/admin/mailing-studio/ab/lanzamiento');

    // Tres listas idempotentes AB-<slug>-A/-B/-RESTO.
    const names = es.lists.map((l) => l.name);
    expect(names).toContain('AB-lanzamiento-A');
    expect(names).toContain('AB-lanzamiento-B');
    expect(names).toContain('AB-lanzamiento-RESTO');

    // Muestra del 20% de 10 = 2 contactos → 1 en A + 1 en B; 8 van al resto.
    const subsByList = new Map(es.subscriptions.map((s) => [s.listId, s.ids]));
    const listA = es.lists.find((l) => l.name === 'AB-lanzamiento-A')!;
    const listB = es.lists.find((l) => l.name === 'AB-lanzamiento-B')!;
    const listRest = es.lists.find((l) => l.name === 'AB-lanzamiento-RESTO')!;
    expect(subsByList.get(listA.id)).toHaveLength(1);
    expect(subsByList.get(listB.id)).toHaveLength(1);
    expect(subsByList.get(listRest.id)).toHaveLength(8);

    // Dos campañas con tracking, cada una a su lista, ambas enviadas.
    expect(es.campaigns).toHaveLength(2);
    expect(es.campaigns.map((c) => c.input.name).sort()).toEqual(['AB-lanzamiento-A', 'AB-lanzamiento-B']);
    expect(es.campaigns.every((c) => c.input.trackLinkClicks === true)).toBe(true);
    expect(es.sends).toHaveLength(2);

    // La fila local quedó persistida.
    const row = db.prepare('SELECT * FROM mailing_ab_tests WHERE slug = ?').get('lanzamiento') as any;
    expect(row).toBeDefined();
    expect(row.subject_a).toBe('Asunto A');
    expect(row.html_b).toBe('<p>B</p>');
    expect(row.winner_campaign_id).toBeNull();
  });

  it('POST /ab action=create sin confirmSend no crea nada', async () => {
    const sourceId = seedSourceList('Clientes', ['a@x.com']);
    const res = await post('/admin/mailing-studio/ab', createFields({ sourceListId: sourceId, confirmSend: '' }));
    expect(res.status).toBe(422);
    expect(es.campaigns).toHaveLength(0);
  });

  it('POST /ab con nombre repetido redirige al test existente sin duplicar listas', async () => {
    const sourceId = seedSourceList('Clientes', Array.from({ length: 10 }, (_, i) => `u${i + 1}@x.com`));
    await post('/admin/mailing-studio/ab', createFields({ sourceListId: sourceId }));
    const listsBefore = es.lists.length;
    const res = await post('/admin/mailing-studio/ab', createFields({ sourceListId: sourceId }));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/mailing-studio/ab/lanzamiento');
    expect(es.lists).toHaveLength(listsBefore);
    expect(es.campaigns).toHaveLength(2);
  });

  it('GET /ab/:slug muestra la comparativa y sugiere la ganadora por aperturas únicas', async () => {
    const sourceId = seedSourceList('Clientes', Array.from({ length: 10 }, (_, i) => `u${i + 1}@x.com`));
    await post('/admin/mailing-studio/ab', createFields({ sourceListId: sourceId }));
    const row = db.prepare('SELECT * FROM mailing_ab_tests WHERE slug = ?').get('lanzamiento') as any;
    es.reports.set(String(row.campaign_a_id), defaultReport(12));
    es.reports.set(String(row.campaign_b_id), defaultReport(4));
    const res = await get('/admin/mailing-studio/ab/lanzamiento');
    expect(res.status).toBe(200);
    const html = await bodyOf(res);
    expect(html).toContain('Aperturas únicas');
    expect(html).toContain('Variante A (sugerida: más aperturas)');
    expect(html).toContain('Declarar ganador y enviar al resto');
  });

  it('POST /ab/:slug/winner envía la ganadora al resto y es idempotente', async () => {
    const sourceId = seedSourceList('Clientes', Array.from({ length: 10 }, (_, i) => `u${i + 1}@x.com`));
    await post('/admin/mailing-studio/ab', createFields({ sourceListId: sourceId }));
    const row = db.prepare('SELECT * FROM mailing_ab_tests WHERE slug = ?').get('lanzamiento') as any;

    const res = await post('/admin/mailing-studio/ab/lanzamiento/winner', { winner: 'a' });
    expect(res.status).toBe(302);
    // Campaña final clonada con el contenido de la variante A hacia la lista RESTO.
    expect(es.campaigns).toHaveLength(3);
    const finalCampaign = es.campaigns[2];
    expect(finalCampaign.input.name).toBe('AB-lanzamiento-RESTO');
    expect(finalCampaign.input.subject).toBe('Asunto A');
    expect(finalCampaign.input.content).toContain('<p>A</p>');
    expect(finalCampaign.input.mailListsIds).toEqual([row.rest_list_id]);
    expect(es.sends).toHaveLength(3);

    const updated = db.prepare('SELECT * FROM mailing_ab_tests WHERE slug = ?').get('lanzamiento') as any;
    expect(updated.winner_campaign_id).toBe(finalCampaign.id);

    // Segundo POST: no reenvía.
    const res2 = await post('/admin/mailing-studio/ab/lanzamiento/winner', { winner: 'b' });
    expect(res2.status).toBe(302);
    expect(es.campaigns).toHaveLength(3);
    expect(es.sends).toHaveLength(3);
  });
});

describe('Mailing Studio - tracking por campaña', () => {
  it('GET tracking/:id muestra estado, métricas y eventos webhook', async () => {
    es.reports.set('42', defaultReport(7));
    db.prepare(`INSERT INTO mailing_webhook_events (event_id, type, email, campaign_id, campaign_name, reason, ts_event, raw_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('ms-test-evt-1', 'open', 'u1@x.com', '42', 'Camp', null, '2026-10-21 10:00:00', '{}');
    db.prepare(`INSERT INTO mailing_webhook_events (event_id, type, email, campaign_id, campaign_name, reason, ts_event, raw_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('ms-test-evt-2', 'bounce', 'u2@x.com', '42', 'Camp', 'mailbox full', '2026-10-21 10:05:00', '{}');

    const res = await get('/admin/mailing-studio/tracking/42');
    expect(res.status).toBe(200);
    const html = await bodyOf(res);
    expect(html).toContain('Seguimiento de campaña #42');
    expect(html).toContain('Aperturas únicas');
    expect(html).toContain('u1@x.com');
    expect(html).toContain('bounce');
    expect(html).toContain('mailbox full');
  });

  it('GET tracking/:id degrada sin API key pero muestra los eventos locales', async () => {
    apiKeyPresent = false;
    db.prepare(`INSERT INTO mailing_webhook_events (event_id, type, email, campaign_id, campaign_name, reason, ts_event, raw_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('ms-test-evt-3', 'click', 'u3@x.com', '77', 'Camp', null, '2026-10-21 11:00:00', '{}');
    const res = await get('/admin/mailing-studio/tracking/77');
    expect(res.status).toBe(200);
    const html = await bodyOf(res);
    expect(html).toContain('u3@x.com');
    expect(html).toContain('API key');
  });
});
