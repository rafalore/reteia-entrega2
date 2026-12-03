/**
 * omnichannel-routes.ts - Centro omnicanal (CW-191).
 *
 * Un solo brief → contenido adaptado por cada red social + blog + email.
 * Reutiliza:
 *   - repurposeContent (repurposing.ts) para la adaptación por red social.
 *   - generateContent (llm.ts) para blog y email.
 *   - generateImage (image-generation.ts) con ratio por red (NETWORK_SIZES).
 *   - saveUploadedFile (uploads.ts) para imágenes propias.
 *   - La cola de publicación EXISTENTE: drafts + publications + el tick
 *     publishScheduledPosts() de index.ts (mismo patrón que recycling.ts).
 *
 * Flujo de aprobación: todo contenido generado queda en status='draft' hasta
 * que un humano lo aprueba (regla del panel: revisión humana obligatoria).
 *
 * Punto de unión con Mailing Studio (otro agente, CW-191): el borrador del
 * canal 'email' queda en omni_drafts (status='draft'). Cuando exista
 * src/mailing-templates-store.ts, generateOmniContent intenta entregar el
 * borrador con un import dinámico acotado (ver tryHandoffEmailToMailingStudio).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono, Context } from 'hono';
import { db, createManualDraft, createPublication, normalizeScheduledAt, listSocialcoreKitCampaigns, getSocialcoreKitCampaignById, listSocialcoreKitAssetsByCampaign, getAllInstagramAccounts, getCampaignById } from './db';
import type { Publication, PublicationChannel, SocialcoreKitCampaign, SocialcoreKitAsset } from './db';
import {
  repurposeContent,
  REPURPOSE_TONES,
  type SupportedNetwork,
  type RepurposeTone,
} from './repurposing';
import { generateContent } from './llm';
import { generateImage } from './image-generation';
import { saveUploadedFile } from './uploads';
import { getTenantContext, tenantIdForInsert, dbAllTenant, dbGetTenant, dbRunTenant } from './tenant';
import type { TenantContext } from './tenant';
import { audit } from './rbac';
import { logger } from './logger';
import { generateCampaignThread } from './campaigns';
import { findSimilarRecentTopics } from './social-intel/repetition-guard';
import { layout, escapeHtml, helpLink, backButton, socialcoreKitPage, contentStudioBody } from './views';
import { humanStatus, channelLabel } from './omni-status';
import { isContentStudioEnabled } from './content-studio';
import { hasFeatureForRequest } from './features';

/**
 * OmniChannelDef - Definición de un canal del centro omnicanal.
 */
interface OmniChannelDef {
  /** Clave del canal en omni_drafts y en los formularios. */
  key: string;
  /** Nombre visible. */
  label: string;
  /** Red de repurposing.ts que adapta este canal (null = generación propia). */
  repurposeNetwork: SupportedNetwork | null;
  /** Canal de la tabla publications (null = nunca se programa, ej. email). */
  publicationChannel: PublicationChannel | null;
  /** Límite de caracteres mostrado en el editor (0 = sin límite). */
  charLimit: number;
  /** Clave de NETWORK_SIZES para el ratio de imagen (null = sin imagen AI). */
  imageNetwork: string | null;
  /** true = siempre disponible aunque no haya cuenta conectada (blog/email). */
  alwaysAvailable: boolean;
  /** Tabla de cuentas conectadas para este canal. */
  accountTable?: string;
  /** Filtro account_type dentro de la tabla de cuentas (LinkedIn). */
  accountType?: string;
}

/**
 * OMNI_CHANNELS - Los 8 canales soportados por el centro omnicanal.
 * Los límites de caracteres siguen las heurísticas de repurposing.ts
 * (X 280, LinkedIn 3000, Instagram caption 2200).
 */
export const OMNI_CHANNELS: OmniChannelDef[] = [
  {
    key: 'linkedin_personal',
    label: 'LinkedIn (perfil)',
    repurposeNetwork: 'linkedin_personal',
    publicationChannel: 'linkedin_personal',
    charLimit: 3000,
    imageNetwork: 'linkedin',
    alwaysAvailable: false,
    accountTable: 'linkedin_accounts',
    accountType: 'personal',
  },
  {
    key: 'linkedin_page',
    label: 'LinkedIn (página)',
    repurposeNetwork: 'linkedin_personal',
    publicationChannel: 'linkedin_page',
    charLimit: 3000,
    imageNetwork: 'linkedin',
    alwaysAvailable: false,
    accountTable: 'linkedin_accounts',
    accountType: 'page',
  },
  {
    key: 'x',
    label: 'X / Twitter',
    repurposeNetwork: 'twitter',
    publicationChannel: 'twitter',
    charLimit: 280,
    imageNetwork: 'twitter',
    alwaysAvailable: false,
    accountTable: 'twitter_accounts',
  },
  {
    key: 'facebook',
    label: 'Facebook',
    repurposeNetwork: 'facebook_page',
    publicationChannel: 'facebook_page',
    charLimit: 3000,
    imageNetwork: 'facebook',
    alwaysAvailable: false,
    accountTable: 'facebook_accounts',
  },
  {
    key: 'instagram',
    label: 'Instagram',
    repurposeNetwork: 'instagram',
    publicationChannel: 'instagram',
    charLimit: 2200,
    imageNetwork: 'instagram',
    alwaysAvailable: false,
    accountTable: 'instagram_accounts',
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    repurposeNetwork: 'tiktok',
    publicationChannel: 'tiktok',
    charLimit: 2200,
    imageNetwork: 'tiktok',
    alwaysAvailable: false,
    accountTable: 'tiktok_accounts',
  },
  {
    key: 'blog',
    label: 'Blog',
    repurposeNetwork: null,
    publicationChannel: 'blog',
    charLimit: 0,
    imageNetwork: 'blog',
    alwaysAvailable: true,
  },
  {
    key: 'email',
    label: 'Email (Mailing Studio)',
    repurposeNetwork: null,
    publicationChannel: null,
    charLimit: 0,
    imageNetwork: null,
    alwaysAvailable: true,
  },
];

const OMNI_CHANNEL_MAP: Record<string, OmniChannelDef> = Object.fromEntries(
  OMNI_CHANNELS.map((c) => [c.key, c]),
);

export const OMNI_GOALS: { value: string; label: string }[] = [
  { value: 'notoriedad', label: 'Dar a conocer la marca' },
  { value: 'engagement', label: 'Generar interacción' },
  { value: 'trafico', label: 'Llevar tráfico al sitio' },
  { value: 'conversion', label: 'Convertir (leads / ventas)' },
  { value: 'autoridad', label: 'Posicionar autoridad' },
];

export type OmniDraftStatus = 'draft' | 'approved' | 'scheduled' | 'published';

export interface OmniDraft {
  id: number;
  tenant_id: string;
  group_id: string;
  brief: string;
  channel: string;
  title: string;
  content: string;
  image_url: string | null;
  status: OmniDraftStatus;
  scheduled_at: string | null;
  publish_error: string | null;
  publication_id: number | null;
  draft_id: number | null;
  created_at: string;
  updated_at: string;
}

// === Tabla omni_drafts (autónoma, no requiere migraciones en db.ts) ===

db.exec(`
  CREATE TABLE IF NOT EXISTS omni_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    group_id TEXT NOT NULL,
    brief TEXT NOT NULL DEFAULT '',
    channel TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    image_url TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','scheduled','published')),
    scheduled_at TEXT,
    publish_error TEXT,
    publication_id INTEGER,
    draft_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_omni_drafts_tenant_status ON omni_drafts(tenant_id, status);');
db.exec('CREATE INDEX IF NOT EXISTS idx_omni_drafts_tenant_channel ON omni_drafts(tenant_id, channel);');
db.exec('CREATE INDEX IF NOT EXISTS idx_omni_drafts_group ON omni_drafts(group_id);');

// === Queries con filtro de tenant fail-closed ===

function createOmniDraft(
  ctx: TenantContext,
  fields: {
    groupId: string;
    brief: string;
    channel: string;
    title: string;
    content: string;
    imageUrl?: string | null;
    publishError?: string | null;
  },
): OmniDraft {
  const result = db.prepare(`
    INSERT INTO omni_drafts (tenant_id, group_id, brief, channel, title, content, image_url, status, publish_error)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)
  `).run(
    tenantIdForInsert(ctx),
    fields.groupId,
    fields.brief,
    fields.channel,
    fields.title,
    fields.content,
    fields.imageUrl ?? null,
    fields.publishError ?? null,
  );
  return getOmniDraft(ctx, Number(result.lastInsertRowid))!;
}

function getOmniDraft(ctx: TenantContext, id: number): OmniDraft | undefined {
  return dbGetTenant<OmniDraft>(db, ctx, 'SELECT * FROM omni_drafts WHERE id = ?', [id]);
}

function listOmniDrafts(
  ctx: TenantContext,
  filters: { channel?: string; status?: string; group?: string; limit?: number } = {},
): OmniDraft[] {
  let sql = 'SELECT * FROM omni_drafts WHERE 1=1';
  const params: (string | number)[] = [];
  if (filters.channel) { sql += ' AND channel = ?'; params.push(filters.channel); }
  if (filters.status) { sql += ' AND status = ?'; params.push(filters.status); }
  if (filters.group) { sql += ' AND group_id = ?'; params.push(filters.group); }
  sql += ' ORDER BY id DESC';
  if (filters.limit) { sql += ' LIMIT ?'; params.push(filters.limit); }
  return dbAllTenant(db, ctx, sql, params) as OmniDraft[];
}

function updateOmniDraft(
  ctx: TenantContext,
  id: number,
  fields: Partial<Pick<OmniDraft,
    'title' | 'content' | 'image_url' | 'status' | 'scheduled_at' | 'publish_error' | 'publication_id' | 'draft_id'>>,
): boolean {
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  for (const [key, col] of [
    ['title', 'title'],
    ['content', 'content'],
    ['image_url', 'image_url'],
    ['status', 'status'],
    ['scheduled_at', 'scheduled_at'],
    ['publish_error', 'publish_error'],
    ['publication_id', 'publication_id'],
    ['draft_id', 'draft_id'],
  ] as const) {
    if (key in fields) {
      sets.push(`${col} = ?`);
      params.push(fields[key] as string | number | null);
    }
  }
  if (!sets.length) return false;
  sets.push("updated_at = datetime('now')");
  const res = dbRunTenant(db, ctx, `UPDATE omni_drafts SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
  return res.changes > 0;
}

function deleteOmniDraft(ctx: TenantContext, id: number): boolean {
  const res = dbRunTenant(db, ctx, 'DELETE FROM omni_drafts WHERE id = ?', [id]);
  return res.changes > 0;
}

/** Último borrador aprobado de un canal (el que se programa). */
function latestApprovedDraft(ctx: TenantContext, channel: string): OmniDraft | undefined {
  return listOmniDrafts(ctx, { channel, status: 'approved', limit: 1 })[0];
}

// === Cuentas conectadas por canal (fail-closed por tenant) ===

interface ConnectedAccount {
  id: number;
  name: string;
}

/**
 * Cuentas activas de un canal. Para un usuario de tenant filtra por
 * tenant_id; el dueño (isOwner) ve todas las cuentas de la instalación,
 * igual que el resto del panel (publishScheduledPosts no re-filtra cuentas).
 */
