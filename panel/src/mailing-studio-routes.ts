/**
 * mailing-studio-routes.ts - Reteia Mailing Studio (CW-190 fase 2b).
 *
 * Pantallas del estudio de mailing: editor de campaña con generación IA
 * (asunto/preview/HTML/imagen hero), subida de imágenes propias, plantillas
 * locales con push al servicio de mailing, wizard de Test A/B con reparto
 * round-robin de contactos y seguimiento comparativo, y dashboard de
 * seguimiento por campaña (estado + reporte + eventos webhook locales).
 *
 * Reglas del owner respetadas:
 *   - Valores cerrados (goal/tone/ctaLabel/modo/% muestra) siempre como selects
 *     con opciones fijas, validados server-side con zod enums.
 *   - Test de envío obligatorio antes de habilitar Enviar/Programar.
 *   - Confirmaciones con data-confirm (nunca onclick inline).
 *   - CSRF: los POST viven bajo /admin/* (csrfMiddleware) y el layout inyecta
 *     el token _csrf en todos los forms (mismo patrón que envialosimple).
 *   - La API key de mailing se lee solo vía getEnvialoSimpleConfig() y nunca
 *     se imprime.
 *
 * El registro en la app lo hace el integrador: registerMailingStudioRoutes
 * (este módulo NO se importa desde index.ts todavía).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { z } from 'zod';
import { db } from './db';
import { audit } from './rbac';
import { logger } from './logger';
import { parseFormBody } from './security';
import { layout, helpLink, escapeHtml } from './views';
import { getBrand, getBrandForImagePrompt } from './brand';
import { saveUploadedFile, maxUploadBytes, UploadError, sanitizeBaseName } from './uploads';
import {
  getEnvialoSimpleConfig,
  testEnvialoSimpleConnection,
  getEnvialoSimpleLists,
  createList,
  createContact,
  subscribeContacts,
  getContactsOfList,
  createCampaign,
  sendCampaign,
  getCampaignStatus,
  getCampaignReport,
  friendlyCampaignError,
} from './envialosimple';
import { generateCampaignWithAI, generateCampaignHeroImage, absoluteMediaUrl } from './mailing-ai';
import {
  listMailingTemplates,
  getMailingTemplate,
  saveMailingTemplate,
  pushTemplateToEnvialoSimple,
} from './mailing-templates-store';

// === Local persistence for A/B tests (per-tenant) ===
// Lightweight startup migration, same idempotent CREATE IF NOT EXISTS pattern
// used across the panel. Keeps the A/B slug -> campaigns mapping, the variant
// contents (needed to clone the winner to the rest list later) and the
// winner campaign id for idempotency.

db.exec(`
  CREATE TABLE IF NOT EXISTS mailing_ab_tests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL,
    tenant_id TEXT,
    name TEXT NOT NULL,
    source_list_id TEXT NOT NULL,
    sample_pct INTEGER NOT NULL DEFAULT 20,
    list_a_id TEXT NOT NULL,
    list_b_id TEXT NOT NULL,
    rest_list_id TEXT NOT NULL,
    campaign_a_id TEXT NOT NULL,
    campaign_b_id TEXT NOT NULL,
    subject_a TEXT NOT NULL DEFAULT '',
    preview_a TEXT NOT NULL DEFAULT '',
    html_a TEXT NOT NULL DEFAULT '',
    subject_b TEXT NOT NULL DEFAULT '',
    preview_b TEXT NOT NULL DEFAULT '',
    html_b TEXT NOT NULL DEFAULT '',
    from_alias TEXT NOT NULL DEFAULT '',
    from_email TEXT NOT NULL DEFAULT '',
    reply_email TEXT NOT NULL DEFAULT '',
    winner_campaign_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_mailing_ab_tests_slug ON mailing_ab_tests(slug, tenant_id);
`);

interface MailingAbTestRow {
  id: number;
  slug: string;
  tenant_id: string | null;
  name: string;
  source_list_id: string;
  sample_pct: number;
  list_a_id: string;
  list_b_id: string;
  rest_list_id: string;
  campaign_a_id: string;
  campaign_b_id: string;
  subject_a: string;
  preview_a: string;
  html_a: string;
  subject_b: string;
  preview_b: string;
  html_b: string;
  from_alias: string;
  from_email: string;
  reply_email: string;
  winner_campaign_id: string | null;
  created_at: string;
}

// === Fixed select options (owner rule: closed values never free text) ===

const GOAL_OPTIONS = [
  { value: 'ventas', label: 'Vender' },
  { value: 'trafico', label: 'Llevar tráfico al sitio' },
  { value: 'engagement', label: 'Fidelizar y generar interacción' },
  { value: 'comunicacion', label: 'Comunicar una novedad' },
] as const;

const TONE_OPTIONS = [
  { value: 'profesional', label: 'Profesional' },
  { value: 'amigable', label: 'Cercano y amigable' },
  { value: 'urgente', label: 'Urgente (oferta por tiempo limitado)' },
  { value: 'informativo', label: 'Informativo / institucional' },
] as const;

const CTA_OPTIONS = [
  { value: 'Comprar ahora', label: 'Comprar ahora' },
  { value: 'Más información', label: 'Más información' },
  { value: 'Reservar', label: 'Reservar' },
  { value: 'Contactanos', label: 'Contactanos' },
  { value: 'Ver más', label: 'Ver más' },
] as const;

const SAMPLE_PCT_OPTIONS = [
  { value: '10', label: '10% de la lista' },
  { value: '20', label: '20% de la lista' },
  { value: '30', label: '30% de la lista' },
] as const;

// === Form schemas (zod-validated server side) ===

const s = (max = 10000) => z.preprocess((v) => (typeof v === 'string' ? v : ''), z.string().max(max));
const requiredStr = (max: number, msg: string) =>
  z.preprocess((v) => (typeof v === 'string' ? v.trim() : ''), z.string().min(1, msg).max(max));
const strArray = z.preprocess(
  (v) => (v == null ? [] : Array.isArray(v) ? v : [v]),
  z.array(z.string()),
);
const checkbox = z.preprocess(
  (v) => v === 'on' || v === '1' || v === 'true' || v === true,
  z.boolean(),
);
const optEnum = (options: readonly { value: string }[]) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v : ''),
    z.union([z.enum(options.map((o) => o.value) as [string, ...string[]]), z.literal('')]),
  );
const goalSchema = optEnum(GOAL_OPTIONS);
const toneSchema = optEnum(TONE_OPTIONS);
const ctaSchema = optEnum(CTA_OPTIONS);

const composeFieldsSchema = z.object({
  name: s(120),
  brief: s(4000),
  goal: goalSchema,
  tone: toneSchema,
  ctaLabel: ctaSchema,
  mailListsIds: strArray,
  fromAlias: s(120),
  fromEmail: s(200),
  replyEmail: s(200),
  previewText: s(300),
  subject: s(200),
  html: s(200000),
  heroImageUrl: s(500),
  trackLinkClicks: checkbox,
  saveAsTemplate: checkbox,
  templateName: s(120),
  created: s(60),
  genSubject: checkbox,
  genPreview: checkbox,
  genBody: checkbox,
  genHero: checkbox,
});

type ComposeFields = z.infer<typeof composeFieldsSchema>;

const DEFAULT_COMPOSE: ComposeFields = {
  name: '', brief: '', goal: '', tone: '', ctaLabel: '',
  mailListsIds: [], fromAlias: '', fromEmail: '', replyEmail: '',
  previewText: '', subject: '', html: '', heroImageUrl: '',
  trackLinkClicks: true, saveAsTemplate: false, templateName: '', created: '',
  genSubject: true, genPreview: true, genBody: true, genHero: true,
};

const campaignSendSchema = z.object({
  created: requiredStr(60, 'Falta el id de la campaña guardada. Guardá el borrador antes de enviar.'),
  mode: z.enum(['now', 'schedule']),
  sendDate: s(30),
});

const templateActionSchema = z.object({ id: requiredStr(60, 'Falta el id de la plantilla.') });

const abStep1Schema = z.object({
  action: z.literal('step2'),
  name: requiredStr(120, 'Ponle un nombre al test.'),
  sourceListId: requiredStr(60, 'Elegí la lista origen.'),
  samplePct: z.enum(['10', '20', '30']),
});

const abVariantSchemaShape = {
  briefA: s(4000), briefB: s(4000),
  goalA: goalSchema, goalB: goalSchema,
  toneA: toneSchema, toneB: toneSchema,
  ctaA: ctaSchema, ctaB: ctaSchema,
  subjectA: s(200), subjectB: s(200),
  previewA: s(300), previewB: s(300),
  htmlA: s(200000), htmlB: s(200000),
  fromAlias: s(120), fromEmail: s(200), replyEmail: s(200),
  name: s(120), sourceListId: s(60), samplePct: z.enum(['10', '20', '30']),
  genSubjectA: checkbox, genPreviewA: checkbox, genBodyA: checkbox,
  genSubjectB: checkbox, genPreviewB: checkbox, genBodyB: checkbox,
};

const abActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ai_a'), ...abVariantSchemaShape }),
  z.object({ action: z.literal('ai_b'), ...abVariantSchemaShape }),
  z.object({
    action: z.literal('create'),
    ...abVariantSchemaShape,
    name: requiredStr(120, 'Ponle un nombre al test.'),
    sourceListId: requiredStr(60, 'Elegí la lista origen.'),
    confirmSend: checkbox,
  }),
]);

interface AbVariantFields {
  action?: 'step2' | 'ai_a' | 'ai_b' | 'create';
  name: string;
  sourceListId: string;
  samplePct: '10' | '20' | '30';
  briefA: string; briefB: string;
  goalA: string; goalB: string;
  toneA: string; toneB: string;
  ctaA: string; ctaB: string;
  subjectA: string; subjectB: string;
  previewA: string; previewB: string;
  htmlA: string; htmlB: string;
  fromAlias: string; fromEmail: string; replyEmail: string;
  genSubjectA: boolean; genPreviewA: boolean; genBodyA: boolean;
  genSubjectB: boolean; genPreviewB: boolean; genBodyB: boolean;
  confirmSend?: boolean;
}

const abWinnerSchema = z.object({ winner: z.enum(['a', 'b']) });

// === Small helpers ===

function tenantOf(user: any): string | null {
  return typeof user?.tenant_id === 'string' && user.tenant_id ? user.tenant_id : null;
}

function originOf(c: any): string {
  try {
    return new URL(c.req.url).origin;
  } catch {
    return '';
  }
}

function redirectWithQuery(c: any, path: string, params: Record<string, string>) {
  const qs = new URLSearchParams(params).toString();
  return c.redirect(qs ? `${path}?${qs}` : path);
}

function slugOf(name: string): string {
  return sanitizeBaseName(name).slice(0, 40) || `test-${Date.now()}`;
}

/** chunk - Split an array into fixed-size batches (provider caps at 100 ids/call). */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * fetchAllLists - Every contact list of the account (paginated, capped).
 * Needed so A/B list reuse-by-name stays correct beyond page 1.
 */
