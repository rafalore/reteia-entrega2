import { z } from 'zod';
import {
  db,
  getDraftById,
  createManualDraft,
  createRecyclingQueueItem,
  getRecyclingQueueItemById,
  listRecyclingQueueItems,
  updateRecyclingQueueItem,
  deleteRecyclingQueueItem,
  incrementRecyclingRepeatCount,
  type RecyclingQueueItem,
  type RecyclingQueueStatus,
  type PublicationChannel,
} from './db';
import { generateContent, buildSystemPrompt } from './llm';
import { logger } from './logger';

export interface EvergreenSuggestion {
  publication_id: number;
  draft_id: number;
  title: string;
  channel: PublicationChannel;
  account_id: number | null;
  published_at: string;
  engagement_score: number;
  likes: number;
  comments: number;
  shares: number;
  impressions: number | null;
  clicks: number | null;
}

export interface RecyclingCreateInput {
  draftId: number;
  originalPublicationId?: number | null;
  channel: PublicationChannel;
  accountId?: number | null;
  intervalDays?: number;
  variationPrompt?: string | null;
  maxRepeats?: number;
  createdBy?: number | null;
}

export interface RecyclingPublishResult {
  success: boolean;
  itemId: number;
  draftId?: number;
  publicationId?: number;
  error?: string;
}

export type RecyclingPublisher = () => Promise<void>;

export const recyclingCreateSchema = z.object({
  draft_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  original_publication_id: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined ? null : Number(v))),
  channel: z.string().min(1, 'El canal es obligatorio'),
  account_id: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined ? null : Number(v))),
  interval_days: z.union([z.string(), z.number()]).default(30).transform((v) => Number(v)),
  variation_prompt: z.string().optional().transform((v) => (v === undefined || v === null ? null : v)),
  max_repeats: z.union([z.string(), z.number()]).default(5).transform((v) => Number(v)),
});

const DEFAULT_VARIATION_PROMPT = `Reescribí el siguiente contenido como una variación fresca para republicar.
- Mantené la idea central y el mensaje clave.
- Cambiá la estructura, el gancho inicial y las frases de transición.
- Conservá el tono y la extensión aproximada.
- No uses metatexto como "Aquí tienes..." ni "Versión alternativa".
- Devolvé solo el texto listo para publicar.`;

/**
 * Analiza publicaciones pasadas y sugiere candidatos evergreen.
 * El engagement se calcula como likes + comments + shares.
 */
export function suggestEvergreenPosts(minEngagement = 10, days = 180, limit = 20): EvergreenSuggestion[] {
  const rows = db.prepare(`
    SELECT
      p.id AS publication_id,
      p.draft_id,
      COALESCE(d.title, 'Sin título') AS title,
      p.channel,
      p.account_id,
      p.published_at,
      COALESCE(la.likes, 0) AS likes,
      COALESCE(la.comments, 0) AS comments,
      COALESCE(la.shares, 0) AS shares,
      la.impressions,
      la.clicks
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    LEFT JOIN linkedin_analytics la ON la.publication_id = p.id
    WHERE p.status = 'success'
      AND p.published_at IS NOT NULL
      AND p.published_at >= datetime('now', '-${days} days')
    ORDER BY (COALESCE(la.likes, 0) + COALESCE(la.comments, 0) + COALESCE(la.shares, 0)) DESC
    LIMIT ?
  `).all(limit) as Array<{
    publication_id: number;
    draft_id: number;
    title: string;
    channel: PublicationChannel;
    account_id: number | null;
    published_at: string;
    likes: number;
    comments: number;
    shares: number;
    impressions: number | null;
    clicks: number | null;
  }>;

  return rows
    .map((r) => ({
      ...r,
      engagement_score: r.likes + r.comments + r.shares,
    }))
    .filter((r) => r.engagement_score >= minEngagement);
}

/**
 * Genera una variación del contenido original usando LLM.
 * Si el LLM no está disponible, devuelve una variación manual de fallback.
 */
export async function generateVariation(
  originalDraft: { title: string; content: string; keywords?: string; target?: string },
  variationPrompt?: string | null,
  llm?: (prompt: string, system: string) => Promise<{ success: boolean; text: string; error?: string }>
): Promise<{ success: boolean; text: string; error?: string }> {
  const system = buildSystemPrompt(variationPrompt || DEFAULT_VARIATION_PROMPT, {
    draft_title: originalDraft.title,
    draft_keywords: originalDraft.keywords || '',
    draft_target: originalDraft.target || '',
  });

  const userPrompt = `Título original: ${originalDraft.title}\n\nContenido original:\n${originalDraft.content}\n\nGenerá una variación fresca lista para publicar.`;

  try {
    if (llm) {
      const result = await llm(userPrompt, system);
      if (result.success && result.text?.trim()) {
        return { success: true, text: result.text.trim() };
      }
      return { success: false, text: fallbackVariation(originalDraft.content), error: result.error || 'LLM devolvió texto vacío' };
    }

    const result = await generateContent({ prompt: userPrompt, system });
    if (result.success && result.text?.trim()) {
      return { success: true, text: result.text.trim() };
    }
    return { success: false, text: fallbackVariation(originalDraft.content), error: result.error || 'LLM devolvió texto vacío' };
  } catch (err: any) {
    logger.warn('[recycling] Error generando variación:', err.message);
    return { success: false, text: fallbackVariation(originalDraft.content), error: err.message };
  }
}

function fallbackVariation(content: string): string {
  return content
    .split('\n')
    .map((line, i) => (i === 0 ? `🔄 ${line}` : line))
    .join('\n');
}

/**
 * Crea un nuevo item en la cola de recycling con estado pending (requiere aprobación).
 */
