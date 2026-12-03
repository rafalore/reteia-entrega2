/**
 * repurposing-routes.ts - HTTP routes for turning long-form drafts into
 * network-specific social-media variants.
 *
 * Registers the UI wizard and approval endpoints under /admin/review/:id/repurpose.
 * It delegates AI generation to the repurposing module, scores each variant, and
 * creates child drafts when the user approves a generated post.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono, Context } from 'hono';
import { z } from 'zod';
import {
  createManualDraft,
  createAssetRelation,
  getDraftById,
} from './db';
import {
  repurposeContent,
  scoreRepurposedPost,
  validateRepurposedPosts,
  type SupportedNetwork,
  type RepurposeTone,
  type RepurposeLength,
  type RepurposeFormat,
  SUPPORTED_NETWORKS,
  REPURPOSE_TONES,
  REPURPOSE_LENGTHS,
} from './repurposing';
import { repurposingPage } from './views';
import { resolveSafeImageInputPath } from './image';
import { audit } from './rbac';
import { logger } from './logger';

/**
 * jsonBody - Safely read and parse JSON from the request body.
 */
function jsonBody(c: Context): Promise<unknown> {
  return c.req.json().catch(() => ({}));
}

const repurposePreviewSchema = z.object({
  type: z.enum(['text', 'url', 'pdf', 'video', 'image', 'blog_draft']),
  text: z.string().optional(),
  url: z.string().optional(),
  pdfText: z.string().optional(),
  videoProjectId: z.union([z.number(), z.string()]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
  imagePath: z.string().optional(),
  blogDraftId: z.union([z.number(), z.string()]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
  id: z.union([z.number(), z.string()]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
  networks: z.array(z.string()).optional(),
  format: z.enum(['linkedin_post', 'x_thread', 'instagram_caption', 'facebook_post', 'bluesky_post', 'youtube_description', 'threads_post', 'mastodon_post']).optional(),
  tone: z.enum(['professional', 'casual', 'witty', 'inspiring', 'promotional', 'neutral']).optional(),
  length: z.enum(['short', 'medium', 'long']).optional(),
  llmConfigId: z.union([z.number(), z.string()]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
  extraContext: z.string().optional(),
});

const repurposeSaveSchema = z.object({
  sourceType: z.enum(['draft']).optional(),
  sourceId: z.union([z.number(), z.string()]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
  drafts: z.array(z.object({
    title: z.string(),
    content: z.string(),
    network: z.string().optional(),
    angle: z.string().optional(),
  })).default([]),
});

/**
 * NETWORK_LABELS - Human-readable names for each supported social network.
 *
 * Used by the repurposing UI when rendering network selection controls.
 */
const NETWORK_LABELS: Record<string, string> = {
  linkedin_personal: 'LinkedIn',
  twitter: 'X / Twitter',
  facebook_page: 'Facebook',
  instagram: 'Instagram',
  bluesky: 'Bluesky',
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
  google_business: 'Google Business',
  youtube: 'YouTube',
  threads: 'Threads',
  mastodon: 'Mastodon',
};

/**
 * networkToFormat - Map a social-network identifier to its repurposing format.
 *
 * @param network - Supported network key.
 * @returns The matching RepurposeFormat, or undefined if unsupported.
 */
function networkToFormat(network: string): RepurposeFormat | undefined {
  const map: Record<string, RepurposeFormat> = {
    linkedin_personal: 'linkedin_post',
    twitter: 'x_thread',
    facebook_page: 'facebook_post',
    instagram: 'instagram_caption',
    bluesky: 'bluesky_post',
    youtube: 'youtube_description',
    threads: 'threads_post',
    mastodon: 'mastodon_post',
  };
  return map[network];
}

/**
 * parseNetworks - Extract the list of target networks from the request body.
 *
 * Accepts both comma-separated strings and arrays, filters out unsupported
 * values, and defaults to LinkedIn when nothing valid is provided.
 *
 * @param body - Raw form body.
 * @returns Array of SupportedNetwork values.
 */
function parseNetworks(body: Record<string, unknown>): SupportedNetwork[] {
  const raw = body.networks;
  if (Array.isArray(raw)) {
    return raw.filter((n): n is SupportedNetwork => SUPPORTED_NETWORKS.includes(n as SupportedNetwork));
  }
  if (typeof raw === 'string' && raw) {
    return raw.split(',').filter((n): n is SupportedNetwork => SUPPORTED_NETWORKS.includes(n as SupportedNetwork));
  }
  return ['linkedin_personal'] as SupportedNetwork[];
}

/**
 * parseTone - Validate and return the requested repurposing tone.
 *
 * @param body - Raw form body.
 * @returns A supported RepurposeTone, or undefined if absent/invalid.
 */
function parseTone(body: Record<string, unknown>): RepurposeTone | undefined {
  const tone = String(body.tone || '');
  if (REPURPOSE_TONES.some((t) => t.value === tone)) {
    return tone as RepurposeTone;
  }
  return undefined;
}

/**
 * parseLength - Validate and return the requested repurposing length.
 *
 * @param body - Raw form body.
 * @returns A supported RepurposeLength, or undefined if absent/invalid.
 */
function parseLength(body: Record<string, unknown>): RepurposeLength | undefined {
  const length = String(body.length || '');
  if (REPURPOSE_LENGTHS.some((l) => l.value === length)) {
    return length as RepurposeLength;
  }
  return undefined;
}

/**
 * VariantWithScore - Generated post enriched with a quality score and format.
 */
interface VariantWithScore {
  network: string;
  angle: string;
  title: string;
  content: string;
  score: number;
  format?: RepurposeFormat;
}

/**
 * registerRepurposingRoutes - Register UI and API routes for repurposing a
 * long-form draft into network-specific variants.
 *
 * @param app - Parent Hono application.
 * @param requireAuth - Permission-aware middleware factory.
 * @param renderHtml - Helper that renders HTML into a Response.
 *
 * Routes:
 * - GET  /admin/review/:id/repurpose
 * - POST /admin/review/:id/repurpose/generate
 * - POST /admin/review/:id/repurpose/approve
 * - POST /admin/review/:id/repurpose/reject
 * - POST /admin/api/repurpose/preview
 * - POST /admin/api/repurpose/save
 */
export function registerRepurposingRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  app.get('/admin/review/:id/repurpose', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id'), 10);
    if (isNaN(id)) return c.redirect('/admin/review');

    const draft = getDraftById(id);
    if (!draft) return c.notFound();

    const message = c.req.query('message');
    const isError = c.req.query('error') === '1';

    return renderHtml(
      c,
      repurposingPage(user, draft, [], { networks: ['linkedin_personal'], tone: 'neutral', length: 'medium' }, message, isError),
    );
  }));

  app.post('/admin/review/:id/repurpose/generate', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id'), 10);
    if (isNaN(id)) return c.redirect('/admin/review');

    const draft = getDraftById(id);
    if (!draft) return c.notFound();

    const body = await c.req.parseBody();
    const networks = parseNetworks(body as Record<string, unknown>);
    const tone = parseTone(body as Record<string, unknown>);
    const length = parseLength(body as Record<string, unknown>);

    let variants: VariantWithScore[] = [];
    let errorMessage = '';

    try {
      const generated = await repurposeContent(
        { type: 'blog_draft', blogDraftId: id },
        { networks, tone, length },
      );
      variants = generated.map((post) => {
        const format = networkToFormat(post.network);
        return { ...post, score: scoreRepurposedPost(post, format), format };
      });
      audit(c, 'generate', 'posts', id, `Repurpose generó ${variants.length} variantes para ${networks.join(', ')}`);
    } catch (err: any) {
      logger.error('[repurposing-routes] generate error:', err?.message || String(err));
      errorMessage = err?.message || 'Error al generar variantes.';
    }

    return renderHtml(
      c,
      repurposingPage(
        user,
        draft,
        variants,
        { networks, tone: tone || 'neutral', length: length || 'medium' },
        errorMessage || undefined,
        !!errorMessage,
      ),
    );
  }));

  app.post('/admin/review/:id/repurpose/approve', requireAuth(async (c, user) => {
    const parentId = parseInt(c.req.param('id'), 10);
    if (isNaN(parentId)) return c.redirect('/admin/review');

    const parent = getDraftById(parentId);
    if (!parent) return c.notFound();

    const body = await c.req.parseBody();
    const title = String(body.title || '').trim() || parent.title;
    const content = String(body.content || '').trim();
    const network = String(body.network || 'linkedin_personal');
    const angle = String(body.angle || 'Repurposing');

    if (!content) {
      return c.redirect(`/admin/review/${parentId}/repurpose?message=${encodeURIComponent('El contenido aprobado no puede estar vacío.')}&error=1`);
    }

    const child = createManualDraft({
      title,
      content,
      content_type: 'post',
      status: 'pending',
      category: parent.category || 'general',
      country: parent.country || 'both',
      tone: parent.tone || 'professional',
      keywords: parent.keywords || '',
      target: parent.target || '',
      network,
    });

    createAssetRelation('draft', parentId, 'draft', child.id, 'repurposed_from');
    audit(c, 'create', 'posts', child.id, `Variante aprobada desde borrador #${parentId} · red ${network} · ángulo ${angle}`);

    return c.redirect(`/admin/review/${parentId}/repurpose?message=${encodeURIComponent(`Variante aprobada · Borrador #${child.id} creado`)}&error=0`);
  }));

  app.post('/admin/review/:id/repurpose/reject', requireAuth(async (c, user) => {
    const parentId = parseInt(c.req.param('id'), 10);
    if (isNaN(parentId)) return c.redirect('/admin/review');
    audit(c, 'reject', 'posts', parentId, `Variante descartada por ${user.username} en repurposing wizard`);
    return c.redirect(`/admin/review/${parentId}/repurpose?message=${encodeURIComponent('Variante descartada.')}&error=0`);
  }));

  // === Standalone JSON API used by /admin/repurpose ===
  app.post('/admin/api/repurpose/preview', requireAuth(async (c: Context) => {
    const body = await jsonBody(c);
    const parsed = repurposePreviewSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Datos inválidos', issues: parsed.error.issues }, 400);
    }
    const { type, networks, format, tone, length, llmConfigId, extraContext } = parsed.data;
    let input: Parameters<typeof repurposeContent>[0];
    switch (type) {
      case 'text':
        input = { type: 'text', text: parsed.data.text || '' };
        break;
      case 'url':
        input = { type: 'url', url: parsed.data.url || '' };
        break;
      case 'pdf':
        input = { type: 'pdf', pdfText: parsed.data.pdfText };
        break;
      case 'video':
        input = { type: 'video', videoProjectId: parsed.data.videoProjectId ?? 0 };
        break;
      case 'image': {
        // LFI hardening: the wizard sends a free-form imagePath; only accept
        // files inside the public image directories (see resolveSafeImageInputPath).
        const safePath = resolveSafeImageInputPath(parsed.data.imagePath || '');
        if (!safePath) {
          return c.json({ error: 'Ruta de imagen no permitida' }, 400);
        }
        input = { type: 'image', imagePath: safePath };
        break;
      }
      case 'blog_draft':
        input = { type: 'blog_draft', blogDraftId: parsed.data.blogDraftId ?? parsed.data.id ?? 0 };
        break;
      default:
        return c.json({ error: 'Tipo no soportado' }, 400);
    }
    const options = {
      networks: networks?.length ? networks as any : undefined,
      format,
      tone,
      length,
      llmConfigId,
      extraContext,
    };
    try {
      const drafts = await repurposeContent(input, options);
      const validated = validateRepurposedPosts(drafts, format);
      const scores: Record<number, number> = {};
      validated.forEach((d, i) => {
        scores[i] = scoreRepurposedPost(d, format);
      });
      return c.json({ drafts: validated, scores });
    } catch (err: any) {
      logger.error('[repurpose preview]', err.message);
      return c.json({ error: err.message }, 500);
    }
  }, 'repurpose.create'));

  app.post('/admin/api/repurpose/save', requireAuth(async (c: Context, user) => {
    const body = await jsonBody(c);
    const parsed = repurposeSaveSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Datos inválidos', issues: parsed.error.issues }, 400);
    }
    const { sourceType, sourceId, drafts } = parsed.data;
    const parent = sourceType === 'draft' && sourceId ? getDraftById(sourceId) : undefined;
    let saved = 0;
    const childIds: number[] = [];
    for (const d of drafts) {
      const child = createManualDraft({
        title: d.title,
        content: d.content,
        content_type: 'post',
        status: 'pending',
        category: parent?.category || 'ia',
        country: parent?.country || 'both',
        tone: parent?.tone || 'professional',
        keywords: parent?.keywords || '',
        target: parent?.target || '',
        network: d.network || parent?.network || null,
      });
      childIds.push(child.id);
      saved++;
    }
    if (parent && sourceId) {
      for (const childId of childIds) {
        createAssetRelation('draft', sourceId, 'draft', childId, 'repurposed_from');
      }
      audit(c, 'create', 'posts', sourceId, `Repurpose guardó ${saved} variantes desde borrador #${sourceId}`);
    } else {
      audit(c, 'create', 'posts', undefined, `Repurpose guardó ${saved} borradores (sin fuente vinculada)`);
    }
    return c.json({ saved, childIds });
  }, 'repurpose.create'));
}