function connectedAccounts(def: OmniChannelDef, ctx: TenantContext): ConnectedAccount[] {
  if (!def.accountTable) return [];
  let sql = `SELECT id, name FROM ${def.accountTable} WHERE status = 'active'`;
  const params: string[] = [];
  if (def.accountType) {
    sql += ' AND account_type = ?';
    params.push(def.accountType);
  }
  if (ctx.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(ctx.tenantId);
  }
  sql += ' ORDER BY name';
  return db.prepare(sql).all(...params) as ConnectedAccount[];
}

/** Canales activos del tenant: conectados + blog + email. */
function activeChannels(ctx: TenantContext): OmniChannelDef[] {
  return OMNI_CHANNELS.filter((def) => def.alwaysAvailable || connectedAccounts(def, ctx).length > 0);
}

/** Canales publicables vía publications (conectados + blog). */
function publishableChannels(ctx: TenantContext): OmniChannelDef[] {
  return activeChannels(ctx).filter((def) => def.publicationChannel !== null || def.key === 'email');
}

// === Generación de contenido ===

function goalInstruction(goal: string): string {
  const found = OMNI_GOALS.find((g) => g.value === goal);
  return found ? `Objetivo de la campaña: ${found.label}.` : '';
}

function buildExtraContext(body: Record<string, string>): string {
  const parts = [
    goalInstruction(body.goal || ''),
    body.audience ? `Audiencia objetivo: ${body.audience}.` : '',
    body.keywords ? `Keywords: ${body.keywords}.` : '',
    body.cta ? `CTA obligatorio: ${body.cta}.` : '',
    body.link ? `Link a incluir: ${body.link}.` : '',
  ].filter(Boolean);
  return parts.join('\n');
}

const BLOG_SYSTEM = 'Sos un redactor de blog experto. Escribís en español rioplatense con voseo, sin georreferencias, sin metatexto. Devolvé solo el artículo en Markdown.';

function blogPrompt(brief: string, extra: string): string {
  return `Escribí un ARTÍCULO DE BLOG completo en Markdown (título con #, subtítulos, párrafos cortos) a partir de este brief:\n\n${brief}\n\n${extra}`;
}

const EMAIL_SYSTEM = 'Sos un copywriter de email marketing. Escribís en español rioplatense con voseo, sin georreferencias, sin metatexto. Devolvé solo el email.';

function emailPrompt(brief: string, extra: string): string {
  return `Escribí un EMAIL MARKETING a partir de este brief. Estructura: línea de asunto (prefijo "Asunto:"), cuerpo breve con párrafos cortos y CTA final.\n\nBrief:\n${brief}\n\n${extra}`;
}

/** Aviso para drafts creados con la generación de texto desmarcada. */
const OMNI_NO_TEXT_NOTE = 'Sin texto generado — escribilo a mano.';

interface GeneratedChannelContent {
  title: string;
  content: string;
  publishError?: string | null;
}

/**
 * generateChannelText - Texto de UN canal a partir del brief. Redes vía
 * repurposeContent (reuso real de los prompts de adaptación); blog y email
 * vía generateContent. Lo usa la generación masiva y el botón individual
 * "Generar texto con IA" del editor.
 */
async function generateChannelText(opts: {
  def: OmniChannelDef;
  brief: string;
  extraContext: string;
  tone?: RepurposeTone;
}): Promise<GeneratedChannelContent> {
  const { def, brief, extraContext, tone } = opts;
  if (def.repurposeNetwork) {
    try {
      const repurposed = await repurposeContent(
        { type: 'text', text: brief },
        { networks: [def.repurposeNetwork], tone, extraContext },
      );
      const post = repurposed.find((p) => p.network === def.repurposeNetwork);
      if (post && post.content.trim().length >= 10) {
        return { title: post.title, content: post.content };
      }
      return {
        title: def.label,
        content: '',
        publishError: 'No se pudo generar el contenido para este canal. Probá de nuevo.',
      };
    } catch (err: any) {
      logger.error('[omnichannel] repurposeContent falló para', def.key, err?.message || String(err));
      return { title: def.label, content: '', publishError: 'Error al generar el contenido.' };
    }
  }
  try {
    const result = await generateContent({
      prompt: def.key === 'blog' ? blogPrompt(brief, extraContext) : emailPrompt(brief, extraContext),
      system: def.key === 'blog' ? BLOG_SYSTEM : EMAIL_SYSTEM,
    });
    if (result.success && result.text?.trim()) {
      return {
        title: def.key === 'blog' ? brief.split('\n')[0].slice(0, 120) : `Email · ${brief.split('\n')[0].slice(0, 80)}`,
        content: result.text.trim(),
      };
    }
    return {
      title: def.label,
      content: '',
      publishError: result.error || 'No se pudo generar el contenido para este canal.',
    };
  } catch (err: any) {
    logger.error('[omnichannel] generateContent falló para', def.key, err?.message || String(err));
    return { title: def.label, content: '', publishError: 'Error al generar el contenido.' };
  }
}

/**
 * Intenta entregar el borrador de email al Mailing Studio del repo.
 * Punto de unión CW-191: mailing-templates-store.createMailingTemplate
 * ({ name, subject, body, source }) persiste la plantilla en el tenant del
 * draft; si el handoff falla, queda el borrador local en omni_drafts como
 * fuente de verdad.
 */
export async function tryHandoffEmailToMailingStudio(draft: {
  title: string;
  content: string;
}, tenantId?: string): Promise<boolean> {
  try {
    // El specifier no es estático a propósito: el módulo puede no existir aún
    // y tsc no debe resolverlo en compile time.
    const moduleName = './mailing-templates-store';
    const store: any = await import(moduleName).catch(() => null);
    if (!store || typeof store.createMailingTemplate !== 'function') return false;
    await store.createMailingTemplate({
      name: draft.title || 'Borrador omnicanal',
      subject: draft.title || 'Borrador omnicanal',
      body: draft.content,
      source: 'omnichannel',
    }, tenantId || 'default');
    return true;
  } catch (err: any) {
    logger.warn('[omnichannel] Handoff a Mailing Studio no disponible:', err?.message || String(err));
    return false;
  }
}

/**
 * generateOmniContent - Genera el contenido de cada canal seleccionado a
 * partir del brief. Redes sociales vía repurposeContent (reuso real, sin
 * duplicar prompts de adaptación); blog y email vía generateContent.
 *
 * Granularidad (CW-191 iteración owner): channelSelection define por canal
 * qué generar (texto e/o imagen). Un canal con { text: false } queda como
 * draft vacío para edición manual (aviso OMNI_NO_TEXT_NOTE); con
 * { image: true } genera además la imagen con el ratio de la red.
 * Sin channelSelection el default es texto únicamente (comportamiento
 * original del endpoint).
 */
export async function generateOmniContent(
  ctx: TenantContext,
  brief: string,
  options: {
    goal?: string;
    tone?: RepurposeTone;
    audience?: string;
    keywords?: string;
    cta?: string;
    link?: string;
    channelSelection?: Record<string, { text: boolean; image: boolean }>;
    /** Temperature (0-2) heredada de /admin/generate; undefined = default. */
    temperature?: number;
  } = {},
): Promise<{ groupId: string; drafts: OmniDraft[] }> {
  const selOf = (key: string) => options.channelSelection?.[key] ?? { text: true, image: false };
  // Con channelSelection, los canales ausentes de la selección quedan excluidos
  // (el usuario los desmarcó en el hub); sin ella, todos los activos.
  const channels = options.channelSelection
    ? activeChannels(ctx).filter((d) => d.key in options.channelSelection!)
    : activeChannels(ctx);
  const extraContext = [
    goalInstruction(options.goal || ''),
    options.audience ? `Audiencia objetivo: ${options.audience}.` : '',
    options.keywords ? `Keywords: ${options.keywords}.` : '',
    options.cta ? `CTA obligatorio: ${options.cta}.` : '',
    options.link ? `Link a incluir: ${options.link}.` : '',
  ].filter(Boolean).join('\n');

  // 1. Adaptación por red social con repurposing.ts (un solo llamado LLM
  //    para todos los canales con texto pedido).
  const repNetworks = [
    ...new Set(
      channels
        .filter((c) => c.repurposeNetwork && selOf(c.key).text)
        .map((c) => c.repurposeNetwork)
        .filter((n): n is SupportedNetwork => n !== null),
    ),
  ];
  let repurposed: Awaited<ReturnType<typeof repurposeContent>> = [];
  if (repNetworks.length > 0) {
    try {
      repurposed = await repurposeContent(
        { type: 'text', text: brief },
        { networks: repNetworks, tone: options.tone, extraContext, temperature: options.temperature },
      );
    } catch (err: any) {
      logger.error('[omnichannel] repurposeContent falló:', err?.message || String(err));
    }
  }

  const contentByChannel = new Map<string, GeneratedChannelContent>();
  for (const def of channels) {
    if (def.repurposeNetwork) {
      if (!selOf(def.key).text) {
        contentByChannel.set(def.key, { title: def.label, content: '', publishError: OMNI_NO_TEXT_NOTE });
        continue;
      }
      const post = repurposed.find((p) => p.network === def.repurposeNetwork);
      if (post && post.content.trim().length >= 10) {
        contentByChannel.set(def.key, { title: post.title, content: post.content });
      } else {
        contentByChannel.set(def.key, {
          title: def.label,
          content: '',
          publishError: 'No se pudo generar el contenido para este canal. Probá de nuevo.',
        });
      }
    }
  }

  // 2. Blog y email con generateContent directo (solo si pidieron texto).
  const extra = extraContext;
  for (const def of channels) {
    if (def.repurposeNetwork) continue;
    if (!selOf(def.key).text) {
      contentByChannel.set(def.key, { title: def.label, content: '', publishError: OMNI_NO_TEXT_NOTE });
      continue;
    }
    try {
      const result = await generateContent({
        prompt: def.key === 'blog' ? blogPrompt(brief, extra) : emailPrompt(brief, extra),
        system: def.key === 'blog' ? BLOG_SYSTEM : EMAIL_SYSTEM,
        temperature: options.temperature,
      });
      if (result.success && result.text?.trim()) {
        contentByChannel.set(def.key, {
          title: def.key === 'blog' ? brief.split('\n')[0].slice(0, 120) : `Email · ${brief.split('\n')[0].slice(0, 80)}`,
          content: result.text.trim(),
        });
      } else {
        contentByChannel.set(def.key, {
          title: def.label,
          content: '',
          publishError: result.error || 'No se pudo generar el contenido para este canal.',
        });
      }
    } catch (err: any) {
      logger.error('[omnichannel] generateContent falló para', def.key, err?.message || String(err));
      contentByChannel.set(def.key, {
        title: def.label,
        content: '',
        publishError: 'Error al generar el contenido.',
      });
    }
  }

  // 3. Persistir como drafts (revisión humana obligatoria antes de publicar)
  //    más la imagen de cada canal que la pidió (ratio por red).
  const groupId = crypto.randomUUID();
  const drafts: OmniDraft[] = [];
  for (const def of channels) {
    const generated = contentByChannel.get(def.key);
    if (!generated) continue;
    let publishError = generated.publishError ?? null;
    let imageUrl: string | null = null;
    if (selOf(def.key).image && def.imageNetwork) {
      try {
        const img = await generateImage({
          prompt: brief,
          network: def.imageNetwork,
          slug: `omni-${def.key}-${groupId}`,
        });
        if (img.success && (img.path || img.url)) {
          imageUrl = img.path || img.url || null;
        } else {
          publishError = [publishError, `Imagen: no se pudo generar (${img.error || 'error desconocido'})`]
            .filter(Boolean).join(' ');
        }
      } catch (err: any) {
        logger.error('[omnichannel] generateImage falló para', def.key, err?.message || String(err));
        publishError = [publishError, 'Imagen: error al generar.'].filter(Boolean).join(' ');
      }
    }
    const draft = createOmniDraft(ctx, {
      groupId,
      brief,
      channel: def.key,
      title: generated.title || def.label,
      content: generated.content,
      imageUrl,
      publishError,
    });
    drafts.push(draft);
    if (def.key === 'email' && draft.content) {
      void tryHandoffEmailToMailingStudio(draft, tenantIdForInsert(ctx)).catch(() => false);
    }
  }
  return { groupId, drafts };
}