export function createRecyclingItem(
  fields: RecyclingCreateInput & { createdBy?: number | null }
): RecyclingQueueItem {
  const draft = getDraftById(fields.draftId);
  if (!draft) {
    throw new Error(`Borrador #${fields.draftId} no encontrado`);
  }

  const intervalDays = Math.max(1, fields.intervalDays ?? 30);
  const nextRunAt = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000).toISOString();

  return createRecyclingQueueItem({
    draftId: fields.draftId,
    originalPublicationId: fields.originalPublicationId ?? null,
    channel: fields.channel,
    accountId: fields.accountId ?? null,
    status: 'pending',
    intervalDays,
    nextRunAt,
    variationPrompt: fields.variationPrompt ?? null,
    maxRepeats: Math.max(1, fields.maxRepeats ?? 5),
    repeatCount: 0,
    createdBy: fields.createdBy ?? null,
  });
}

/**
 * Devuelve items de recycling cuya próxima ejecución ya venció y están listos para publicar.
 */
export function getDueRecyclingItems(): RecyclingQueueItem[] {
  const now = new Date().toISOString();
  return listRecyclingQueueItems({
    status: ['scheduled', 'approved'],
    dueBefore: now,
    limit: 100,
  });
}

/**
 * Aprueba un item pendiente y lo marca como scheduled para su próxima ejecución.
 */
export function approveRecyclingItem(id: number): RecyclingQueueItem | undefined {
  const item = getRecyclingQueueItemById(id);
  if (!item) return undefined;
  if (item.status !== 'pending' && item.status !== 'paused') return item;

  const nextRunAt = item.next_run_at || new Date(Date.now() + item.interval_days * 24 * 60 * 60 * 1000).toISOString();
  updateRecyclingQueueItem(id, { status: 'scheduled', next_run_at: nextRunAt });
  return getRecyclingQueueItemById(id);
}

/**
 * Pausa un item activo o scheduled.
 */
export function pauseRecyclingItem(id: number): RecyclingQueueItem | undefined {
  const item = getRecyclingQueueItemById(id);
  if (!item) return undefined;
  updateRecyclingQueueItem(id, { status: 'paused' });
  return getRecyclingQueueItemById(id);
}

/**
 * Elimina un item de la cola.
 */
export function removeRecyclingItem(id: number): boolean {
  const item = getRecyclingQueueItemById(id);
  if (!item) return false;
  deleteRecyclingQueueItem(id);
  return true;
}

/**
 * Publica un item de recycling: genera un nuevo draft variado, inserta una publicación
 * programada para ahora y delega al scheduler existente.
 */
export async function publishRecyclingItem(
  item: RecyclingQueueItem,
  publisher?: RecyclingPublisher
): Promise<RecyclingPublishResult> {
  const originalDraft = getDraftById(item.draft_id);
  if (!originalDraft) {
    return { success: false, itemId: item.id, error: `Borrador original #${item.draft_id} no encontrado` };
  }

  if (item.repeat_count >= item.max_repeats) {
    updateRecyclingQueueItem(item.id, { status: 'paused' });
    return { success: false, itemId: item.id, error: 'Se alcanzó el máximo de repeticiones' };
  }

  const variation = await generateVariation(originalDraft, item.variation_prompt);
  const variedContent = variation.success ? variation.text : fallbackVariation(originalDraft.content);

  const newDraft = createManualDraft({
    title: originalDraft.title,
    content: variedContent,
    content_type: originalDraft.content_type,
    category: originalDraft.category,
    country: originalDraft.country,
    tone: originalDraft.tone || undefined,
    keywords: originalDraft.keywords || undefined,
    target: originalDraft.target || undefined,
    hero_image: originalDraft.hero_image,
    hero_alt: originalDraft.hero_alt,
    network: item.channel,
    status: 'approved',
  });

  const scheduledAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const insert = db.prepare(`
    INSERT INTO publications (draft_id, channel, account_id, scheduled_at, status)
    VALUES (?, ?, ?, ?, 'pending')
  `);
  const result = insert.run(newDraft.id, item.channel, item.account_id ?? null, scheduledAt);
  const publicationId = Number(result.lastInsertRowid);

  incrementRecyclingRepeatCount(item.id);

  const repeatCount = item.repeat_count + 1;
  const nextRunAt = new Date(Date.now() + item.interval_days * 24 * 60 * 60 * 1000).toISOString();
  const newStatus: RecyclingQueueStatus = repeatCount >= item.max_repeats ? 'paused' : 'scheduled';
  updateRecyclingQueueItem(item.id, {
    status: newStatus,
    next_run_at: nextRunAt,
  });

  try {
    if (publisher) {
      await publisher();
    } else {
      // Importación dinámica para evitar ciclo con index.ts
      const { publishScheduledPosts } = await import('./index.js');
      await publishScheduledPosts();
    }
  } catch (err: any) {
    logger.error('[recycling] Error ejecutando scheduler después de crear publicación:', err.message);
    // La publicación queda pending y el scheduler la reintentará en el próximo ciclo.
  }

  return {
    success: true,
    itemId: item.id,
    draftId: newDraft.id,
    publicationId,
  };
}

/**
 * Procesa todos los items de recycling vencidos.
 */
export async function processDueRecyclingItems(publisher?: RecyclingPublisher): Promise<RecyclingPublishResult[]> {
  const due = getDueRecyclingItems();
  const results: RecyclingPublishResult[] = [];

  for (const item of due) {
    try {
      const result = await publishRecyclingItem(item, publisher);
      results.push(result);
    } catch (err: any) {
      logger.error('[recycling] Error procesando item', item.id, err.message);
      results.push({ success: false, itemId: item.id, error: err.message });
    }
  }

  return results;
}