async function fetchAllLists(apiKey: string) {
  const lists: { id: number | string; name: string; count: number }[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= Math.min(totalPages, 10)) {
    const res = await getEnvialoSimpleLists(apiKey, page);
    if (!res.success || !res.lists) return { success: false as const, error: res.error };
    lists.push(...res.lists);
    totalPages = res.totalPages ?? 1;
    if (res.lists.length < 100) break;
    page += 1;
  }
  return { success: true as const, lists };
}

/** fetchAllContacts - All contacts of a list, paginated (limit 100/page). */
async function fetchAllContacts(apiKey: string, listId: string) {
  const contacts: { id: number | string; email: string }[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= Math.min(totalPages, 500)) {
    const res = await getContactsOfList(apiKey, listId, page);
    if (!res.success || !res.contacts) return { success: false as const, error: res.error };
    contacts.push(...res.contacts);
    totalPages = res.totalPages ?? 1;
    if (res.contacts.length < 100) break;
    page += 1;
  }
  return { success: true as const, contacts };
}

/**
 * ensureList - Idempotent list lookup by name: reuse when the provider already
 * has a list with that exact name, otherwise create it.
 */
async function ensureList(apiKey: string, name: string, allLists: { id: number | string; name: string; count: number }[]) {
  const existing = allLists.find((l) => l.name === name);
  if (existing) return { success: true as const, id: String(existing.id), reused: true };
  const created = await createList(apiKey, name);
  if (!created.success || created.list?.id === undefined || created.list?.id === '') {
    return { success: false as const, error: created.error || 'No se pudo crear la lista.' };
  }
  return { success: true as const, id: String(created.list.id), reused: false };
}

/** subscribeAll - Subscribe contact ids to a list in provider-sized chunks. */
async function subscribeAll(apiKey: string, contactIds: string[], listId: string) {
  for (const batch of chunk(contactIds.filter(Boolean), 100)) {
    const res = await subscribeContacts(apiKey, batch, listId);
    if (!res.success) return { success: false as const, error: res.error };
  }
  return { success: true as const };
}

/**
 * finalizeEmailHtml - Compose the final email body: optional hero image on top
 * and absolute /static URLs so images render inside email clients.
 */
function finalizeEmailHtml(html: string, heroImageUrl: string, baseUrl: string): string {
  let out = html || '';
  if (heroImageUrl && !out.includes(heroImageUrl)) {
    const src = baseUrl ? absoluteMediaUrl(heroImageUrl, baseUrl) : heroImageUrl;
    out = `<p style="margin:0 0 16px 0;"><img src="${escapeHtml(src)}" alt="Imagen principal" style="max-width:100%;height:auto;display:block;border:0;"></p>` + out;
  }
  return out;
}

function alertHtml(message: string | undefined, isError: boolean | undefined): string {
  if (!message) return '';
  return `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>`;
}

function selectHtml(
  name: string,
  label: string,
  options: readonly { value: string; label: string }[],
  current: string,
): string {
  return `<label style="display:flex;flex-direction:column;gap:4px;"><span>${escapeHtml(label)}</span>
    <select name="${escapeHtml(name)}">${options
      .map((o) => `<option value="${escapeHtml(o.value)}"${o.value === current ? ' selected' : ''}>${escapeHtml(o.label)}</option>`)
      .join('')}</select></label>`;
}

function textInput(name: string, label: string, value: string, opts: { type?: string; placeholder?: string; maxLength?: number; help?: string } = {}): string {
  return `<label style="display:flex;flex-direction:column;gap:4px;"><span>${escapeHtml(label)}</span>
    <input type="${opts.type || 'text'}" name="${escapeHtml(name)}" value="${escapeHtml(value)}"${opts.placeholder ? ` placeholder="${escapeHtml(opts.placeholder)}"` : ''}${opts.maxLength ? ` maxlength="${opts.maxLength}"` : ''} style="width:100%;">
    ${opts.help ? `<small style="color:var(--muted,#888);">${escapeHtml(opts.help)}</small>` : ''}</label>`;
}