// === Scheduler ===

async function defaultScheduler(): Promise<void> {
  // Mismo patrón que recycling.ts: importación dinámica para evitar el ciclo
  // con index.ts, que registra estas rutas.
  const { publishScheduledPosts } = await import('./index.js');
  await publishScheduledPosts();
}

// === Vistas ===

function statusBadge(status: OmniDraftStatus): string {
  const map: Record<OmniDraftStatus, string> = {
    draft: 'warning',
    approved: 'success',
    scheduled: 'info',
    published: 'success',
  };
  const labels: Record<OmniDraftStatus, string> = {
    draft: 'Borrador',
    approved: 'Aprobado',
    scheduled: 'Programado',
    published: 'Publicado',
  };
  return `<span class="badge ${map[status]}">${labels[status]}</span>`;
}

/**
 * OmniHubExtras - Datos extra para los tabs del hub omnicanal (CW-191 tanda 2).
 * El hub es el centro único de creación: Seguimiento (default), Crear (brief),
 * Estudio (content studio), Kit de lanzamiento, Reutilizar y Plantillas.
 */
interface OmniHubExtras {
  tab?: string;
  kitCampaigns?: SocialcoreKitCampaign[];
  kitCurrent?: SocialcoreKitCampaign;
  kitAssets?: SocialcoreKitAsset[];
  /** Filtros del tab Seguimiento, conservados al cambiar de tab. */
  filters?: { estado?: string; canal?: string };
  /** Tab Estudio: flag content_studio y cuentas Instagram activas. */
  estudio?: { enabled: boolean; instagramAccounts: any[] };
  /** Valores del form de Crear, para re-render tras el warning de repetición. */
  form?: {
    brief?: string;
    goal?: string;
    tone?: string;
    audience?: string;
    keywords?: string;
    cta?: string;
    link?: string;
    temperature?: string;
    isThread?: boolean;
    threadCount?: number;
    /** CW-202: campaña editorial preseleccionada (detalle de campaña → Generar hilo). */
    campaignId?: number;
  };
  /** CW-202: campaña editorial vinculada al brief, mostrada en el tab Crear. */
  campaign?: { id: number; name: string };
  repetitionWarning?: { count: number; angles: string[] };
}

// === Seguimiento: lista unificada (omni_drafts + publications + handoffs) ===

/** Nombres de plantillas del Mailing Studio entregadas por el omnicanal. */
function listHandoffTemplateNames(tenantId: string): string[] {
  const table = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'mailing_templates'")
    .get();
  if (!table) return [];
  return (
    db
      .prepare("SELECT name FROM mailing_templates WHERE tenant_id = ? AND tags LIKE '%omnichannel%'")
      .all(tenantId) as { name: string }[]
  ).map((r) => r.name);
}

/** Draft de email entregado al Mailing Studio: título que matchea una plantilla. */
function isHandoffDraft(d: OmniDraft, handoffNames: string[]): boolean {
  if (d.channel !== 'email') return false;
  return handoffNames.some(
    (n) => n === d.title || (n.length > 0 && d.title.length > 0 && (n.includes(d.title) || d.title.includes(n))),
  );
}

/**
 * Publications de la cola clásica que NO están referenciadas por omni_drafts
 * (evita duplicar las ya linkeadas). Fail-closed por tenant vía drafts.
 */
function unlinkedPublications(ctx: TenantContext): (Publication & { draft_title: string })[] {
  let sql = `
    SELECT p.*, d.title AS draft_title FROM publications p
    JOIN drafts d ON d.id = p.draft_id
    LEFT JOIN omni_drafts od ON od.publication_id = p.id
    WHERE od.id IS NULL`;
  const params: (string | number)[] = [];
  if (!ctx.isOwner) {
    sql += ' AND d.tenant_id = ?';
    params.push(ctx.tenantId ?? '␀sin-tenant');
  }
  sql += ' ORDER BY p.id DESC LIMIT 200';
  return db.prepare(sql).all(...params) as (Publication & { draft_title: string })[];
}

interface SeguimientoRow {
  sortDate: string;
  title: string;
  canalKey: string;
  canalDisplay: string;
  statusKey: string;
  statusText: string;
  badge: string;
  date: string;
  actionLabel: string;
  actionHref: string;
}

const SEGUIMIENTO_BADGES: Record<string, string> = {
  draft: 'warning',
  approved: 'success',
  scheduled: 'info',
  published: 'success',
  success: 'success',
  publish_error: 'danger',
  error: 'danger',
  handoff: 'info',
  pending: 'warning',
};

const ESTADO_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: 'draft', label: 'Borrador' },
  { value: 'approved', label: 'Aprobado' },
  { value: 'scheduled', label: 'Programado' },
  { value: 'published', label: 'Publicado' },
  { value: 'publish_error', label: 'Con error' },
  { value: 'handoff', label: 'En Mailing Studio' },
];

function seguimientoRows(ctx: TenantContext): SeguimientoRow[] {
  const tenantId = tenantIdForInsert(ctx);
  const handoffNames = listHandoffTemplateNames(tenantId);
  const rows: SeguimientoRow[] = [];

  for (const d of listOmniDrafts(ctx)) {
    // Estado efectivo: handoff > error de publicación > status del draft.
    let statusKey: string;
    let publishError: string | null = null;
    if (isHandoffDraft(d, handoffNames)) {
      statusKey = 'handoff';
    } else if (d.publication_id) {
      const pub = db
        .prepare('SELECT status, error_message FROM publications WHERE id = ?')
        .get(d.publication_id) as { status: string; error_message: string | null } | undefined;
      if (pub?.status === 'error') {
        statusKey = 'publish_error';
        publishError = pub.error_message;
      } else if (pub?.status === 'success') {
        statusKey = 'published';
      } else {
        statusKey = d.status;
      }
    } else {
      statusKey = d.status;
    }
    const actions: Record<string, { label: string; href: string }> = {
      draft: { label: 'Revisar', href: `/admin/omni/drafts/${d.id}/edit` },
      approved: { label: 'Programar', href: '/admin/omni/drafts' },
      scheduled: { label: 'Ver en calendario', href: '/admin/social/calendar' },
      published: { label: 'Ver', href: `/admin/omni/drafts/${d.id}/edit` },
      publish_error: { label: 'Revisar', href: `/admin/omni/drafts/${d.id}/edit` },
      handoff: { label: 'Abrir en Mailing Studio', href: '/admin/mailing-studio/compose' },
    };
    const action = actions[statusKey] || actions.draft;
    rows.push({
      sortDate: d.scheduled_at || d.created_at,
      title: d.title || d.content.slice(0, 80) || '(sin título)',
      canalKey: d.channel,
      canalDisplay: OMNI_CHANNEL_MAP[d.channel]?.label || d.channel,
      statusKey,
      statusText: humanStatus(statusKey, {
        channel: d.channel,
        scheduledAt: d.scheduled_at,
        publishError,
      }),
      badge: SEGUIMIENTO_BADGES[statusKey] || 'warning',
      date: (d.scheduled_at || d.created_at || '').slice(0, 16) || '-',
      actionLabel: action.label,
      actionHref: action.href,
    });
  }

  for (const p of unlinkedPublications(ctx)) {
    const omniKey = OMNI_CHANNELS.find((c) => c.publicationChannel === p.channel)?.key || p.channel;
    const statusKey = p.status; // pending | success | error
    const action =
      statusKey === 'error'
        ? { label: 'Revisar', href: '/admin/review' }
        : { label: 'Ver en calendario', href: '/admin/social/calendar' };
    rows.push({
      sortDate: p.scheduled_at || p.created_at,
      title: p.draft_title || `Publicación #${p.id}`,
      canalKey: omniKey,
      canalDisplay: channelLabel(p.channel),
      statusKey,
      statusText: humanStatus(statusKey, {
        channel: p.channel,
        scheduledAt: p.scheduled_at,
        publishError: p.error_message,
      }),
      badge: SEGUIMIENTO_BADGES[statusKey] || 'warning',
      date: (p.scheduled_at || p.created_at || '').slice(0, 16) || '-',
      actionLabel: action.label,
      actionHref: action.href,
    });
  }

  return rows.sort((a, b) => (a.sortDate < b.sortDate ? 1 : -1));
}

function seguimientoTabHtml(ctx: TenantContext, extras: OmniHubExtras): string {
  const filters = extras.filters || {};
  const all = seguimientoRows(ctx);
  const filtered = all.filter(
    (r) =>
      (!filters.estado || r.statusKey === filters.estado) &&
      (!filters.canal || r.canalKey === filters.canal),
  );

  const estadoOptions = ['<option value="">Todos los estados</option>']
    .concat(
      ESTADO_FILTER_OPTIONS.map(
        (o) => `<option value="${o.value}" ${filters.estado === o.value ? 'selected' : ''}>${o.label}</option>`,
      ),
    )
    .join('');
  const canalOptions = ['<option value="">Todos los canales</option>']
    .concat(
      OMNI_CHANNELS.map(
        (c) => `<option value="${c.key}" ${filters.canal === c.key ? 'selected' : ''}>${escapeHtml(c.label)}</option>`,
      ),
    )
    .join('');

  const filterBar = `
    <form method="GET" action="/admin/omni" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 14px">
      <input type="hidden" name="tab" value="seguimiento">
      <label style="margin:0">Estado
        <select name="estado">${estadoOptions}</select>
      </label>
      <label style="margin:0">Canal
        <select name="canal">${canalOptions}</select>
      </label>
      <button type="submit" class="secondary">Filtrar</button>
      <a href="/admin/omni">Limpiar</a>
    </form>`;

  if (all.length === 0) {
    return `
    <div class="card">
      <h2>Seguimiento</h2>
      ${helpLink('guides/REVIEW_WORKFLOW.md', 'Cómo funciona la revisión')}
      <div style="text-align:center;padding:32px 16px">
        <p style="font-size:1.1rem;margin:0 0 16px">Todavía no creaste nada. ¿Empezamos?</p>
        <a class="button" href="/admin/omni?tab=crear">Crear mi primer contenido</a>
      </div>
    </div>`;
  }

  const tableRows = filtered
    .map(
      (r) => `<tr>
      <td>${escapeHtml(r.title.slice(0, 80))}${r.title.length > 80 ? '…' : ''}</td>
      <td>${escapeHtml(r.canalDisplay)}</td>
      <td><span class="badge ${r.badge}">${escapeHtml(r.statusText)}</span></td>
      <td>${escapeHtml(r.date)}</td>
      <td><a href="${r.actionHref}"><button class="secondary" type="button">${escapeHtml(r.actionLabel)}</button></a></td>
    </tr>`,
    )
    .join('');

  return `
    <div class="card">
      <h2>Seguimiento</h2>
      <p style="color:var(--muted)">Todo lo que creaste, en un solo lugar: borradores, aprobaciones, programaciones y publicaciones de todos los canales. ${helpLink('guides/REVIEW_WORKFLOW.md', 'Cómo funciona la revisión')}</p>
      ${filterBar}
      ${filtered.length === 0
        ? '<p class="muted">No hay resultados con esos filtros. Probá con otra combinación o <a href="/admin/omni">limpialos</a>.</p>'
        : `<table>
        <thead><tr><th>Título</th><th>Canal</th><th>Estado</th><th>Fecha</th><th>Acción</th></tr></thead>
        <tbody>${tableRows}</tbody>
      </table>`}
      <p style="margin-top:12px"><a href="/admin/social/calendar">Ver el calendario completo →</a></p>
    </div>`;
}


function omniHubPage(
  user: { username: string; role: string },
  ctx: TenantContext,
  message?: string,
  isError = false,
  extras: OmniHubExtras = {},
): string {
  const tab = extras.tab || 'crear';
  const channels = activeChannels(ctx);
  const connected = OMNI_CHANNELS
    .filter((def) => !def.alwaysAvailable)
    .map((def) => {
      const accounts = connectedAccounts(def, ctx);
      return `<li><strong>${escapeHtml(def.label)}:</strong> ${
        accounts.length
          ? accounts.map((a) => escapeHtml(a.name)).join(', ')
          : '<span class="badge danger">sin conectar</span>'
      }</li>`;
    })
    .join('');

  const form = extras.form || {};
  const goalOptions = OMNI_GOALS.map(
    (g) => `<option value="${g.value}" ${form.goal === g.value ? 'selected' : ''}>${escapeHtml(g.label)}</option>`,
  ).join('');
  const toneOptions = REPURPOSE_TONES.map(
    (t) => `<option value="${t.value}" ${form.tone === t.value ? 'selected' : ''}>${escapeHtml(t.label)}</option>`,
  ).join('');

  const tabPill = (key: string, label: string, href: string) => `
    <a href="${href}" style="display:inline-block;padding:8px 16px;border-radius:999px;border:1px solid var(--border,#ddd);text-decoration:none;${tab === key ? 'background:var(--accent,#06f);color:#fff;border-color:transparent;' : 'color:var(--text,#333);'}">${escapeHtml(label)}</a>`;
  // Los filtros de Seguimiento se conservan al cambiar de tab.
  const keepFilters = ['estado', 'canal']
    .map((k) => (extras.filters?.[k as 'estado' | 'canal'] ? `&${k}=${encodeURIComponent(extras.filters[k as 'estado' | 'canal']!)}` : ''))
    .join('');
  const tabsNav = `
    <nav style="display:flex;gap:8px;margin:0 0 18px;flex-wrap:wrap">
      ${tabPill('seguimiento', 'Seguimiento', `/admin/omni${keepFilters}`)}
      ${tabPill('crear', 'Crear', `/admin/omni?tab=crear${keepFilters}`)}
      ${tabPill('estudio', 'Estudio', `/admin/omni?tab=estudio${keepFilters}`)}
      ${tabPill('kit', 'Kit de lanzamiento', `/admin/omni?tab=kit${keepFilters}`)}
      ${tabPill('reutilizar', 'Reutilizar', `/admin/omni?tab=reutilizar${keepFilters}`)}
      ${tabPill('plantillas', 'Plantillas', `/admin/omni?tab=plantillas${keepFilters}`)}
    </nav>`;

  // Granularidad: checkboxes globales (texto/imagen) + fila por canal que
  // hereda lo global salvo override (flag *_custom que marca el toggle del
  // usuario, seteado por el script de abajo). Sin JS, los canales heredan
  // siempre del global (los mini-checkbox no se marcan como custom).
  const channelRows = channels.map((def) => `
    <div class="omni-channel-row" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:6px 0">
      <label style="margin:0;min-width:180px">
        <input type="checkbox" name="ch_${def.key}" value="1" checked> <strong>${escapeHtml(def.label)}</strong>
      </label>
      <span class="omni-mini" style="display:inline-flex;gap:10px;align-items:center">
        <label style="margin:0"><input type="checkbox" name="text_${def.key}" value="1" data-mini-text="${def.key}"> Texto</label>
        ${def.imageNetwork ? `<label style="margin:0"><input type="checkbox" name="image_${def.key}" value="1" data-mini-image="${def.key}"> Imagen</label>` : ''}
        <input type="hidden" name="text_${def.key}_custom" value="0">
        <input type="hidden" name="image_${def.key}_custom" value="0">
      </span>
    </div>`).join('');

  const repWarning = extras.repetitionWarning
    ? `
      <div class="alert warning">
        <strong>Atención:</strong> se detectaron ${extras.repetitionWarning.count} tema(s) similar(es) publicado(s) recientemente.
        ${extras.repetitionWarning.angles.length ? `<br>Ángulos sugeridos: ${extras.repetitionWarning.angles.map((a) => escapeHtml(a)).join(' · ')}` : ''}
        <label style="display:block;margin-top:8px"><input type="checkbox" name="confirm_repetition" value="1" checked> Generar de todos modos</label>
      </div>`
    : '';

  // CW-202: campaña preseleccionada (detalle de campaña → Generar hilo).
  const campaignBanner = extras.campaign
    ? `
      <p class="muted" style="margin:0 0 4px">Campaña vinculada: <strong>${escapeHtml(extras.campaign.name)}</strong>. El hilo de X va a quedar asociado a esta campaña.</p>
      <input type="hidden" name="campaign_id" value="${extras.campaign.id}">`
    : form.campaignId
      ? `<input type="hidden" name="campaign_id" value="${form.campaignId}">`
      : '';
  const crearTab = `
    <div class="card">
      <h2>Nuevo brief omnicanal</h2>
      ${campaignBanner}
      ${repWarning}
      <div class="actions" style="margin:0 0 12px;">
        <button type="button" id="omni-open-template-picker">Elegir plantilla</button>
      </div>
      <form method="POST" action="/admin/omni/generate">
        <label for="brief">Brief</label>
        <textarea id="brief" name="brief" rows="8" required placeholder="Describí la idea, la oferta o el tema. Cuanto más contexto des, mejor adaptación por canal.">${escapeHtml(form.brief || '')}</textarea>
        <div class="grid-2">
          <div>
            <label for="goal">Objetivo</label>
            <select id="goal" name="goal">${goalOptions}</select>
          </div>
          <div>
            <label for="tone">Tono</label>
            <select id="tone" name="tone">${toneOptions}</select>
          </div>
        </div>
        <details>
          <summary>Opciones avanzadas</summary>
          <label for="audience">Audiencia</label>
          <input type="text" id="audience" name="audience" value="${escapeHtml(form.audience || '')}" placeholder="Ej.: dueños de PyMEs de tecnología">
          <label for="keywords">Keywords</label>
          <input type="text" id="keywords" name="keywords" value="${escapeHtml(form.keywords || '')}" placeholder="Ej.: conectividad, redes, fibra óptica">
          <label for="cta">CTA</label>
          <input type="text" id="cta" name="cta" value="${escapeHtml(form.cta || '')}" placeholder="Ej.: Agendá una demo">
          <label for="link">Link</label>
          <input type="url" id="link" name="link" value="${escapeHtml(form.link || '')}" placeholder="https://…">
          <label for="temperature">Nivel de creatividad</label>
          <select id="temperature" name="temperature">
            <option value="" ${form.temperature ? '' : 'selected'}>Por defecto del modelo</option>
            <option value="0.3" ${form.temperature === '0.3' ? 'selected' : ''}>Preciso (0.3)</option>
            <option value="0.7" ${form.temperature === '0.7' ? 'selected' : ''}>Balanceado (0.7)</option>
            <option value="0.9" ${form.temperature === '0.9' ? 'selected' : ''}>Creativo (0.9)</option>
          </select>
          <label style="display:flex;align-items:center;gap:8px;margin:10px 0;">
            <input type="checkbox" name="check_repetition" value="1" checked> Verificar repetición de temas antes de generar
          </label>
          <label style="display:flex;align-items:center;gap:8px;margin:10px 0;">
            <input type="checkbox" name="is_thread" value="1" ${form.isThread ? 'checked' : ''}> Modo hilo para X (serie de posts conectados en vez de uno)
          </label>
          <label for="thread_count">Posts del hilo</label>
          <select id="thread_count" name="thread_count">${[3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<option value="${n}" ${(form.threadCount ?? 5) === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
          <p class="muted">El hilo de X va a la cola de revisión clásica (/admin/review); el resto de los canales queda en borradores omnicanal.</p>
        </details>
        <p class="muted">Canales activos de este workspace: <strong>${channels.map((c) => escapeHtml(c.label)).join(', ') || 'ninguno'}</strong>.</p>
        <fieldset style="border:1px solid var(--border,#ddd);border-radius:6px;padding:12px;margin:12px 0">
          <legend>¿Qué generamos por canal?</legend>
          <input type="hidden" name="channels_present" value="1">
          <p style="margin:0 0 8px">
            <label style="margin-right:14px"><input type="checkbox" name="gen_text" value="1" checked data-global-text> <strong>Texto</strong></label>
            <label><input type="checkbox" name="gen_image" value="1" checked data-global-image> <strong>Imagen</strong></label>
          </p>
          <p class="muted" style="margin:0 0 6px">Por canal hereda lo de arriba; si cambiás uno, se personaliza solo ese.</p>
          ${channelRows || '<p class="muted">No hay canales activos.</p>'}
        </fieldset>
        <button type="submit">Generar para todos los canales</button>
      </form>
    </div>
    <div class="card">
      <h2>Estado de conectores</h2>
      <ul>${connected}</ul>
      <p><a href="/admin/omni/drafts">Ver borradores omnicanal →</a></p>
    </div>
    <div id="omni-template-picker-modal" style="display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.7);z-index:100;align-items:center;justify-content:center;padding:20px;">
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius-cta,10px);max-width:760px;width:100%;max-height:90vh;overflow:auto;padding:20px;">
        <h2>Selector de plantillas</h2>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px;align-items:flex-end;">
          <select id="omni-tpl-network"><option value="all">Todas las redes</option><option value="LinkedIn">LinkedIn</option><option value="X">X</option><option value="Facebook">Facebook</option><option value="Instagram">Instagram</option><option value="blog">Blog</option><option value="email">Email</option></select>
          <select id="omni-tpl-industry"><option value="all">Todas las industrias</option><option value="Tecnología">Tecnología</option><option value="Servicios">Servicios</option><option value="Retail">Retail</option><option value="Salud">Salud</option><option value="Educación">Educación</option><option value="Industrial">Industrial</option><option value="General">General</option></select>
          <select id="omni-tpl-objective"><option value="all">Todos los objetivos</option><option value="engagement">Engagement</option><option value="lead gen">Lead gen</option><option value="awareness">Awareness</option><option value="recruitment">Recruitment</option></select>
          <input type="text" id="omni-tpl-q" placeholder="Buscar plantilla...">
          <button type="button" id="omni-tpl-filter">Buscar</button>
        </div>
        <div id="omni-tpl-results" style="max-height:300px;overflow:auto;"></div>
        <div id="omni-tpl-preview" style="margin-top:16px;display:none;border-top:1px solid var(--border);padding-top:12px;">
          <h4 id="omni-tpl-preview-name"></h4>
          <p id="omni-tpl-preview-meta" style="color:var(--muted);font-size:0.85rem;"></p>
          <pre id="omni-tpl-preview-prompt" style="white-space:pre-wrap;background:var(--bg2);padding:10px;border-radius:6px;max-height:180px;overflow:auto;"></pre>
          <div id="omni-tpl-variables" style="margin:10px 0;"></div>
          <button type="button" id="omni-tpl-use">Rellenar brief</button>
        </div>
        <button type="button" id="omni-close-template-picker" class="secondary" style="margin-top:16px;">Cerrar</button>
      </div>
    </div>`;

  const kitTab = `
    ${extras.kitCurrent ? `
    <div class="card" style="border-color: rgba(0,240,255,0.35);">
      <h2>Mandar el kit a revisión</h2>
      <p style="color:var(--muted);">Crea un borrador en la cola clásica de revisión (/admin/review) por cada copy del kit #${extras.kitCurrent.id}, con sus hashtags, CTAs y banner.</p>
      <form method="POST" action="/admin/omni/kit/${extras.kitCurrent.id}/to-review">
        <button type="submit">Enviar copies a la cola de revisión</button>
      </form>
    </div>` : ''}
    ${socialcoreKitPage(user, extras.kitCampaigns || [], extras.kitCurrent, extras.kitAssets, undefined, false, true)}`;

  // CW-202: feature names match the sidebar labels ("Reutilizar", "Reciclaje"), not pre-CW-186 English names.
  const reutilizarTab = `
    <div class="grid">
      <div class="card">
        <h3>Reutilizar</h3>
        <p style="color:var(--muted);">Convertí un texto, URL, PDF, imagen o video en posts adaptados para varias redes.</p>
        <p><a class="button" href="/admin/repurpose">Abrir Reutilizar</a></p>
        ${helpLink('repurposing', 'Ayuda de Reutilizar')}
      </div>
      <div class="card">
        <h3>Crosspost</h3>
        <p style="color:var(--muted);">Publicá el mismo borrador en varias cuentas y redes a la vez.</p>
        <p><a class="button" href="/admin/crosspost">Abrir Crosspost</a></p>
        ${helpLink('guides/CROSSPOST.md', 'Ayuda de Crosspost')}
      </div>
      <div class="card">
        <h3>Reciclaje</h3>
        <p style="color:var(--muted);">Dale nueva vida al contenido que ya performó bien.</p>
        <p><a class="button" href="/admin/recycling">Abrir Reciclaje</a></p>
        ${helpLink('guides/CONTENT_RECYCLING.md', 'Ayuda de Reciclaje')}
      </div>
    </div>
    <p class="muted">Estas herramientas viven en sus propias pantallas para no perder funcionalidad; desde acá las tenés a mano.</p>`;

  const plantillasTab = `
    <div class="grid">
      <div class="card">
        <h3>Biblioteca de plantillas</h3>
        <p style="color:var(--muted);">Creá, editá, cloná y testeá plantillas de prompts para acelerar la generación por red e industria.</p>
        <p><a class="button" href="/admin/content-templates">Abrir biblioteca</a></p>
        ${helpLink('guides/CONTENT_TEMPLATES.md', 'Ayuda de plantillas')}
      </div>
      <div class="card">
        <h3>Escritores IA (conectores)</h3>
        <p style="color:var(--muted);">Configurá los conectores de escritura con IA que complementan la generación del panel. Viven en Configurar → Proveedores de contenido.</p>
        <p><a class="button" href="/admin/settings/content-providers/ai-writers">Abrir conectores</a></p>
      </div>
    </div>`;

  const estudioTab = extras.estudio
    ? contentStudioBody({ enabled: extras.estudio.enabled, instagramAccounts: extras.estudio.instagramAccounts })
    : '';

  const tabBody = tab === 'seguimiento'
    ? seguimientoTabHtml(ctx, extras)
    : tab === 'estudio'
      ? estudioTab
      : tab === 'kit'
        ? kitTab
        : tab === 'reutilizar'
          ? reutilizarTab
          : tab === 'plantillas'
            ? plantillasTab
            : crearTab;

  return layout('Centro omnicanal', `
    <section class="hero">
      ${backButton('/admin', 'Volver al panel')}
      <h1>Centro omnicanal</h1>
      <p>Creá, seguí y publicá contenido en todos tus canales desde un solo lugar: redes sociales, blog y email. Todo queda como borrador hasta que lo apruebes.</p>
      ${helpLink('guides/CONTENT_STUDIO.md', 'Ayuda del centro de contenido')}
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    ${tabsNav}
    ${tabBody}
    <script>
      document.addEventListener('DOMContentLoaded', function () {
        var gText = document.querySelector('[data-global-text]');
        var gImage = document.querySelector('[data-global-image]');
        if (!gText || !gImage) return;
        var syncFromGlobal = function () {
          document.querySelectorAll('[data-mini-text]').forEach(function (cb) {
            if (cb.dataset.customized !== '1') cb.checked = gText.checked;
          });
          document.querySelectorAll('[data-mini-image]').forEach(function (cb) {
            if (cb.dataset.customized !== '1') cb.checked = gImage.checked;
          });
        };
        var markCustom = function (cb, flagName) {
          cb.dataset.customized = '1';
          var flag = document.querySelector('input[name="' + flagName + '"]');
          if (flag) flag.value = '1';
        };
        gText.addEventListener('change', syncFromGlobal);
        gImage.addEventListener('change', syncFromGlobal);
        document.querySelectorAll('[data-mini-text]').forEach(function (cb) {
          cb.addEventListener('change', function () { markCustom(cb, 'text_' + cb.dataset.miniText + '_custom'); });
        });
        document.querySelectorAll('[data-mini-image]').forEach(function (cb) {
          cb.addEventListener('change', function () { markCustom(cb, 'image_' + cb.dataset.miniImage + '_custom'); });
        });
        syncFromGlobal();
      });
    </script>
    <script>
      // CW-202: selector de plantillas del tab Crear. Mismo origen de datos que
      // el picker del composer clásico (GET /admin/api/content-templates) y
      // mismos listeners delegados; rellena el brief con el prompt renderizado.
      document.addEventListener('DOMContentLoaded', function () {
        var modal = document.getElementById('omni-template-picker-modal');
        var openBtn = document.getElementById('omni-open-template-picker');
        if (!modal || !openBtn) return;
        var closeBtn = document.getElementById('omni-close-template-picker');
        var filterBtn = document.getElementById('omni-tpl-filter');
        var results = document.getElementById('omni-tpl-results');
        var preview = document.getElementById('omni-tpl-preview');
        var useBtn = document.getElementById('omni-tpl-use');
        var selectedTemplate = null;

        function escapeHtmlClient(str) {
          return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
        }
        function getCsrfToken() {
          var m = document.cookie.match(/csrf_token=([^;]+)/);
          return m ? m[1] : '';
        }
        function renderVariables(tpl) {
          var container = document.getElementById('omni-tpl-variables');
          var vars = {};
          try { vars = JSON.parse(tpl.variables_json || '{}'); } catch (e) {}
          var html = '';
          Object.keys(vars).forEach(function (key) {
            html += '<label style="font-size:0.85rem">' + escapeHtmlClient(key) + '</label>';
            html += '<input type="text" class="omni-tpl-var-input" data-key="' + escapeHtmlClient(key) + '" value="' + escapeHtmlClient(vars[key] || '') + '" style="margin-bottom:8px;">';
          });
          container.innerHTML = html || '<p style="color:var(--muted);font-size:0.85rem;">Sin variables editables.</p>';
        }
        function renderPromptPreview(tpl) {
          var inputs = preview.querySelectorAll('.omni-tpl-var-input');
          var vars = {};
          try { vars = JSON.parse(tpl.variables_json || '{}'); } catch (e) {}
          inputs.forEach(function (input) { vars[input.dataset.key] = input.value; });
          var prompt = tpl.prompt_template;
          Object.keys(vars).forEach(function (key) {
            prompt = prompt.replace(new RegExp('\\{\\s*' + key + '\\s*\\}', 'g'), vars[key] || '');
          });
          document.getElementById('omni-tpl-preview-prompt').textContent = prompt;
        }
        async function loadTemplates() {
          var params = new URLSearchParams();
          var network = document.getElementById('omni-tpl-network').value;
          var industry = document.getElementById('omni-tpl-industry').value;
          var objective = document.getElementById('omni-tpl-objective').value;
          var q = document.getElementById('omni-tpl-q').value;
          if (network && network !== 'all') params.set('network', network);
          if (industry && industry !== 'all') params.set('industry', industry);
          if (objective && objective !== 'all') params.set('objective', objective);
          if (q) params.set('q', q);
          try {
            var res = await fetch('/admin/api/content-templates?' + params.toString(), {
              headers: { 'x-csrf-token': getCsrfToken() }
            });
            var data = await res.json();
            if (!data.templates || !data.templates.length) {
              results.innerHTML = '<p style="color:var(--muted)">No se encontraron plantillas.</p>';
              return;
            }
            var html = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;">';
            data.templates.forEach(function (tpl) {
              html += '<button type="button" class="omni-tpl-card" data-id="' + tpl.id + '" style="text-align:left;background:var(--bg2);border:1px solid var(--border);border-radius:6px;padding:10px;cursor:pointer;color:var(--text);">';
              html += '<strong>' + escapeHtmlClient(tpl.name) + '</strong><br>';
              html += '<small style="color:var(--muted)">' + escapeHtmlClient(tpl.network) + ' · ' + escapeHtmlClient(tpl.objective) + '</small>';
              html += '</button>';
            });
            html += '</div>';
            results.innerHTML = html;
            results.querySelectorAll('.omni-tpl-card').forEach(function (card) {
              card.addEventListener('click', function () {
                var tpl = data.templates.find(function (t) { return String(t.id) === card.dataset.id; });
                if (!tpl) return;
                selectedTemplate = tpl;
                document.getElementById('omni-tpl-preview-name').textContent = tpl.name;
                document.getElementById('omni-tpl-preview-meta').textContent = tpl.network + ' · ' + tpl.industry + ' · ' + tpl.objective + ' · ' + tpl.tone;
                document.getElementById('omni-tpl-preview-prompt').textContent = tpl.prompt_template;
                renderVariables(tpl);
                preview.style.display = 'block';
                preview.querySelectorAll('.omni-tpl-var-input').forEach(function (input) {
                  input.addEventListener('input', function () { renderPromptPreview(tpl); });
                });
              });
            });
          } catch (err) {
            results.innerHTML = '<p style="color:var(--muted)">Error cargando plantillas.</p>';
          }
        }

        openBtn.addEventListener('click', function () {
          modal.style.display = 'flex';
          loadTemplates();
        });
        closeBtn.addEventListener('click', function () { modal.style.display = 'none'; });
        filterBtn.addEventListener('click', loadTemplates);
        modal.addEventListener('click', function (e) { if (e.target === modal) modal.style.display = 'none'; });

        useBtn.addEventListener('click', function () {
          if (!selectedTemplate) return;
          var vars = {};
          try { Object.assign(vars, JSON.parse(selectedTemplate.variables_json || '{}')); } catch (e) {}
          preview.querySelectorAll('.omni-tpl-var-input').forEach(function (input) { vars[input.dataset.key] = input.value; });
          var prompt = selectedTemplate.prompt_template;
          Object.keys(vars).forEach(function (key) {
            prompt = prompt.replace(new RegExp('\\{\\s*' + key + '\\s*\\}', 'g'), vars[key] || '');
          });
          var briefInput = document.getElementById('brief');
          if (briefInput) {
            briefInput.value = prompt;
            briefInput.dispatchEvent(new Event('input', { bubbles: true }));
          }
          var toneSelect = document.getElementById('tone');
          if (vars.tone && toneSelect && toneSelect.querySelector('option[value="' + vars.tone + '"]')) toneSelect.value = vars.tone;
          var keywordsInput = document.getElementById('keywords');
          if (vars.keywords && keywordsInput) keywordsInput.value = vars.keywords;
          modal.style.display = 'none';
        });
      });
    </script>
  `, user);
}