function hiddenFields(record: Record<string, string | string[]>): string {
  return Object.entries(record)
    .map(([k, v]) => (Array.isArray(v) ? v.map((item) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(item)}">`).join('') : `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`))
    .join('');
}

// === Hub page ===

function mailingStudioHubPage(user: any, data: { message?: string; isError?: boolean }): string {
  const cards = [
    {
      href: '/admin/mailing-studio/compose',
      title: 'Nueva campaña con IA',
      desc: 'Describí tu campaña, generá el asunto, la vista previa y el HTML con IA, subí imágenes y enviá con test previo obligatorio.',
    },
    {
      href: '/admin/mailing-studio/compose?template=1',
      title: 'Plantillas',
      desc: 'Guardá tus mejores campañas como plantillas locales, reutilizalas y subilas a Reteia Mailing cuando quieras.',
    },
    {
      href: '/admin/mailing-studio/ab',
      title: 'Tests A/B',
      desc: 'Creá dos variantes, probalas con una muestra de tu lista y enviá la ganadora a todo el resto.',
    },
    {
      href: '/admin/settings/envialosimple/campaigns',
      title: 'Seguimiento',
      desc: 'Estado, métricas de apertura/clics y eventos en tiempo real de cada campaña enviada.',
    },
  ];
  const content = `
    <h1>Mailing Studio ${helpLink('guides/ENVIALOSIMPLE.md')}</h1>
    ${alertHtml(data.message, data.isError)}
    <p>Creá, probá y medí campañas de email con ayuda de la IA, todo en un solo lugar.</p>
    <div class="cards">
      ${cards.map((card) => `
        <div class="card">
          <h3>${escapeHtml(card.title)}</h3>
          <p>${escapeHtml(card.desc)}</p>
          <a href="${card.href}"><button type="button">Abrir</button></a>
          ${helpLink('guides/ENVIALOSIMPLE.md')}
        </div>`).join('')}
    </div>
  `;
  return layout('Mailing Studio', content, user);
}

// === Compose page ===

interface ComposePageData {
  fields: ComposeFields;
  lists: { id: number | string; name: string; count: number }[];
  listsError?: string;
  templates: { id: number | string; name: string }[];
  message?: string;
  isError?: boolean;
  testOk?: boolean;
  statusResult?: { success: boolean; canSend?: boolean; errors?: string[]; warnings?: string[]; error?: string };
}

function composePage(user: any, data: ComposePageData): string {
  const f = data.fields;
  const status = data.statusResult;
  const previewHtml = finalizeEmailHtml(f.html, f.heroImageUrl, '');
  const listsCheckboxes = data.lists.length
    ? data.lists.map((l) => `
        <label class="checkbox-label">
          <input type="checkbox" name="mailListsIds" value="${escapeHtml(String(l.id))}"${f.mailListsIds.includes(String(l.id)) ? ' checked' : ''}>
          ${escapeHtml(l.name)} <small>(${l.count} contactos)</small>
        </label>`).join('')
    : `<div class="alert info">${data.listsError ? `No se pudieron cargar las listas: ${escapeHtml(data.listsError)}` : 'No hay listas de contactos cargadas todavía.'}</div>`;

  const templateOptions = ['<option value="">Elegí una plantilla…</option>']
    .concat(data.templates.map((t) => `<option value="${escapeHtml(String(t.id))}">${escapeHtml(t.name)}</option>`))
    .join('');

  const templateRows = data.templates.length
    ? `<table><thead><tr><th>Plantilla</th><th>Acciones</th></tr></thead><tbody>
        ${data.templates.map((t) => `
          <tr>
            <td>${escapeHtml(t.name)}</td>
            <td>
              <form method="POST" action="/admin/mailing-studio/compose/push-template" style="display:inline;">
                <input type="hidden" name="id" value="${escapeHtml(String(t.id))}">
                <button type="submit" class="secondary" data-confirm="¿Subir la plantilla «${escapeHtml(t.name)}» a Reteia Mailing?">Subir a Reteia Mailing</button>
              </form>
            </td>
          </tr>`).join('')}
      </tbody></table>`
    : '';

  const finalizePanel = f.created
    ? `<div class="card" style="margin-top:16px;">
        <h3>Finalizar envío (campaña #${escapeHtml(f.created)})</h3>
        <p>Regla del sistema: primero enviá un test a tu propio email; recién después se habilita el envío real.</p>
        ${data.testOk ? '<div class="alert success">Test enviado OK: ya podés enviar o programar la campaña.</div>' : ''}
        <form method="POST" action="/admin/mailing-studio/compose/test-send" style="margin-bottom:12px;">
          ${hiddenFields({
            created: f.created, name: f.name, subject: f.subject, html: f.html,
            heroImageUrl: f.heroImageUrl, previewText: f.previewText, fromAlias: f.fromAlias,
            fromEmail: f.fromEmail, replyEmail: f.replyEmail,
          })}
          <button type="submit" class="secondary">Enviar test a mi email</button>
          <small style="color:var(--muted,#888);"> Se crea una lista de test «TEST-${escapeHtml(f.name || 'campana')}» con tu email y se envía la campaña ahí.</small>
        </form>
        ${data.testOk ? `
        <form method="POST" action="/admin/mailing-studio/compose/send" data-confirm="¿Enviar la campaña #${escapeHtml(f.created)}? Esta acción dispara el envío real.">
          ${hiddenFields({ created: f.created })}
          <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;">
            ${selectHtml('mode', 'Modo de envío', [{ value: 'now', label: 'Enviar ahora' }, { value: 'schedule', label: 'Programar' }], 'now')}
            ${textInput('sendDate', 'Fecha y hora (solo si programás)', '', { type: 'datetime-local' })}
          </div>
          <button type="submit">Enviar / Programar</button>
        </form>` : `<div class="alert info">El botón de envío se habilita cuando el test sale bien.</div>`}
      </div>`
    : '';

  const content = `
    <h1>Nueva campaña ${helpLink('guides/ENVIALOSIMPLE.md')}</h1>
    <p><a href="/admin/mailing-studio">← Volver al Mailing Studio</a></p>
    ${alertHtml(data.message, data.isError)}
    ${status && !status.success ? `<div class="alert error">No se pudo consultar el estado de la campaña: ${escapeHtml(status.error || 'Error desconocido')}</div>` : ''}
    ${status && status.success && (status.errors?.length || status.warnings?.length) ? `
      <div class="alert ${status.errors?.length ? 'error' : 'info'}">
        ${status.errors?.length ? `<strong>Errores que impiden el envío:</strong><ul>${status.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>` : ''}
        ${status.warnings?.length ? `<strong>Advertencias:</strong><ul>${status.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>` : ''}
      </div>` : ''}
    <div class="card">
      <h3>Cargar plantilla</h3>
      <form method="GET" action="/admin/mailing-studio/compose" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <select name="template">${templateOptions}</select>
        <button type="submit" class="secondary">Cargar</button>
      </form>
      ${templateRows}
    </div>
    <form method="POST" action="/admin/mailing-studio/compose/save" style="margin-top:16px;">
      <input type="hidden" name="created" value="${escapeHtml(f.created)}">
      <div class="card">
        <h3>1. Qué querés comunicar</h3>
        ${textInput('name', 'Nombre interno de la campaña', f.name, { maxLength: 120 })}
        <label style="display:flex;flex-direction:column;gap:4px;"><span>Brief para la IA (de qué trata, a quién va dirigido, qué tiene que lograr)</span>
          <textarea name="brief" rows="4" maxlength="4000" style="width:100%;">${escapeHtml(f.brief)}</textarea></label>
        <div style="display:flex;gap:12px;flex-wrap:wrap;">
          ${selectHtml('goal', 'Objetivo', GOAL_OPTIONS, f.goal)}
          ${selectHtml('tone', 'Tono', TONE_OPTIONS, f.tone)}
          ${selectHtml('ctaLabel', 'Botón de acción (CTA)', CTA_OPTIONS, f.ctaLabel)}
        </div>
        <fieldset style="border:1px solid var(--border,#e2e8f0);border-radius:6px;padding:8px 12px;margin-top:8px;">
          <legend>¿Qué generamos con IA?</legend>
          <div style="display:flex;gap:16px;flex-wrap:wrap;">
            <label class="checkbox-label"><input type="checkbox" name="genSubject"${f.genSubject ? ' checked' : ''}> Asunto</label>
            <label class="checkbox-label"><input type="checkbox" name="genPreview"${f.genPreview ? ' checked' : ''}> Texto de vista previa</label>
            <label class="checkbox-label"><input type="checkbox" name="genBody"${f.genBody ? ' checked' : ''}> Cuerpo del email</label>
            <label class="checkbox-label"><input type="checkbox" name="genHero"${f.genHero ? ' checked' : ''}> Imagen hero</label>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
            <button type="submit" formaction="/admin/mailing-studio/compose/ai" formmethod="POST">Generar con IA</button>
            <button type="submit" formaction="/admin/mailing-studio/compose/hero" formmethod="POST" class="secondary">Generar imagen hero con IA</button>
          </div>
          <small style="color:var(--muted,#888);">Lo que no tilde queda como lo tenías editado: la IA solo reescribe lo que marques.</small>
        </fieldset>
      </div>
      <div class="card" style="margin-top:16px;">
        <h3>2. Contenido del email (editable)</h3>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
          <div>
            ${textInput('subject', 'Asunto', f.subject, { maxLength: 200 })}
            ${textInput('previewText', 'Texto de vista previa', f.previewText, { maxLength: 300 })}
            ${textInput('heroImageUrl', 'URL de imagen hero', f.heroImageUrl, { maxLength: 500, help: 'Se inserta arriba del cuerpo si el HTML no la menciona. Podés subir una propia abajo.' })}
            <label style="display:flex;flex-direction:column;gap:4px;"><span>HTML del email</span>
              <textarea name="html" rows="12" maxlength="200000" style="width:100%;font-family:monospace;">${escapeHtml(f.html)}</textarea></label>
          </div>
          <div>
            <strong>Vista previa</strong>
            ${previewHtml
              ? `<iframe title="Vista previa del email" srcdoc="${escapeHtml(previewHtml)}" style="width:100%;height:320px;border:1px solid #ccc;background:#fff;"></iframe>`
              : '<div class="alert info">Generá el contenido con IA o escribí el HTML para ver la vista previa.</div>'}
          </div>
        </div>
        <label class="checkbox-label" style="margin-top:8px;">
          <input type="checkbox" name="trackLinkClicks"${f.trackLinkClicks ? ' checked' : ''}> Trackear clics en los links
        </label>
      </div>
      <div class="card" style="margin-top:16px;">
        <h3>3. Destinatarios y remitente</h3>
        <strong>Listas destino</strong>
        ${listsCheckboxes}
        <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:8px;">
          ${textInput('fromAlias', 'Nombre del remitente', f.fromAlias, { maxLength: 120 })}
          ${textInput('fromEmail', 'Email del remitente', f.fromEmail, { maxLength: 200 })}
          ${textInput('replyEmail', 'Email de respuesta', f.replyEmail, { maxLength: 200 })}
        </div>
      </div>
      <div class="card" style="margin-top:16px;">
        <h3>4. Guardar</h3>
        <label class="checkbox-label">
          <input type="checkbox" name="saveAsTemplate"${f.saveAsTemplate ? ' checked' : ''}> Guardar como plantilla
        </label>
        ${textInput('templateName', 'Nombre de la plantilla', f.templateName, { maxLength: 120 })}
        <button type="submit" style="margin-top:8px;">Guardar campaña (borrador, no se envía)</button>
      </div>
    </form>
    <div class="card" style="margin-top:16px;">
      <h3>Subir imagen propia</h3>
      <p>Subí una imagen (máx. ${Math.round(maxUploadBytes() / 1024 / 1024)}MB, formatos de imagen) y usala como hero pegando la URL en el campo correspondiente, o dentro del HTML.</p>
      <form method="POST" action="/admin/mailing-studio/compose/upload" enctype="multipart/form-data" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input type="file" name="file" accept="image/png,image/jpeg,image/webp,image/svg+xml">
        <button type="submit" class="secondary">Subir imagen</button>
      </form>
    </div>
    ${finalizePanel}
  `;
  return layout('Nueva campaña', content, user);
}

// === A/B wizard pages ===

function abStep1Page(user: any, data: { lists: { id: number | string; name: string; count: number }[]; message?: string; isError?: boolean }): string {
  const listOptions = [{ value: '', label: 'Elegí la lista origen…' }]
    .concat(data.lists.map((l) => ({ value: String(l.id), label: `${l.name} (${l.count} contactos)` })));
  const content = `
    <h1>Test A/B ${helpLink('guides/ENVIALOSIMPLE.md')}</h1>
    <p><a href="/admin/mailing-studio">← Volver al Mailing Studio</a></p>
    ${alertHtml(data.message, data.isError)}
    <p><strong>Paso 1 de 2:</strong> elegí la lista origen y el tamaño de la muestra. El resto de los contactos queda reservado para el envío final de la variante ganadora.</p>
    ${data.lists.length ? `
    <form method="POST" action="/admin/mailing-studio/ab" class="card">
      <input type="hidden" name="action" value="step2">
      ${textInput('name', 'Nombre del test', '', { maxLength: 120, placeholder: 'Ej: Promo de otoño' })}
      ${selectHtml('sourceListId', 'Lista origen', listOptions, '')}
      ${selectHtml('samplePct', 'Tamaño de la muestra', SAMPLE_PCT_OPTIONS, '20')}
      <button type="submit" style="margin-top:8px;">Continuar</button>
    </form>` : `<div class="alert info">No hay listas de contactos cargadas. Creá una primero desde Reteia Mailing.</div>`}
  `;
  return layout('Test A/B', content, user);
}

function variantFieldset(letter: 'A' | 'B', v: AbVariantFields): string {
  const g = (k: string) => String((v as any)[k] ?? '');
  const gen = (k: string) => ((v as any)[k] === false ? '' : ' checked');
  const l = letter.toLowerCase();
  return `
    <fieldset class="card" style="margin-top:16px;">
      <legend><strong>Variante ${letter}</strong></legend>
      <label style="display:flex;flex-direction:column;gap:4px;"><span>Brief de la variante ${letter}</span>
        <textarea name="brief${letter}" rows="3" maxlength="4000" style="width:100%;">${escapeHtml(g(`brief${letter}`))}</textarea></label>
      <fieldset style="border:1px solid var(--border,#e2e8f0);border-radius:6px;padding:8px 12px;margin-top:8px;">
        <legend>¿Qué generamos con IA?</legend>
        <div style="display:flex;gap:16px;flex-wrap:wrap;">
          <label class="checkbox-label"><input type="checkbox" name="genSubject${letter}"${gen(`genSubject${letter}`)}> Asunto</label>
          <label class="checkbox-label"><input type="checkbox" name="genPreview${letter}"${gen(`genPreview${letter}`)}> Texto de vista previa</label>
          <label class="checkbox-label"><input type="checkbox" name="genBody${letter}"${gen(`genBody${letter}`)}> Cuerpo del email</label>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
          <button type="submit" formaction="/admin/mailing-studio/ab" formmethod="POST" name="action" value="ai_${l}" class="secondary">Generar variante ${letter} con IA</button>
        </div>
        <small style="color:var(--muted,#888);">Lo que no tilde queda como lo tenías editado.</small>
      </fieldset>
      ${textInput(`subject${letter}`, `Asunto ${letter}`, g(`subject${letter}`), { maxLength: 200 })}
      ${textInput(`preview${letter}`, `Vista previa ${letter}`, g(`preview${letter}`), { maxLength: 300 })}
      <label style="display:flex;flex-direction:column;gap:4px;"><span>HTML de la variante ${letter}</span>
        <textarea name="html${letter}" rows="8" maxlength="200000" style="width:100%;font-family:monospace;">${escapeHtml(g(`html${letter}`))}</textarea></label>
    </fieldset>`;
}

function abStep2Page(user: any, data: { fields: AbVariantFields; message?: string; isError?: boolean }): string {
  const v = data.fields;
  const content = `
    <h1>Test A/B — variantes ${helpLink('guides/ENVIALOSIMPLE.md')}</h1>
    <p><a href="/admin/mailing-studio/ab">← Volver al paso 1</a></p>
    ${alertHtml(data.message, data.isError)}
    <p><strong>Paso 2 de 2:</strong> definí las dos variantes. Podés generar cada una con IA desde su brief, editar todo a mano, y al crear el test se envían ambas a la muestra.</p>
    <form method="POST" action="/admin/mailing-studio/ab">
      ${hiddenFields({ name: v.name || '', sourceListId: v.sourceListId || '', samplePct: v.samplePct || '20' })}
      <div class="card">
        <h3>Datos del test</h3>
        <p><strong>${escapeHtml(v.name || '')}</strong> — muestra del ${escapeHtml(v.samplePct || '20')}% de la lista origen.</p>
        <div style="display:flex;gap:12px;flex-wrap:wrap;">
          ${selectHtml('goalA', 'Objetivo A', GOAL_OPTIONS, (v as any).goalA || '')}
          ${selectHtml('toneA', 'Tono A', TONE_OPTIONS, (v as any).toneA || '')}
          ${selectHtml('ctaA', 'CTA A', CTA_OPTIONS, (v as any).ctaA || '')}
          ${selectHtml('goalB', 'Objetivo B', GOAL_OPTIONS, (v as any).goalB || '')}
          ${selectHtml('toneB', 'Tono B', TONE_OPTIONS, (v as any).toneB || '')}
          ${selectHtml('ctaB', 'CTA B', CTA_OPTIONS, (v as any).ctaB || '')}
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:8px;">
          ${textInput('fromAlias', 'Nombre del remitente', v.fromAlias || '', { maxLength: 120 })}
          ${textInput('fromEmail', 'Email del remitente', v.fromEmail || '', { maxLength: 200 })}
          ${textInput('replyEmail', 'Email de respuesta', v.replyEmail || '', { maxLength: 200 })}
        </div>
      </div>
      ${variantFieldset('A', v)}
      ${variantFieldset('B', v)}
      <div class="card" style="margin-top:16px;">
        <label class="checkbox-label">
          <input type="checkbox" name="confirmSend"> Entiendo que al crear el test se envían las dos variantes a la muestra elegida.
        </label>
        <button type="submit" name="action" value="create" class="danger" style="margin-top:8px;" data-confirm="¿Crear las listas, las dos campañas y enviarlas a la muestra ahora?">Crear test y enviar a la muestra</button>
      </div>
    </form>
  `;
  return layout('Test A/B — variantes', content, user);
}

// === A/B tracking page ===

function abTrackingPage(user: any, data: {
  test: MailingAbTestRow;
  reportA?: { success: boolean; report?: any; error?: string };
  reportB?: { success: boolean; report?: any; error?: string };
  message?: string;
  isError?: boolean;
}): string {
  const t = data.test;
  const metric = (rep: any, fn: (r: any) => number): string => {
    if (!rep?.success || !rep.report) return 'sin datos aún';
    const value = fn(rep.report);
    return Number.isFinite(value) ? String(value) : 'sin datos aún';
  };
  const row = (label: string, fn: (r: any) => number) => `
    <tr><td>${label}</td><td>${metric(data.reportA, fn)}</td><td>${metric(data.reportB, fn)}</td></tr>`;
  const repA = data.reportA?.report;
  const repB = data.reportB?.report;
  const readsA = repA ? (repA.performance?.uniqueReads ?? repA.performance?.reads ?? 0) : 0;
  const readsB = repB ? (repB.performance?.uniqueReads ?? repB.performance?.reads ?? 0) : 0;
  const suggestion = readsA === readsB ? '' : readsA > readsB ? 'a' : 'b';
  const winnerForm = t.winner_campaign_id
    ? `<div class="alert success">La variante ganadora ya fue enviada al resto (campaña #${escapeHtml(t.winner_campaign_id)}).</div>`
    : `
      <form method="POST" action="/admin/mailing-studio/ab/${encodeURIComponent(t.slug)}/winner" class="card" style="margin-top:16px;" data-confirm="¿Declarar ganadora la variante elegida y enviarla a TODO el resto de la lista? Esta acción dispara el envío real y no se puede deshacer.">
        <h3>Declarar ganador y enviar al resto</h3>
        ${selectHtml('winner', 'Variante ganadora', [
          { value: 'a', label: `Variante A${suggestion === 'a' ? ' (sugerida: más aperturas)' : ''}` },
          { value: 'b', label: `Variante B${suggestion === 'b' ? ' (sugerida: más aperturas)' : ''}` },
        ], suggestion || 'a')}
        <button type="submit" class="danger" style="margin-top:8px;">Declarar ganador y enviar al resto</button>
      </form>`;
  const content = `
    <h1>Test A/B: ${escapeHtml(t.name)} ${helpLink('guides/ENVIALOSIMPLE.md')}</h1>
    <p><a href="/admin/mailing-studio/ab">← Volver a Tests A/B</a></p>
    ${alertHtml(data.message, data.isError)}
    <p>Muestra del ${t.sample_pct}% de la lista origen. Campañas: A #${escapeHtml(t.campaign_a_id)} · B #${escapeHtml(t.campaign_b_id)}.</p>
    <div class="card">
      <h3>Comparativa</h3>
      <table>
        <thead><tr><th>Métrica</th><th>Variante A</th><th>Variante B</th></tr></thead>
        <tbody>
          ${row('Enviados', (r) => r.delivery?.total ?? 0)}
          ${row('Entregados', (r) => r.delivery?.delivered ?? 0)}
          ${row('Aperturas únicas', (r) => r.performance?.uniqueReads ?? 0)}
          ${row('Clics únicos', (r) => r.performance?.uniqueClicks ?? 0)}
          ${row('Rebotes', (r) => r.delivery?.bounces?.total ?? 0)}
          ${row('Desuscripciones', (r) => r.performance?.unsubscriptions?.total ?? 0)}
        </tbody>
      </table>
      <p><a href="/admin/mailing-studio/tracking/${encodeURIComponent(t.campaign_a_id)}">Seguimiento detallado de A</a> · <a href="/admin/mailing-studio/tracking/${encodeURIComponent(t.campaign_b_id)}">Seguimiento detallado de B</a></p>
    </div>
    ${winnerForm}
  `;
  return layout(`Test A/B: ${t.name}`, content, user);
}

// === Campaign tracking page ===

function trackingPage(user: any, data: {
  campaignId: string;
  statusResult?: { success: boolean; canSend?: boolean; errors?: string[]; warnings?: string[]; error?: string };
  reportResult?: { success: boolean; report?: any; error?: string };
  events: { id: number; type: string; email: string | null; reason: string | null; received_at: string }[];
  message?: string;
  isError?: boolean;
}): string {
  const rep = data.reportResult?.report;
  const bar = (label: string, value: number, max: number) => {
    const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
    return `<div style="margin:6px 0;">
      <div style="display:flex;justify-content:space-between;"><span>${escapeHtml(label)}</span><strong>${value}</strong></div>
      <div style="background:#e5e7eb;border-radius:4px;height:10px;"><div style="background:var(--accent,#7C3AED);border-radius:4px;height:10px;width:${pct}%;"></div></div>
    </div>`;
  };
  const status = data.statusResult;
  const content = `
    <h1>Seguimiento de campaña #${escapeHtml(data.campaignId)} ${helpLink('guides/ENVIALOSIMPLE.md')}</h1>
    <p><a href="/admin/settings/envialosimple/campaigns">← Volver a campañas</a></p>
    ${alertHtml(data.message, data.isError)}
    ${status ? (status.success ? `
      <div class="card">
        <h3>Estado</h3>
        <p>${status.canSend ? 'La campaña puede enviarse.' : 'La campaña no puede enviarse en este momento.'}</p>
        ${status.errors?.length ? `<div class="alert error"><ul>${status.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul></div>` : ''}
        ${status.warnings?.length ? `<div class="alert info"><ul>${status.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>` : ''}
      </div>` : `<div class="alert error">No se pudo consultar el estado: ${escapeHtml(status.error || 'Error desconocido')}</div>`) : ''}
    ${data.reportResult ? (data.reportResult.success && rep ? `
      <div class="card" style="margin-top:16px;">
        <h3>Métricas${rep.campaign?.name ? ` — ${escapeHtml(rep.campaign.name)}` : ''}</h3>
        ${bar('Enviados', rep.delivery?.total ?? 0, rep.delivery?.totalAudience || rep.delivery?.total || 1)}
        ${bar('Entregados', rep.delivery?.delivered ?? 0, rep.delivery?.total || 1)}
        ${bar('Aperturas únicas', rep.performance?.uniqueReads ?? 0, rep.delivery?.delivered || 1)}
        ${bar('Clics únicos', rep.performance?.uniqueClicks ?? 0, rep.delivery?.delivered || 1)}
        ${bar('Rebotes', rep.delivery?.bounces?.total ?? 0, rep.delivery?.total || 1)}
        ${bar('Desuscripciones', rep.performance?.unsubscriptions?.total ?? 0, rep.delivery?.delivered || 1)}
        <p><small>Enviados: ${rep.delivery?.total ?? 0} · Audiencia total: ${rep.delivery?.totalAudience ?? 0} · Pendientes: ${rep.delivery?.pending ?? 0} · Quejas: ${rep.performance?.complaints ?? 0}</small></p>
      </div>` : `<div class="alert info">Todavía no hay métricas para esta campaña${data.reportResult.error ? `: ${escapeHtml(data.reportResult.error)}` : ''}.</div>`) : ''}
    <div class="card" style="margin-top:16px;">
      <h3>Eventos recibidos (webhooks)</h3>
      ${data.events.length ? `
        <table>
          <thead><tr><th>Fecha</th><th>Tipo</th><th>Email</th><th>Motivo</th></tr></thead>
          <tbody>
            ${data.events.map((e) => `<tr><td>${escapeHtml(e.received_at)}</td><td>${escapeHtml(e.type)}</td><td>${escapeHtml(e.email || '-')}</td><td>${escapeHtml(e.reason || '-')}</td></tr>`).join('')}
          </tbody>
        </table>` : '<div class="alert info">Sin eventos todavía: los eventos aparecen cuando el servicio de mailing notifica aperturas, rebotes, etc.</div>'}
    </div>
  `;
  return layout(`Seguimiento campaña #${data.campaignId}`, content, user);
}

// === Route registration ===

export function registerMailingStudioRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  /** requireApiKey - Shared guard: every studio action needs the mailing key. */
  const requireApiKey = (c: any) => {
    const cfg = getEnvialoSimpleConfig();
    if (!cfg.apiKey) {
      return { error: renderHtml(c, composePage(c.get('user') || {}, {
        fields: DEFAULT_COMPOSE,
        lists: [],
        templates: [],
        message: 'Configurá primero la API key de Reteia Mailing (Marketing → Reteia Mailing).', // CW-202: real sidebar group is "Marketing", not "Configuración".
        isError: true,
      }), 400) };
    }
    return { cfg };
  };

  /** loadComposeData - Lists + profile defaults + templates for the editor. */
  const loadComposeData = async (user: any, apiKey: string) => {
    const listsResult = await fetchAllLists(apiKey);
    let fromEmail = '';
    let fromAlias = '';
    const profile = await testEnvialoSimpleConnection(apiKey);
    if (profile.success && profile.profile) {
      fromEmail = profile.profile.email || '';
      fromAlias = profile.profile.name || '';
    }
    let templates: { id: number | string; name: string }[] = [];
    try {
      templates = listMailingTemplates(tenantOf(user) || '') || [];
    } catch (err: any) {
      logger.warn('[mailing-studio] no se pudieron listar plantillas:', err?.message || String(err));
    }
    return {
      lists: listsResult.success ? listsResult.lists : [],
      listsError: listsResult.success ? undefined : listsResult.error,
      fromEmail,
      fromAlias,
      templates,
    };
  };

  /** renderCompose - Shared editor renderer used by GET and every re-render. */
  const renderCompose = async (c: any, user: any, fields: ComposeFields, extras: Record<string, unknown> = {}, status = 200) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const data = await loadComposeData(user, guard.cfg.apiKey);
    return renderHtml(c, composePage(user, {
      fields: {
        ...fields,
        fromEmail: fields.fromEmail || data.fromEmail,
        fromAlias: fields.fromAlias || data.fromAlias,
        replyEmail: fields.replyEmail || data.fromEmail,
      },
      lists: data.lists,
      listsError: data.listsError,
      templates: data.templates,
      ...extras,
    }), status);
  };

  // --- Hub ---
  app.get('/admin/mailing-studio', requireAuth(async (c: any, user: any) => {
    return renderHtml(c, mailingStudioHubPage(user, {
      message: c.req.query('message') || undefined,
      isError: c.req.query('error') === '1',
    }));
  }, 'settings.view'));

  // --- Compose: editor ---
  app.get('/admin/mailing-studio/compose', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const fields: ComposeFields = { ...DEFAULT_COMPOSE };
    for (const k of ['created', 'subject', 'previewText', 'html', 'heroImageUrl', 'name'] as const) {
      const v = c.req.query(k);
      if (v) fields[k] = v;
    }
    const templateId = c.req.query('template') || '';
    if (templateId && templateId !== '1') {
      const tplId = Number(templateId);
      if (!Number.isInteger(tplId) || tplId <= 0) {
        return renderCompose(c, user, fields, { message: 'Id de plantilla inválido.', isError: true }, 400);
      }
      try {
        const tpl = getMailingTemplate(tplId, tenantOf(user) || '');
        if (tpl) {
          fields.subject = tpl.subject || '';
          fields.previewText = tpl.preview_text || '';
          fields.html = tpl.html || '';
          return renderCompose(c, user, fields, { message: `Plantilla «${tpl.name}» cargada. Revisá y guardá la campaña.` });
        }
        return renderCompose(c, user, fields, { message: 'No se encontró la plantilla.', isError: true }, 404);
      } catch (err: any) {
        logger.warn('[mailing-studio] error cargando plantilla:', err?.message || String(err));
        return renderCompose(c, user, fields, { message: 'No se pudo cargar la plantilla.', isError: true }, 400);
      }
    }
    return renderCompose(c, user, fields, {
      message: c.req.query('message') || undefined,
      isError: c.req.query('error') === '1',
      testOk: c.req.query('testOk') === '1',
    });
  }, 'settings.view'));

  // --- Compose: AI generation (re-renders the editor with the generated fields) ---
  app.post('/admin/mailing-studio/compose/ai', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const body = await c.req.parseBody({ all: true });
    const parsed = parseFormBody(body as Record<string, unknown>, composeFieldsSchema);
    if (!parsed.success) {
      return renderCompose(c, user, DEFAULT_COMPOSE, { message: parsed.errors.join('; '), isError: true }, 422);
    }
    const f = parsed.data;
    if (!f.genSubject && !f.genPreview && !f.genBody && !f.genHero) {
      return renderCompose(c, user, f, { message: 'Elegí al menos qué generar: asunto, vista previa, cuerpo o imagen hero.', isError: true }, 422);
    }
    if (!f.brief.trim()) {
      return renderCompose(c, user, f, { message: 'Contanos de qué trata la campaña (brief) antes de generar con IA.', isError: true }, 422);
    }
    const out: ComposeFields = { ...f };
    const generatedParts: string[] = [];
    if (f.genSubject || f.genPreview || f.genBody) {
      const brand = getBrand();
      const generated = await generateCampaignWithAI({
        brief: f.brief,
        goal: f.goal || undefined,
        tone: f.tone || undefined,
        ctaLabel: f.ctaLabel || undefined,
        companyName: brand.company_name || undefined,
        brandColor: brand.primary_color || undefined,
      });
      if (f.genSubject) { out.subject = generated.subject || out.subject; generatedParts.push('asunto'); }
      if (f.genPreview) { out.previewText = generated.previewText || out.previewText; generatedParts.push('vista previa'); }
      if (f.genBody) { out.html = generated.html || out.html; generatedParts.push('cuerpo'); }
    }
    if (f.genHero) {
      const heroPrompt = `${f.brief}. Imagen hero para encabezado de email de marketing, estilo profesional. ${getBrandForImagePrompt()}`.slice(0, 800);
      const hero = await generateCampaignHeroImage(heroPrompt);
      if (!hero.success || !hero.url) {
        return renderCompose(c, user, f, { message: `No se pudo generar la imagen: ${hero.error || 'Error desconocido'}`, isError: true }, 400);
      }
      out.heroImageUrl = hero.url;
      generatedParts.push('imagen hero');
    }
    return renderCompose(c, user, out, {
      message: `Generado con IA: ${generatedParts.join(', ')}. Lo demás quedó como lo tenías.`,
    });
  }, 'settings.edit'));

  // --- Compose: AI hero image ---
  app.post('/admin/mailing-studio/compose/hero', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const body = await c.req.parseBody({ all: true });
    const parsed = parseFormBody(body as Record<string, unknown>, composeFieldsSchema);
    if (!parsed.success) {
      return renderCompose(c, user, DEFAULT_COMPOSE, { message: parsed.errors.join('; '), isError: true }, 422);
    }
    const f = parsed.data;
    const brief = f.brief.trim() || f.subject.trim() || f.name.trim();
    if (!brief) {
      return renderCompose(c, user, f, { message: 'Necesitamos el brief (o al menos el asunto) para generar la imagen hero.', isError: true }, 422);
    }
    const prompt = `${brief}. Imagen hero para encabezado de email de marketing, estilo profesional. ${getBrandForImagePrompt()}`.slice(0, 800);
    const result = await generateCampaignHeroImage(prompt);
    if (!result.success || !result.url) {
      return renderCompose(c, user, f, { message: `No se pudo generar la imagen: ${result.error || 'Error desconocido'}`, isError: true }, 400);
    }
    return renderCompose(c, user, { ...f, heroImageUrl: result.url }, { message: 'Imagen hero generada: quedó cargada en el campo hero y en la vista previa.' });
  }, 'settings.edit'));

  // --- Compose: own image upload (multipart, redirects back with the public URL) ---
  app.post('/admin/mailing-studio/compose/upload', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    let form: Record<string, unknown>;
    try {
      form = await c.req.parseBody();
    } catch {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { message: 'Request inválido (se esperaba multipart/form-data).', error: '1' });
    }
    const file = form.file;
    if (!file || typeof file === 'string') {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { message: 'Elegí un archivo de imagen.', error: '1' });
    }
    try {
      const path = await saveUploadedFile(file as File, 'image');
      return redirectWithQuery(c, '/admin/mailing-studio/compose', {
        heroImageUrl: path,
        message: `Imagen subida: ${path}. Quedó cargada como hero; también podés pegarla dentro del HTML.`,
      });
    } catch (err) {
      const msg = err instanceof UploadError ? err.message : 'Error al guardar el archivo.';
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { message: msg, error: '1' });
    }
  }, 'settings.edit'));

  // --- Compose: push a local template to the mailing service ---
  app.post('/admin/mailing-studio/compose/push-template', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, templateActionSchema);
    if (!parsed.success) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { message: parsed.errors.join('; '), error: '1' });
    }
    const tplId = Number(parsed.data.id);
    if (!Number.isInteger(tplId) || tplId <= 0) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { message: 'Id de plantilla inválido.', error: '1' });
    }
    const result = await pushTemplateToEnvialoSimple(tenantOf(user) || '', tplId, guard.cfg.apiKey);
    return redirectWithQuery(c, '/admin/mailing-studio/compose', result.success
      ? { message: 'Plantilla subida a Reteia Mailing.' }
      : { message: `No se pudo subir la plantilla: ${result.error || 'Error desconocido'}`, error: '1' });
  }, 'settings.edit'));

  // --- Compose: save draft campaign (never sends) ---
  app.post('/admin/mailing-studio/compose/save', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const body = await c.req.parseBody({ all: true });
    const parsed = parseFormBody(body as Record<string, unknown>, composeFieldsSchema);
    if (!parsed.success) {
      return renderCompose(c, user, DEFAULT_COMPOSE, { message: parsed.errors.join('; '), isError: true }, 422);
    }
    const f = parsed.data;
    if (!f.name.trim() || !f.subject.trim() || !f.html.trim()) {
      return renderCompose(c, user, f, { message: 'Completá al menos el nombre, el asunto y el HTML del email.', isError: true }, 422);
    }
    if (!f.mailListsIds.length) {
      return renderCompose(c, user, f, { message: 'Elegí al menos una lista destino.', isError: true }, 422);
    }
    const content = finalizeEmailHtml(f.html, f.heroImageUrl, originOf(c));
    const result = await createCampaign(guard.cfg.apiKey, {
      name: f.name,
      subject: f.subject,
      previewText: f.previewText || undefined,
      fromAlias: f.fromAlias || undefined,
      fromEmail: f.fromEmail || undefined,
      replyEmail: f.replyEmail || undefined,
      mailListsIds: f.mailListsIds,
      content,
      trackLinkClicks: f.trackLinkClicks,
    });
    if (!result.success) {
      return renderCompose(c, user, f, { message: `No se pudo guardar la campaña: ${result.error || 'Error desconocido'}`, isError: true }, 400);
    }
    let message = `Campaña «${f.name}» guardada como borrador en Reteia Mailing.`;
    if (f.saveAsTemplate) {
      if (!f.templateName.trim()) {
        message += ' No se guardó plantilla: falta el nombre.';
      } else {
        try {
          saveMailingTemplate(tenantOf(user) || '', {
            name: f.templateName.trim(),
            subject: f.subject,
            previewText: f.previewText,
            html: f.html,
          });
          message += ` Plantilla «${f.templateName.trim()}» guardada.`;
        } catch (err: any) {
          logger.warn('[mailing-studio] error guardando plantilla:', err?.message || String(err));
          message += ' No se pudo guardar la plantilla.';
        }
      }
    }
    audit(c, 'create', 'mailing_studio_campaign', String(result.id ?? ''), `Campaña de Mailing Studio guardada como borrador: ${f.name}`);
    return redirectWithQuery(c, '/admin/mailing-studio/compose', {
      created: String(result.id ?? ''),
      name: f.name,
      subject: f.subject,
      previewText: f.previewText,
      html: f.html,
      heroImageUrl: f.heroImageUrl,
      message,
    });
  }, 'settings.edit'));

  // --- Compose: mandatory test send to the logged user's email ---
  app.post('/admin/mailing-studio/compose/test-send', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, composeFieldsSchema);
    if (!parsed.success || !parsed.data.created) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { message: 'Guardá primero la campaña antes de enviar el test.', error: '1' });
    }
    const f = parsed.data;
    const testEmail = (user.email || (String(user.username || '').includes('@') ? user.username : '')) as string;
    if (!testEmail) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { created: f.created, message: 'Tu usuario no tiene email configurado: no podemos enviarte el test.', error: '1' });
    }
    // EnvíoSimple has no test-send endpoint: we send the real campaign to a
    // throwaway single-contact list named TEST-<campaign>, per owner rule.
    const testListName = `TEST-${slugOf(f.name || `campana-${f.created}`)}`;
    const lists = await fetchAllLists(guard.cfg.apiKey);
    if (!lists.success) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { created: f.created, message: `No se pudo preparar el test: ${lists.error}`, error: '1' });
    }
    const testList = await ensureList(guard.cfg.apiKey, testListName, lists.lists);
    if (!testList.success) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { created: f.created, message: `No se pudo crear la lista de test: ${testList.error}`, error: '1' });
    }
    const contact = await createContact(guard.cfg.apiKey, testEmail);
    if (!contact.success) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { created: f.created, message: `No se pudo crear el contacto de test: ${contact.error}`, error: '1' });
    }
    const subscribed = await subscribeContacts(guard.cfg.apiKey, [String(contact.contact?.id ?? '')], testList.id);
    if (!subscribed.success) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { created: f.created, message: `No se pudo suscribir tu email a la lista de test: ${subscribed.error}`, error: '1' });
    }
    const testCampaign = await createCampaign(guard.cfg.apiKey, {
      name: `TEST-${f.name}`.slice(0, 120),
      subject: `TEST: ${f.subject}`.slice(0, 200),
      previewText: f.previewText || undefined,
      fromAlias: f.fromAlias || undefined,
      fromEmail: f.fromEmail || undefined,
      replyEmail: f.replyEmail || undefined,
      mailListsIds: [testList.id],
      content: finalizeEmailHtml(f.html, f.heroImageUrl, originOf(c)),
      trackLinkClicks: false,
    });
    if (!testCampaign.success) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { created: f.created, message: `No se pudo crear la campaña de test: ${testCampaign.error}`, error: '1' });
    }
    const sent = await sendCampaign(guard.cfg.apiKey, { id: String(testCampaign.id ?? ''), sendNow: true });
    if (!sent.success) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { created: f.created, message: `La campaña de test no pudo enviarse: ${sent.error}`, error: '1' });
    }
    audit(c, 'create', 'mailing_studio_test', String(testCampaign.id ?? ''), `Test de envío de campaña ${f.created} a ${testEmail}`);
    return redirectWithQuery(c, '/admin/mailing-studio/compose', {
      created: f.created,
      testOk: '1',
      name: f.name, subject: f.subject, previewText: f.previewText, html: f.html, heroImageUrl: f.heroImageUrl,
      message: `Test enviado OK a ${testEmail} (lista «${testListName}»). Ya podés enviar o programar la campaña real.`,
    });
  }, 'settings.edit'));

  // --- Compose: send / schedule (only meaningful after a successful test) ---
  app.post('/admin/mailing-studio/compose/send', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, campaignSendSchema);
    if (!parsed.success) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { message: parsed.errors.join('; '), error: '1' });
    }
    const { created, mode, sendDate } = parsed.data;
    if (mode === 'schedule' && !sendDate) {
      return redirectWithQuery(c, '/admin/mailing-studio/compose', { created, message: 'Elegí fecha y hora para programar el envío.', error: '1' });
    }
    // Pre-flight check with friendly errors before any real send.
    const statusResult = await getCampaignStatus(guard.cfg.apiKey, created);
    if (!statusResult.success) {
      return renderCompose(c, user, { ...DEFAULT_COMPOSE, created }, { statusResult, message: 'No se pudo verificar el estado de la campaña.', isError: true }, 400);
    }
    if (statusResult.errors && statusResult.errors.length > 0) {
      return renderCompose(c, user, { ...DEFAULT_COMPOSE, created }, { statusResult, message: 'La campaña tiene errores que hay que resolver antes de enviarla.', isError: true }, 400);
    }
    let apiSendDate = sendDate || undefined;
    if (apiSendDate) {
      apiSendDate = apiSendDate.replace('T', ' ');
      if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(apiSendDate)) apiSendDate = `${apiSendDate}:00`;
    }
    const result = await sendCampaign(guard.cfg.apiKey, { id: created, sendNow: mode === 'now', sendDate: apiSendDate });
    if (!result.success) {
      return renderCompose(c, user, { ...DEFAULT_COMPOSE, created }, { statusResult, message: `No se pudo enviar la campaña: ${result.error || 'Error desconocido'}`, isError: true }, 400);
    }
    const warningsNote = statusResult.warnings?.length ? ` Advertencias: ${statusResult.warnings.join(' · ')}` : '';
    audit(c, 'update', 'mailing_studio_campaign', created, mode === 'now' ? 'Campaña de Mailing Studio enviada' : `Campaña de Mailing Studio programada para ${sendDate}`);
    return redirectWithQuery(c, '/admin/mailing-studio/compose', {
      created,
      message: (mode === 'now' ? 'Campaña enviada.' : `Campaña programada para el ${sendDate}.`) + warningsNote,
    });
  }, 'settings.edit'));

  // --- A/B wizard ---
  app.get('/admin/mailing-studio/ab', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const lists = await fetchAllLists(guard.cfg.apiKey);
    return renderHtml(c, abStep1Page(user, {
      lists: lists.success ? lists.lists : [],
      message: c.req.query('message') || undefined,
      isError: c.req.query('error') === '1',
    }), lists.success ? 200 : 400);
  }, 'settings.view'));

  app.post('/admin/mailing-studio/ab', requireAuth(async (c: any, user: any) => {
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const body = await c.req.parseBody({ all: true });

    // Peek at the action to pick the right schema (step2 only needs paso 1).
    const action = String((body as Record<string, unknown>).action || '');
    if (action === 'step2') {
      const parsed = parseFormBody(body as Record<string, unknown>, abStep1Schema);
      if (!parsed.success) {
        return renderHtml(c, abStep1Page(user, { lists: [], message: parsed.errors.join('; '), isError: true }), 422);
      }
      return renderHtml(c, abStep2Page(user, {
        fields: {
          ...parsed.data,
          briefA: '', briefB: '', goalA: '', goalB: '', toneA: '', toneB: '', ctaA: '', ctaB: '',
          subjectA: '', subjectB: '', previewA: '', previewB: '', htmlA: '', htmlB: '',
          fromAlias: '', fromEmail: '', replyEmail: '',
          genSubjectA: true, genPreviewA: true, genBodyA: true,
          genSubjectB: true, genPreviewB: true, genBodyB: true,
        } as AbVariantFields,
      }));
    }

    const parsed = parseFormBody(body as Record<string, unknown>, abActionSchema);
    if (!parsed.success) {
      return renderHtml(c, abStep1Page(user, { lists: [], message: parsed.errors.join('; '), isError: true }), 422);
    }
    const v = parsed.data as AbVariantFields;
    const lists = await fetchAllLists(guard.cfg.apiKey);
    if (!lists.success) {
      return renderHtml(c, abStep1Page(user, { lists: [], message: `No se pudieron cargar las listas: ${lists.error}`, isError: true }), 400);
    }

    // AI generation for one variant (re-renders step 2 with that variant filled).
    if (v.action === 'ai_a' || v.action === 'ai_b') {
      const letter = v.action === 'ai_a' ? 'A' : 'B';
      const genSubject = (v as any)[`genSubject${letter}`] !== false;
      const genPreview = (v as any)[`genPreview${letter}`] !== false;
      const genBody = (v as any)[`genBody${letter}`] !== false;
      if (!genSubject && !genPreview && !genBody) {
        return renderHtml(c, abStep2Page(user, { fields: v, message: `Elegí al menos qué generar de la variante ${letter}: asunto, vista previa o cuerpo.`, isError: true }), 422);
      }
      const brief = (v as any)[`brief${letter}`]?.trim();
      if (!brief) {
        return renderHtml(c, abStep2Page(user, { fields: v, message: `Contanos de qué trata la variante ${letter} antes de generar.`, isError: true }), 422);
      }
      const brand = getBrand();
      const generated = await generateCampaignWithAI({
        brief,
        goal: (v as any)[`goal${letter}`] || undefined,
        tone: (v as any)[`tone${letter}`] || undefined,
        ctaLabel: (v as any)[`cta${letter}`] || undefined,
        companyName: brand.company_name || undefined,
        brandColor: brand.primary_color || undefined,
      });
      const parts: string[] = [];
      const next: AbVariantFields = { ...v };
      if (genSubject) { (next as any)[`subject${letter}`] = generated.subject || (v as any)[`subject${letter}`]; parts.push('asunto'); }
      if (genPreview) { (next as any)[`preview${letter}`] = generated.previewText || (v as any)[`preview${letter}`]; parts.push('vista previa'); }
      if (genBody) { (next as any)[`html${letter}`] = generated.html || (v as any)[`html${letter}`]; parts.push('cuerpo'); }
      return renderHtml(c, abStep2Page(user, {
        fields: next,
        message: `Variante ${letter} generada con IA (${parts.join(', ')}): revisala y editá la otra variante.`,
      }));
    }

    // action === 'create'
    if (!v.confirmSend) {
      return renderHtml(c, abStep2Page(user, { fields: v, message: 'Marcá la confirmación para crear el test y enviar la muestra.', isError: true }), 422);
    }
    if (!v.subjectA.trim() || !v.htmlA.trim() || !v.subjectB.trim() || !v.htmlB.trim()) {
      return renderHtml(c, abStep2Page(user, { fields: v, message: 'Ambas variantes necesitan asunto y HTML (generalos con IA o escribilos a mano).', isError: true }), 422);
    }
    const slug = slugOf(v.name);
    const tenantId = tenantOf(user);
    const existing = db.prepare('SELECT * FROM mailing_ab_tests WHERE slug = ? AND tenant_id IS ?').get(slug, tenantId) as MailingAbTestRow | undefined;
    if (existing) {
      return redirectWithQuery(c, `/admin/mailing-studio/ab/${encodeURIComponent(slug)}`, {
        message: `Ya existe un test «${v.name}»: te llevamos a su seguimiento.`,
      });
    }

    // Idempotent lists: reuse AB-<slug>-A/-B/-RESTO when they already exist.
    const listA = await ensureList(guard.cfg.apiKey, `AB-${slug}-A`, lists.lists);
    if (!listA.success) return renderHtml(c, abStep2Page(user, { fields: v, message: `No se pudo crear la lista A: ${listA.error}`, isError: true }), 400);
    const listB = await ensureList(guard.cfg.apiKey, `AB-${slug}-B`, lists.lists);
    if (!listB.success) return renderHtml(c, abStep2Page(user, { fields: v, message: `No se pudo crear la lista B: ${listB.error}`, isError: true }), 400);
    const listRest = await ensureList(guard.cfg.apiKey, `AB-${slug}-RESTO`, lists.lists);
    if (!listRest.success) return renderHtml(c, abStep2Page(user, { fields: v, message: `No se pudo crear la lista del resto: ${listRest.error}`, isError: true }), 400);

    // Round-robin split of the source list contacts.
    const source = await fetchAllContacts(guard.cfg.apiKey, v.sourceListId);
    if (!source.success) {
      return renderHtml(c, abStep2Page(user, { fields: v, message: `No se pudieron leer los contactos de la lista origen: ${source.error}`, isError: true }), 400);
    }
    if (!source.contacts.length) {
      return renderHtml(c, abStep2Page(user, { fields: v, message: 'La lista origen no tiene contactos.', isError: true }), 422);
    }
    const sampleSize = Math.min(source.contacts.length, Math.ceil((source.contacts.length * Number(v.samplePct)) / 100));
    const sample = source.contacts.slice(0, sampleSize);
    const rest = source.contacts.slice(sampleSize);
    const idsA = sample.filter((_, i) => i % 2 === 0).map((ct) => String(ct.id));
    const idsB = sample.filter((_, i) => i % 2 === 1).map((ct) => String(ct.id));
    const idsRest = rest.map((ct) => String(ct.id));
    for (const [ids, listId, label] of [[idsA, listA.id, 'A'], [idsB, listB.id, 'B'], [idsRest, listRest.id, 'resto']] as const) {
      if (!ids.length) continue;
      const sub = await subscribeAll(guard.cfg.apiKey, ids, listId);
      if (!sub.success) {
        return renderHtml(c, abStep2Page(user, { fields: v, message: `No se pudieron suscribir contactos a la lista ${label}: ${sub.error}`, isError: true }), 400);
      }
    }

    // Create and send both variant campaigns (tracking enabled, per spec).
    const baseUrl = originOf(c);
    const variantCampaign = async (letter: 'A' | 'B', listId: string) => {
      const subject = letter === 'A' ? v.subjectA : v.subjectB;
      const preview = letter === 'A' ? v.previewA : v.previewB;
      const html = letter === 'A' ? v.htmlA : v.htmlB;
      const createdCampaign = await createCampaign(guard.cfg.apiKey, {
        name: `AB-${slug}-${letter}`,
        subject,
        previewText: preview || undefined,
        fromAlias: v.fromAlias || undefined,
        fromEmail: v.fromEmail || undefined,
        replyEmail: v.replyEmail || undefined,
        mailListsIds: [listId],
        content: finalizeEmailHtml(html, '', baseUrl),
        trackLinkClicks: true,
      });
      if (!createdCampaign.success) return { success: false as const, error: createdCampaign.error };
      const sent = await sendCampaign(guard.cfg.apiKey, { id: String(createdCampaign.id ?? ''), sendNow: true });
      if (!sent.success) return { success: false as const, error: sent.error };
      return { success: true as const, id: String(createdCampaign.id ?? '') };
    };
    const campaignA = await variantCampaign('A', listA.id);
    if (!campaignA.success) return renderHtml(c, abStep2Page(user, { fields: v, message: `La variante A no pudo crearse/enviarse: ${campaignA.error}`, isError: true }), 400);
    const campaignB = await variantCampaign('B', listB.id);
    if (!campaignB.success) return renderHtml(c, abStep2Page(user, { fields: v, message: `La variante B no pudo crearse/enviarse: ${campaignB.error}`, isError: true }), 400);

    db.prepare(`
      INSERT INTO mailing_ab_tests
        (slug, tenant_id, name, source_list_id, sample_pct, list_a_id, list_b_id, rest_list_id,
         campaign_a_id, campaign_b_id, subject_a, preview_a, html_a, subject_b, preview_b, html_b,
         from_alias, from_email, reply_email)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug, tenantId, v.name, v.sourceListId, Number(v.samplePct),
      listA.id, listB.id, listRest.id,
      campaignA.id, campaignB.id,
      v.subjectA, v.previewA, v.htmlA, v.subjectB, v.previewB, v.htmlB,
      v.fromAlias, v.fromEmail, v.replyEmail,
    );
    audit(c, 'create', 'mailing_ab_test', slug, `Test A/B «${v.name}» creado y enviado a la muestra del ${v.samplePct}% (${idsA.length}+${idsB.length} contactos; resto: ${idsRest.length})`);
    return redirectWithQuery(c, `/admin/mailing-studio/ab/${encodeURIComponent(slug)}`, {
      message: `Test creado: variantes enviadas a ${idsA.length + idsB.length} contactos de la muestra. El resto quedó reservado para la ganadora.`,
    });
  }, 'settings.edit'));

  // --- A/B tracking ---
  app.get('/admin/mailing-studio/ab/:slug', requireAuth(async (c: any, user: any) => {
    const slug = c.req.param('slug');
    const row = db.prepare('SELECT * FROM mailing_ab_tests WHERE slug = ? AND tenant_id IS ?').get(slug, tenantOf(user)) as MailingAbTestRow | undefined;
    if (!row) {
      return renderHtml(c, layout('Test A/B no encontrado', `
        <h1>Test A/B no encontrado</h1>
        <p><a href="/admin/mailing-studio/ab">← Volver a Tests A/B</a></p>
        <div class="alert info">No existe un test A/B con ese nombre para tu tenant.</div>
      `, user), 404);
    }
    const guard = requireApiKey(c);
    let reportA: { success: boolean; report?: any; error?: string } | undefined;
    let reportB: { success: boolean; report?: any; error?: string } | undefined;
    if (!('error' in guard)) {
      [reportA, reportB] = await Promise.all([
        getCampaignReport(guard.cfg.apiKey, row.campaign_a_id),
        getCampaignReport(guard.cfg.apiKey, row.campaign_b_id),
      ]);
    }
    return renderHtml(c, abTrackingPage(user, {
      test: row,
      reportA,
      reportB,
      message: c.req.query('message') || undefined,
      isError: c.req.query('error') === '1',
    }));
  }, 'settings.view'));

  // --- A/B: declare winner and send it to the rest ---
  app.post('/admin/mailing-studio/ab/:slug/winner', requireAuth(async (c: any, user: any) => {
    const slug = c.req.param('slug');
    const row = db.prepare('SELECT * FROM mailing_ab_tests WHERE slug = ? AND tenant_id IS ?').get(slug, tenantOf(user)) as MailingAbTestRow | undefined;
    if (!row) {
      return redirectWithQuery(c, '/admin/mailing-studio/ab', { message: 'No existe un test A/B con ese nombre.', error: '1' });
    }
    if (row.winner_campaign_id) {
      return redirectWithQuery(c, `/admin/mailing-studio/ab/${encodeURIComponent(slug)}`, { message: 'La variante ganadora ya fue enviada al resto anteriormente.' });
    }
    const guard = requireApiKey(c);
    if ('error' in guard) return guard.error as Response;
    const body = await c.req.parseBody();
    const parsed = parseFormBody(body as Record<string, unknown>, abWinnerSchema);
    if (!parsed.success) {
      return redirectWithQuery(c, `/admin/mailing-studio/ab/${encodeURIComponent(slug)}`, { message: parsed.errors.join('; '), error: '1' });
    }
    const winner = parsed.data.winner;
    const subject = winner === 'a' ? row.subject_a : row.subject_b;
    const preview = winner === 'a' ? row.preview_a : row.preview_b;
    const html = winner === 'a' ? row.html_a : row.html_b;
    const created = await createCampaign(guard.cfg.apiKey, {
      name: `AB-${slug}-RESTO`,
      subject,
      previewText: preview || undefined,
      fromAlias: row.from_alias || undefined,
      fromEmail: row.from_email || undefined,
      replyEmail: row.reply_email || undefined,
      mailListsIds: [row.rest_list_id],
      content: finalizeEmailHtml(html, '', originOf(c)),
      trackLinkClicks: true,
    });
    if (!created.success) {
      return redirectWithQuery(c, `/admin/mailing-studio/ab/${encodeURIComponent(slug)}`, { message: `No se pudo crear la campaña final: ${created.error || 'Error desconocido'}`, error: '1' });
    }
    const sent = await sendCampaign(guard.cfg.apiKey, { id: String(created.id ?? ''), sendNow: true });
    if (!sent.success) {
      return redirectWithQuery(c, `/admin/mailing-studio/ab/${encodeURIComponent(slug)}`, { message: `La campaña final no pudo enviarse: ${sent.error}`, error: '1' });
    }
    db.prepare('UPDATE mailing_ab_tests SET winner_campaign_id = ? WHERE id = ?').run(String(created.id ?? ''), row.id);
    audit(c, 'update', 'mailing_ab_test', slug, `Test A/B «${row.name}»: variante ${winner.toUpperCase()} declarada ganadora y enviada al resto (campaña ${created.id})`);
    return redirectWithQuery(c, `/admin/mailing-studio/ab/${encodeURIComponent(slug)}`, {
      message: `Variante ${winner.toUpperCase()} enviada a todo el resto de la lista (campaña #${created.id}).`,
    });
  }, 'settings.edit'));

  // --- Campaign tracking ---
  app.get('/admin/mailing-studio/tracking/:id', requireAuth(async (c: any, user: any) => {
    const campaignId = String(c.req.param('id') || '');
    const guard = requireApiKey(c);
    let statusResult: { success: boolean; canSend?: boolean; errors?: string[]; warnings?: string[]; error?: string } | undefined;
    let reportResult: { success: boolean; report?: any; error?: string } | undefined;
    if ('error' in guard) {
      // Degrade gracefully: the webhook events table is local, so the page
      // still renders with a nudge to configure the API key.
    } else {
      [statusResult, reportResult] = await Promise.all([
        getCampaignStatus(guard.cfg.apiKey, campaignId),
        getCampaignReport(guard.cfg.apiKey, campaignId),
      ]);
    }
    let events: { id: number; type: string; email: string | null; reason: string | null; received_at: string }[] = [];
    try {
      events = db.prepare('SELECT id, type, email, reason, received_at FROM mailing_webhook_events WHERE campaign_id = ? ORDER BY id DESC LIMIT 200').all(campaignId) as any[];
    } catch (err: any) {
      logger.warn('[mailing-studio] no se pudieron leer eventos webhook:', err?.message || String(err));
    }
    return renderHtml(c, trackingPage(user, {
      campaignId,
      statusResult,
      reportResult,
      events,
      message: 'error' in guard ? 'Configurá la API key de EnvialoSimple para ver estado y métricas. Los eventos de abajo se registran igual vía webhooks.' : (c.req.query('message') || undefined),
      isError: 'error' in guard ? true : c.req.query('error') === '1',
    }));
  }, 'settings.view'));
}

// Re-exported for tests and for the integrator wiring (never logs the key).
export { friendlyCampaignError };