function omniDraftsPage(
  user: { username: string; role: string },
  ctx: TenantContext,
  filters: { channel?: string; status?: string; group?: string },
  message?: string,
  isError = false,
): string {
  const drafts = listOmniDrafts(ctx, filters);
  const pubStatus = (d: OmniDraft): string => {
    if (!d.publication_id) return '';
    const pub = db.prepare('SELECT status, error_message FROM publications WHERE id = ?').get(d.publication_id) as
      | { status: string; error_message: string | null }
      | undefined;
    if (!pub) return '';
    const label = pub.status === 'success' ? 'publicada' : pub.status === 'error' ? 'con error' : 'pendiente';
    return `<br><span class="badge ${pub.status === 'success' ? 'success' : pub.status === 'error' ? 'danger' : 'warning'}">Publicación: ${label}</span>`;
  };

  const rows = drafts.map((d) => {
    const def = OMNI_CHANNEL_MAP[d.channel];
    const reschedule = d.status === 'scheduled'
      ? `<form method="POST" action="/admin/omni/drafts/${d.id}/reschedule" class="inline-form" style="display:inline-flex;gap:4px;align-items:center">
          <input type="datetime-local" name="scheduled_at" value="${d.scheduled_at ? escapeHtml(d.scheduled_at.slice(0, 16)) : ''}">
          <button type="submit" class="secondary">Reprogramar</button>
        </form>`
      : '';
    return `<tr>
      <td>${d.id}</td>
      <td>${escapeHtml(def?.label || d.channel)}</td>
      <td>${escapeHtml(d.title.slice(0, 60))}${d.title.length > 60 ? '…' : ''}</td>
      <td>${statusBadge(d.status)}${pubStatus(d)}${d.publish_error ? `<br><span class="badge danger" title="${escapeHtml(d.publish_error)}">aviso</span>` : ''}</td>
      <td>${d.image_url ? `<img src="${escapeHtml(d.image_url)}" alt="" style="width:48px;height:48px;object-fit:cover;border-radius:4px">` : '-'}</td>
      <td>${d.scheduled_at ? escapeHtml(d.scheduled_at) : '-'}</td>
      <td class="actions">
        <a href="/admin/omni/drafts/${d.id}/edit"><button class="secondary">Editar</button></a>
        ${d.status === 'draft' ? `<form method="POST" action="/admin/omni/drafts/${d.id}/approve" style="display:inline"><button type="submit">Aprobar</button></form>` : ''}
        ${reschedule}
        <form method="POST" action="/admin/omni/drafts/${d.id}/delete" style="display:inline" data-confirm="¿Eliminar este borrador omnicanal?"><button type="submit" class="danger">Eliminar</button></form>
      </td>
    </tr>`;
  }).join('');

  const channelFilter = OMNI_CHANNELS.map(
    (c) => `<option value="${c.key}" ${filters.channel === c.key ? 'selected' : ''}>${escapeHtml(c.label)}</option>`,
  ).join('');
  const statusFilter = (['draft', 'approved', 'scheduled', 'published'] as OmniDraftStatus[]).map(
    (s) => `<option value="${s}" ${filters.status === s ? 'selected' : ''}>${s}</option>`,
  ).join('');

  // Bloque de programación: canales con borrador aprobado.
  const schedulable = publishableChannels(ctx).map((def) => {
    const draft = latestApprovedDraft(ctx, def.key);
    if (!draft) return '';
    const accounts = connectedAccounts(def, ctx);
    const connected = def.alwaysAvailable && def.key === 'blog' ? true : accounts.length > 0;
    return `<label style="display:block;margin:4px 0">
      <input type="checkbox" name="channels" value="${def.key}" ${connected ? '' : 'disabled'}>
      ${escapeHtml(def.label)} <span class="muted">(borrador #${draft.id}${connected ? '' : ' · sin conectar'})</span>
    </label>`;
  }).join('');

  return layout('Borradores omnicanal', `
    <section class="hero">
      ${backButton('/admin/omni', 'Volver al centro omnicanal')}
      <h1>Borradores omnicanal</h1>
      <p>Revisá, editá, aprobá y programá el contenido generado. Nada se publica sin tu aprobación.</p>
      ${helpLink('guides/REVIEW_WORKFLOW.md', 'Ayuda del flujo de revisión')}
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="GET" action="/admin/omni/drafts" class="inline-form" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
        <div>
          <label for="f-channel">Canal</label>
          <select id="f-channel" name="channel"><option value="">Todos</option>${channelFilter}</select>
        </div>
        <div>
          <label for="f-status">Estado</label>
          <select id="f-status" name="status"><option value="">Todos</option>${statusFilter}</select>
        </div>
        <button type="submit" class="secondary">Filtrar</button>
      </form>
    </div>
    <div class="card">
      <h2>Programar publicación</h2>
      <p class="muted">Se agenda el último borrador aprobado de cada canal marcado, usando la cola de publicación del panel.</p>
      <form method="POST" action="/admin/omni/schedule">
        ${schedulable || '<p class="muted">No hay borradores aprobados para programar.</p>'}
        <label for="scheduled_at">Fecha y hora</label>
        <input type="datetime-local" id="scheduled_at" name="scheduled_at">
        <label style="display:block;margin:6px 0">
          <input type="checkbox" name="publish_now" value="1"> Publicar ahora
        </label>
        <button type="submit">Programar seleccionados</button>
      </form>
    </div>
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Canal</th><th>Título</th><th>Estado</th><th>Imagen</th><th>Programado</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="7">No hay borradores omnicanal todavía. Generá uno desde el centro omnicanal.</td></tr>'}</tbody>
        </table>
      </div>
    </div>
  `, user);
}

function omniEditorPage(
  user: { username: string; role: string },
  draft: OmniDraft,
  message?: string,
  isError = false,
): string {
  const def = OMNI_CHANNEL_MAP[draft.channel];
  const limit = def?.charLimit || 0;
  const img = draft.image_url
    ? `<p><img src="${escapeHtml(draft.image_url)}" alt="Imagen del canal" style="max-width:280px;border-radius:6px"></p>`
    : '<p class="muted">Sin imagen todavía.</p>';

  return layout(`Editar · ${def?.label || draft.channel}`, `
    <section class="hero">
      ${backButton('/admin/omni/drafts', 'Volver a borradores')}
      <h1>Editar contenido · ${escapeHtml(def?.label || draft.channel)}</h1>
      <p>Brief original: “${escapeHtml(draft.brief.slice(0, 200))}${draft.brief.length > 200 ? '…' : ''}”</p>
      ${helpLink('guides/REVIEW_WORKFLOW.md', 'Ayuda de revisión')}
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    ${draft.publish_error ? `<div class="alert error">${escapeHtml(draft.publish_error)}</div>` : ''}
    <div class="card">
      <form method="POST" action="/admin/omni/drafts/${draft.id}/edit">
        <label for="title">Título</label>
        <input type="text" id="title" name="title" value="${escapeHtml(draft.title)}">
        <label for="content">Contenido ${limit ? `(máx. ${limit} caracteres)` : ''}</label>
        <textarea id="omni-content" name="content" rows="12" data-maxlen="${limit}" ${draft.content ? 'required' : ''}>${escapeHtml(draft.content)}</textarea>
        ${limit ? `<p class="muted"><span id="omni-count">0</span> / ${limit} caracteres</p>` : ''}
        <button type="submit">Guardar cambios</button>
      </form>
      <form method="POST" action="/admin/omni/drafts/${draft.id}/text" style="display:inline;margin-top:8px">
        <button type="submit" class="secondary">Generar texto con IA</button>
      </form>
      ${draft.status === 'draft' ? `
        <form method="POST" action="/admin/omni/drafts/${draft.id}/approve" style="margin-top:8px">
          <button type="submit">Aprobar contenido</button>
        </form>` : `<p>Estado actual: ${statusBadge(draft.status)}</p>`}
    </div>
    <div class="card">
      <h2>Imagen del canal</h2>
      ${img}
      ${def?.imageNetwork ? `
        <form method="POST" action="/admin/omni/drafts/${draft.id}/image" style="display:inline">
          <button type="submit" class="secondary">Generar imagen con IA</button>
        </form>` : '<p class="muted">Este canal no usa imagen generada.</p>'}
      <form method="POST" action="/admin/omni/drafts/${draft.id}/upload" enctype="multipart/form-data" style="margin-top:8px">
        <label for="upload">Subir imagen propia</label>
        <input type="file" id="upload" name="file" accept="image/*">
        <button type="submit" class="secondary">Subir</button>
      </form>
    </div>
    <script>
      document.addEventListener('DOMContentLoaded', function () {
        var ta = document.getElementById('omni-content');
        var counter = document.getElementById('omni-count');
        if (!ta || !counter) return;
        var max = Number(ta.dataset.maxlen || 0);
        var update = function () {
          var n = ta.value.length;
          counter.textContent = String(n);
          counter.classList.toggle('over', max > 0 && n > max);
        };
        ta.addEventListener('input', update);
        update();
      });
    </script>
  `, user);
}

// === Registro de rutas ===

export interface RegisterOmniOptions {
  /** Inyección del tick de publicación (tests usan un no-op). */
  scheduler?: () => Promise<void>;
}

/**
 * registerOmniRoutes - Registra las rutas del centro omnicanal (CW-191).
 *
 * @param app - App Hono padre.
 * @param requireAuth - Middleware factory consciente de permisos (index.ts).
 * @param renderHtml - Helper que renderiza HTML en una Response (index.ts).
 * @param options - Scheduler inyectable (opcional; default: publishScheduledPosts de index.ts).
 *
 * Rutas:
 * - GET  /admin/omni                      Hub del brief omnicanal
 * - POST /admin/omni/generate             Genera contenido por canal activo
 * - GET  /admin/omni/drafts               Tabla de borradores con filtros
 * - GET  /admin/omni/drafts/:id/edit      Editor por canal con contador
 * - POST /admin/omni/drafts/:id/edit      Guarda edición
 * - POST /admin/omni/drafts/:id/approve   Aprueba (revisión humana obligatoria)
 * - POST /admin/omni/drafts/:id/delete    Elimina
 * - POST /admin/omni/drafts/:id/reschedule Reprograma (omni_drafts + publications)
 * - POST /admin/omni/drafts/:id/text     Genera texto IA individual (misma lógica que el masivo)
 * - POST /admin/omni/drafts/:id/image     Genera imagen IA (ratio por canal)
 * - POST /admin/omni/drafts/:id/upload    Sube imagen propia
 * - POST /admin/omni/schedule             Encola publicación en la cola existente
 */
export function registerOmniRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
  options: RegisterOmniOptions = {},
) {
  const runScheduler = options.scheduler ?? defaultScheduler;

  app.get('/admin/omni', requireAuth(async (c, user) => {
    const ctx = getTenantContext(c);
    const tab = c.req.query('tab') || 'seguimiento';
    const extras: OmniHubExtras = {
      tab,
      filters: {
        estado: c.req.query('estado') || undefined,
        canal: c.req.query('canal') || undefined,
      },
    };
    if (tab === 'kit') {
      extras.kitCampaigns = listSocialcoreKitCampaigns();
      const campaignIdParam = c.req.query('campaign_id');
      if (campaignIdParam) {
        const campaignId = parseInt(campaignIdParam, 10);
        if (!isNaN(campaignId)) {
          const campaign = getSocialcoreKitCampaignById(campaignId);
          if (campaign) {
            extras.kitCurrent = campaign;
            extras.kitAssets = listSocialcoreKitAssetsByCampaign(campaignId);
          }
        }
      }
    }
    if (tab === 'crear') {
      // CW-202: acceso desde el detalle de campaña ("Generar hilo"): se
      // preselecciona la campaña para vincular el hilo generado.
      const campaignParam = parseInt(c.req.query('campaign') || '', 10);
      if (!isNaN(campaignParam) && campaignParam > 0) {
        const campaign = getCampaignById(campaignParam, ctx.isOwner ? undefined : ctx.tenantId ?? undefined);
        if (campaign) {
          extras.campaign = { id: campaign.id, name: campaign.name };
          extras.form = { brief: campaign.description || campaign.name };
        }
      }
    }
    if (tab === 'estudio') {
      // Mismo gate que GET /admin/content-studio: override explícito
      // (isContentStudioEnabled) + entitlements/override por tenant.
      const enabled = isContentStudioEnabled(ctx.tenantId ?? undefined)
        && await hasFeatureForRequest('content_studio', c);
      extras.estudio = {
        enabled,
        instagramAccounts: getAllInstagramAccounts().filter((a: any) => a.status === 'active'),
      };
    }
    return renderHtml(c, omniHubPage(user, ctx, c.req.query('message'), c.req.query('error') === '1', extras));
  }));

  // CW-191 tanda 2: salida del kit a la cola clásica de revisión. Por cada
  // copy del kit crea un draft (drafts) con sus hashtags/CTAs y el banner de
  // su red como hero_image.
  app.post('/admin/omni/kit/:campaignId/to-review', requireAuth(async (c) => {
    const ctx = getTenantContext(c);
    const campaignId = parseInt(c.req.param('campaignId'), 10);
    const campaign = isNaN(campaignId) ? undefined : getSocialcoreKitCampaignById(campaignId);
    if (!campaign) return c.notFound();
    const assets = listSocialcoreKitAssetsByCampaign(campaignId);
    const copyAssets = assets.filter((a) => a.asset_type === 'copy' && a.content.trim().length >= 10);
    if (!copyAssets.length) {
      return c.redirect('/admin/omni?tab=kit&message=' + encodeURIComponent('Este kit no tiene copies para enviar a revisión.') + '&error=1');
    }
    const tenantId = tenantIdForInsert(ctx);
    for (const copy of copyAssets) {
      const extrasOfNetwork = assets.filter(
        (a) => a.network === copy.network && (a.asset_type === 'hashtags' || a.asset_type === 'cta') && a.content.trim(),
      );
      const banner = assets.find((a) => a.network === copy.network && a.asset_type === 'image');
      createManualDraft({
        title: `[Kit #${campaignId}] ${campaign.theme} — ${copy.network}`,
        content: [copy.content, ...extrasOfNetwork.map((a) => a.content)].join('\n\n'),
        content_type: 'post',
        network: copy.network === 'all' ? null : copy.network,
        hero_image: banner?.content || null,
        tenantId,
      });
    }
    audit(c, 'create', 'drafts', undefined, `Kit #${campaignId}: ${copyAssets.length} copies enviados a la cola de revisión`);
    return c.redirect('/admin/review?message=' + encodeURIComponent(`Se enviaron ${copyAssets.length} borradores del kit #${campaignId} a la cola de revisión.`));
  }, 'posts.create'));

  app.post('/admin/omni/generate', requireAuth(async (c, user) => {
    const ctx = getTenantContext(c);
    const body = await c.req.parseBody();
    const b = body as Record<string, unknown>;
    const brief = String(b.brief || '').trim();
    if (brief.length < 10) {
      return renderHtml(c, omniHubPage(user, ctx, 'El brief es demasiado corto: contanos un poco más.', true), 400);
    }

    // Granularidad por canal (iteración owner). La UI manda channels_present=1
    // como sentinel: si viene, respetamos checkboxes (globales + overrides por
    // canal); si no, es un cliente legacy/API y se genera texto para todos los
    // canales activos (comportamiento original).
    const actives = activeChannels(ctx);
    const channelSelection: Record<string, { text: boolean; image: boolean }> = {};
    if (b.channels_present === '1') {
      const globalText = b.gen_text === '1';
      const globalImage = b.gen_image === '1';
      for (const def of actives) {
        if (b[`ch_${def.key}`] !== '1') continue; // canal desmarcado: no se genera
        const text = b[`text_${def.key}_custom`] === '1' ? b[`text_${def.key}`] === '1' : globalText;
        const image = b[`image_${def.key}_custom`] === '1' ? b[`image_${def.key}`] === '1' : globalImage;
        channelSelection[def.key] = { text, image };
      }
      if (Object.keys(channelSelection).length === 0) {
        return renderHtml(c, omniHubPage(user, ctx, 'Elegí al menos un canal para generar.', true), 400);
      }
      if (!Object.values(channelSelection).some((s) => s.text || s.image)) {
        return renderHtml(c, omniHubPage(user, ctx, 'Elegí al menos texto o imagen para generar.', true), 400);
      }
    } else {
      for (const def of actives) channelSelection[def.key] = { text: true, image: false };
    }

    // CW-191 tanda 2: opciones avanzadas heredadas del composer legacy
    // (/admin/generate). Temperature 0-2; ausente/inválido = default del modelo.
    const temperatureRaw = String(b.temperature || '').trim();
    const temperatureNum = parseFloat(temperatureRaw);
    const temperature = temperatureRaw !== '' && !isNaN(temperatureNum) && temperatureNum >= 0 && temperatureNum <= 2 ? temperatureNum : undefined;
    const isThread = b.is_thread === '1' || b.is_thread === 'on';
    const threadCount = Math.max(3, Math.min(10, parseInt(String(b.thread_count || '5'), 10) || 5));
    const formValues: NonNullable<OmniHubExtras['form']> = {
      brief, goal: String(b.goal || ''), tone: String(b.tone || ''),
      audience: String(b.audience || '').trim(), keywords: String(b.keywords || '').trim(),
      cta: String(b.cta || '').trim(), link: String(b.link || '').trim(),
      temperature: temperatureRaw, isThread, threadCount,
    };

    // CW-202: campaña editorial preseleccionada (detalle de campaña → Generar
    // hilo). Se valida con scope de tenant; si no existe, se ignora.
    const linkedCampaignId = parseInt(String(b.campaign_id || ''), 10);
    const linkedCampaign = !isNaN(linkedCampaignId) && linkedCampaignId > 0
      ? getCampaignById(linkedCampaignId, ctx.isOwner ? undefined : ctx.tenantId ?? undefined)
      : undefined;
    if (linkedCampaign) formValues.campaignId = linkedCampaign.id;

    // Anti-repetición (mismo guard que /admin/generate): si el usuario pidió
    // verificar y no confirmó todavía, cortamos acá y le pedimos confirmación.
    const checkRepetition = b.check_repetition === '1' || b.check_repetition === 'on';
    const confirmRepetition = b.confirm_repetition === '1' || b.confirm_repetition === 'on';
    if (checkRepetition && !confirmRepetition) {
      const repetition = await findSimilarRecentTopics(brief, formValues.keywords || '', 30, 0.85);
      if (repetition.hasRepetition && repetition.similar.length) {
        return renderHtml(c, omniHubPage(
          user, ctx,
          `Atención: se detectaron ${repetition.similar.length} tema(s) similar(es) reciente(s). Podés generar igual marcando "Generar de todos modos" o elegí uno de los ángulos sugeridos.`,
          true,
          { tab: 'crear', form: formValues, repetitionWarning: { count: repetition.similar.length, angles: repetition.suggestedAngles || [] } },
        ));
      }
    }

    // Modo hilo para X (heredado de /admin/generate): reemplaza el post suelto
    // del canal x por una serie de posts conectados en la cola clásica de
    // revisión (drafts). Los demás canales siguen el flujo omnicanal.
    let threadCountCreated = 0;
    if (isThread && channelSelection.x?.text) {
      const result = await generateCampaignThread(
        {
          // CW-202: sin campaña vinculada el id queda undefined (el -1 previo
          // violaba la FK drafts.campaign_id → campaigns.id y rompía el hilo).
          id: linkedCampaign?.id, name: brief, description: null, objective: null,
          target_audience: formValues.audience, keywords: formValues.keywords,
          status: 'active', desired_posts: threadCount, posts_created: 0,
          created_at: '', updated_at: '',
        } as any,
        threadCount,
        undefined,
      );
      if (!result.success) {
        return renderHtml(c, omniHubPage(user, ctx, result.error || 'No se pudo generar el hilo. Probá de nuevo en unos minutos.', true, { tab: 'crear', form: formValues }), 500);
      }
      threadCountCreated = result.draftIds?.length || 0;
      // CW-202: con campaña vinculada, el hilo queda ordenado dentro de la
      // campaña (mismo criterio que el flujo clásico /admin/generate).
      if (linkedCampaign) {
        const linkStmt = db.prepare('UPDATE drafts SET campaign_id = ?, campaign_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
        for (let i = 0; i < (result.draftIds || []).length; i++) {
          linkStmt.run(linkedCampaign.id, i + 1, result.draftIds![i]);
        }
      }
      delete channelSelection.x;
    }

    const tone = String(b.tone || 'neutral') as RepurposeTone;
    let groupId = '';
    let drafts: Awaited<ReturnType<typeof generateOmniContent>>['drafts'] = [];
    if (Object.keys(channelSelection).length > 0) {
      const generated = await generateOmniContent(ctx, brief, {
        goal: String(b.goal || ''),
        tone: REPURPOSE_TONES.some((t) => t.value === tone) ? tone : 'neutral',
        audience: formValues.audience,
        keywords: formValues.keywords,
        cta: formValues.cta,
        link: formValues.link,
        channelSelection,
        temperature,
      });
      groupId = generated.groupId;
      drafts = generated.drafts;
    }
    audit(c, 'create', 'omni_drafts', undefined, `Omni generó ${drafts.length} borradores (grupo ${groupId || 'hilo'})`);
    const errors = drafts.filter((d) => d.publish_error).length;
    const parts: string[] = [];
    if (drafts.length) parts.push(`Se generaron ${drafts.length} borradores${errors ? ` (${errors} con avisos)` : ''}`);
    if (threadCountCreated) parts.push(`Se creó un hilo de X de ${threadCountCreated} posts en la cola de revisión`);
    const msg = (parts.join('. ') || 'No se generó contenido.') + '. Revisalos antes de aprobar.';
    if (drafts.length) {
      return c.redirect(`/admin/omni/drafts?group=${encodeURIComponent(groupId)}&message=${encodeURIComponent(msg)}&error=0`);
    }
    return c.redirect('/admin/review?message=' + encodeURIComponent(msg));
  }));

  app.get('/admin/omni/drafts', requireAuth(async (c, user) => {
    const ctx = getTenantContext(c);
    return renderHtml(
      c,
      omniDraftsPage(
        user,
        ctx,
        {
          channel: c.req.query('channel') || undefined,
          status: c.req.query('status') || undefined,
          group: c.req.query('group') || undefined,
        },
        c.req.query('message'),
        c.req.query('error') === '1',
      ),
    );
  }));

  app.get('/admin/omni/drafts/:id/edit', requireAuth(async (c, user) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'), 10);
    const draft = isNaN(id) ? undefined : getOmniDraft(ctx, id);
    if (!draft) return c.notFound();
    return renderHtml(c, omniEditorPage(user, draft, c.req.query('message'), c.req.query('error') === '1'));
  }));

  app.post('/admin/omni/drafts/:id/edit', requireAuth(async (c, user) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'), 10);
    const draft = isNaN(id) ? undefined : getOmniDraft(ctx, id);
    if (!draft) return c.notFound();
    const body = await c.req.parseBody();
    const title = String(body.title || '').trim() || draft.title;
    const content = String(body.content || '').trim();
    if (!content) {
      return renderHtml(c, omniEditorPage(user, draft, 'El contenido no puede estar vacío.', true), 400);
    }
    updateOmniDraft(ctx, id, { title, content, publish_error: null });
    audit(c, 'update', 'omni_drafts', id, `Borrador omnicanal #${id} editado`);
    return c.redirect(`/admin/omni/drafts/${id}/edit?message=${encodeURIComponent('Cambios guardados.')}&error=0`);
  }));

  app.post('/admin/omni/drafts/:id/approve', requireAuth(async (c) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'), 10);
    const draft = isNaN(id) ? undefined : getOmniDraft(ctx, id);
    if (!draft) return c.notFound();
    if (!draft.content.trim()) {
      return c.redirect(`/admin/omni/drafts?message=${encodeURIComponent('No se puede aprobar un borrador vacío. Editá el contenido primero.')}&error=1`);
    }
    if (draft.status === 'draft' || draft.status === 'approved') {
      updateOmniDraft(ctx, id, { status: 'approved' });
      audit(c, 'approve', 'omni_drafts', id, `Borrador omnicanal #${id} aprobado`);
    }
    return c.redirect(`/admin/omni/drafts?message=${encodeURIComponent(`Borrador #${id} aprobado. Ya se puede programar.`)}&error=0`);
  }));

  app.post('/admin/omni/drafts/:id/delete', requireAuth(async (c) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'), 10);
    if (isNaN(id)) return c.notFound();
    deleteOmniDraft(ctx, id);
    audit(c, 'delete', 'omni_drafts', id, `Borrador omnicanal #${id} eliminado`);
    return c.redirect(`/admin/omni/drafts?message=${encodeURIComponent('Borrador eliminado.')}&error=0`);
  }));

  app.post('/admin/omni/drafts/:id/reschedule', requireAuth(async (c) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'), 10);
    const draft = isNaN(id) ? undefined : getOmniDraft(ctx, id);
    if (!draft) return c.notFound();
    const body = await c.req.parseBody();
    const publishNow = body.publish_now === '1' || body.publish_now === 'on';
    const raw = publishNow ? new Date().toISOString() : String(body.scheduled_at || '');
    if (!raw) {
      return c.redirect(`/admin/omni/drafts?message=${encodeURIComponent('Elegí una fecha de programación.')}&error=1`);
    }
    const scheduledAt = normalizeScheduledAt(raw);
    updateOmniDraft(ctx, id, { scheduled_at: scheduledAt });
    if (draft.publication_id) {
      db.prepare('UPDATE publications SET scheduled_at = ?, status = ? WHERE id = ?')
        .run(scheduledAt, 'pending', draft.publication_id);
    }
    audit(c, 'update', 'omni_drafts', id, `Borrador omnicanal #${id} reprogramado para ${scheduledAt}`);
    return c.redirect(`/admin/omni/drafts?message=${encodeURIComponent(`Reprogramado para ${scheduledAt}.`)}&error=0`);
  }));

  app.post('/admin/omni/drafts/:id/text', requireAuth(async (c) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'), 10);
    const draft = isNaN(id) ? undefined : getOmniDraft(ctx, id);
    if (!draft) return c.notFound();
    const def = OMNI_CHANNEL_MAP[draft.channel];
    if (!def) return c.notFound();
    // Reusa la MISMA lógica de generación que el flujo masivo
    // (generateChannelText → repurposeContent / generateContent).
    const generated = await generateChannelText({ def, brief: draft.brief, extraContext: '' });
    if (!generated.content) {
      return c.redirect(`/admin/omni/drafts/${id}/edit?message=${encodeURIComponent(generated.publishError || 'No se pudo generar el texto.')}&error=1`);
    }
    updateOmniDraft(ctx, id, {
      title: generated.title || draft.title,
      content: generated.content,
      publish_error: null,
    });
    audit(c, 'update', 'omni_drafts', id, `Texto IA regenerado para borrador omnicanal #${id}`);
    return c.redirect(`/admin/omni/drafts/${id}/edit?message=${encodeURIComponent('Texto generado con IA.')}&error=0`);
  }));

  app.post('/admin/omni/drafts/:id/image', requireAuth(async (c) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'), 10);
    const draft = isNaN(id) ? undefined : getOmniDraft(ctx, id);
    if (!draft) return c.notFound();
    const def = OMNI_CHANNEL_MAP[draft.channel];
    if (!def?.imageNetwork) {
      return c.redirect(`/admin/omni/drafts/${id}/edit?message=${encodeURIComponent('Este canal no usa imagen generada.')}&error=1`);
    }
    const result = await generateImage({
      prompt: draft.brief,
      network: def.imageNetwork,
      slug: `omni-${draft.channel}-${draft.id}`,
    });
    if (!result.success || !(result.path || result.url)) {
      logger.warn('[omnichannel] generateImage falló:', result.error);
      return c.redirect(`/admin/omni/drafts/${id}/edit?message=${encodeURIComponent(`No se pudo generar la imagen: ${result.error || 'error desconocido'}`)}&error=1`);
    }
    updateOmniDraft(ctx, id, { image_url: result.path || result.url || null });
    audit(c, 'update', 'omni_drafts', id, `Imagen IA generada para borrador omnicanal #${id} (${def.imageNetwork})`);
    return c.redirect(`/admin/omni/drafts/${id}/edit?message=${encodeURIComponent('Imagen generada.')}&error=0`);
  }));

  app.post('/admin/omni/drafts/:id/upload', requireAuth(async (c) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'), 10);
    const draft = isNaN(id) ? undefined : getOmniDraft(ctx, id);
    if (!draft) return c.notFound();
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      return c.redirect(`/admin/omni/drafts/${id}/edit?message=${encodeURIComponent('Elegí un archivo de imagen.')}&error=1`);
    }
    try {
      const url = await saveUploadedFile(file, 'image');
      updateOmniDraft(ctx, id, { image_url: url });
      audit(c, 'update', 'omni_drafts', id, `Imagen propia subida para borrador omnicanal #${id}`);
      return c.redirect(`/admin/omni/drafts/${id}/edit?message=${encodeURIComponent('Imagen subida.')}&error=0`);
    } catch (err: any) {
      return c.redirect(`/admin/omni/drafts/${id}/edit?message=${encodeURIComponent(err?.message || 'No se pudo subir la imagen.')}&error=1`);
    }
  }));

  app.post('/admin/omni/schedule', requireAuth(async (c) => {
    const ctx = getTenantContext(c);
    const body = await c.req.parseBody({ all: true });
    const rawChannels = body.channels;
    const channels = (Array.isArray(rawChannels) ? rawChannels : rawChannels ? [rawChannels] : []).map(String);
    const publishNow = body.publish_now === '1' || body.publish_now === 'on';
    const rawWhen = publishNow ? new Date().toISOString() : String(body.scheduled_at || '');
    if (!rawWhen || isNaN(new Date(rawWhen.includes('T') && !rawWhen.endsWith('Z') ? rawWhen : rawWhen).getTime())) {
      return c.redirect(`/admin/omni/drafts?message=${encodeURIComponent('Elegí una fecha y hora de programación (o marcá “Publicar ahora”).')}&error=1`);
    }
    const scheduledAt = normalizeScheduledAt(rawWhen);
    const messages: string[] = [];
    let enqueued = 0;

    for (const key of channels) {
      const def = OMNI_CHANNEL_MAP[key];
      if (!def) continue;
      const draft = latestApprovedDraft(ctx, key);
      if (!draft) {
        messages.push(`${def.label}: sin borrador aprobado.`);
        continue;
      }
      try {
        if (key === 'email') {
          updateOmniDraft(ctx, draft.id, {
            status: 'scheduled',
            scheduled_at: scheduledAt,
            publish_error: 'Email: queda como borrador para el Mailing Studio (integración pendiente). No se agenda envío.',
          });
          messages.push(`${def.label}: guardado como borrador para Mailing Studio.`);
          continue;
        }
        if (!def.publicationChannel) continue;
        const accounts = connectedAccounts(def, ctx);
        if (!accounts.length) {
          updateOmniDraft(ctx, draft.id, {
            status: 'scheduled',
            scheduled_at: scheduledAt,
            publish_error: 'Falta conectar una cuenta activa de este canal. Conectala y reprogramá.',
          });
          messages.push(`${def.label}: falta conectar el canal.`);
          continue;
        }
        // Reuso de la infra de publicación existente: draft real + publications
        // (status 'pending'), que el tick publishScheduledPosts() ya procesa
        // para todos los conectores (CW-172 incluido).
        const realDraft = createManualDraft({
          title: draft.title,
          content: draft.content,
          content_type: def.publicationChannel === 'blog' ? 'article' : 'post',
          status: 'approved',
          hero_image: draft.image_url,
          hero_alt: draft.image_url ? `Imagen ${def.label}` : null,
          network: def.publicationChannel,
          keywords: '',
          tenantId: tenantIdForInsert(ctx),
        });
        const publication = createPublication({
          draftId: realDraft.id,
          channel: def.publicationChannel,
          accountId: accounts[0].id,
          scheduledAt,
          imagePath: draft.image_url,
        });
        updateOmniDraft(ctx, draft.id, {
          status: 'scheduled',
          scheduled_at: scheduledAt,
          publication_id: publication.id,
          draft_id: realDraft.id,
          publish_error: null,
        });
        enqueued++;
        messages.push(`${def.label}: programado (${scheduledAt}).`);
      } catch (err: any) {
        logger.error('[omnichannel] schedule falló para', key, err?.message || String(err));
        updateOmniDraft(ctx, draft.id, { publish_error: `Error al programar: ${err?.message || 'desconocido'}` });
        messages.push(`${def.label}: error al programar.`);
      }
    }

    if (enqueued > 0) {
      try {
        await runScheduler();
      } catch (err: any) {
        // La publicación queda 'pending' en publications y el tick la retoma.
        logger.error('[omnichannel] scheduler error (la cola retoma en el próximo ciclo):', err?.message || String(err));
      }
    }
    audit(c, 'schedule', 'omni_drafts', undefined, `Omni programó ${enqueued} canal/es para ${scheduledAt}`);
    return c.redirect(`/admin/omni/drafts?message=${encodeURIComponent(messages.join(' ') || 'No se seleccionó ningún canal.')}&error=${messages.some((m) => m.includes('error') || m.includes('falta') || m.includes('sin borrador')) ? '1' : '0'}`);
  }));
}
