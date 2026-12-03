/**
 * Employee Advocacy
 * Módulo para que empleados (advocates) compartan contenido pre-aprobado
 * en sus redes personales, con variantes de copy generadas por IA y tracking.
 */
import {
  db,
  type AdvocacyCampaign,
  type AdvocacyShare,
  type Publication,
  type PublicationChannel,
  type User,
  type Draft,
  createAdvocacyCampaign as dbCreateCampaign,
  getAdvocacyCampaignById,
  listAdvocacyCampaigns as dbListCampaigns,
  updateAdvocacyCampaign as dbUpdateCampaign,
  archiveAdvocacyCampaign as dbArchiveCampaign,
  createAdvocacyShare as dbCreateShare,
  getAdvocacyShareById,
  listAdvocacyShares as dbListShares,
  updateAdvocacyShare as dbUpdateShare,
  countAdvocacySharesByCampaign,
  getAdvocacyLeaderboard as dbGetLeaderboard,
  getPublicationById,
  createPublication,
  getDraftById,
} from './db';
import { generateContent, buildMasterSystemPrompt } from './llm';
import { getBrand } from './brand';
import type { UnifiedAccount } from './social-intel/accounts';
import { logger } from './logger';

export type { AdvocacyCampaign, AdvocacyShare };

export interface AdvocacyVariant {
  content: string;
  network: PublicationChannel;
  engagementEstimate: number;
}

export interface AdvocacyCampaignWithStats extends AdvocacyCampaign {
  shares_count: number;
}

export interface AdvocacyFeedItem extends AdvocacyCampaign {
  draft: Draft | null;
  shares_count: number;
  already_shared: boolean;
}

export function createAdvocacyCampaign(fields: {
  name: string;
  draftId?: number | null;
  instructions?: string;
  scheduledWindowStart?: string | null;
  scheduledWindowEnd?: string | null;
  rewards?: string;
  createdBy?: number | null;
}): AdvocacyCampaign {
  return dbCreateCampaign({
    name: fields.name,
    draftId: fields.draftId,
    instructions: fields.instructions,
    scheduledWindowStart: fields.scheduledWindowStart,
    scheduledWindowEnd: fields.scheduledWindowEnd,
    rewards: fields.rewards,
    createdBy: fields.createdBy,
  });
}

export function listAdvocacyCampaigns(includeArchived = false): AdvocacyCampaignWithStats[] {
  const campaigns = dbListCampaigns(includeArchived ? undefined : { status: 'active' });
  return campaigns.map(c => ({
    ...c,
    shares_count: countAdvocacySharesByCampaign(c.id),
  }));
}

export function getAdvocacyCampaign(id: number, tenantId?: string): AdvocacyCampaignWithStats | undefined {
  const campaign = getAdvocacyCampaignById(id, tenantId);
  if (!campaign) return undefined;
  return {
    ...campaign,
    shares_count: countAdvocacySharesByCampaign(campaign.id),
  };
}

export function updateAdvocacyCampaignStatus(id: number, status: AdvocacyCampaign['status']) {
  dbUpdateCampaign(id, { status });
}

export function archiveAdvocacyCampaign(id: number) {
  dbArchiveCampaign(id);
}

export async function suggestAdvocacyVariants(
  campaign: AdvocacyCampaign,
  _user: User,
  accounts: UnifiedAccount[],
  options: { countPerNetwork?: number; llmConfigId?: number } = {}
): Promise<{ success: boolean; variants?: AdvocacyVariant[]; error?: string }> {
  const draft = campaign.draft_id ? getDraftById(campaign.draft_id) : null;
  const baseContent = draft?.content || campaign.instructions || '';
  if (!baseContent.trim()) {
    return { success: false, error: 'No hay contenido base para generar variantes.' };
  }

  const networks = Array.from(new Set(accounts.map(a => a.channel)));
  if (!networks.length) {
    return { success: false, error: 'El empleado no tiene cuentas sociales conectadas.' };
  }

  const countPerNetwork = Math.max(1, Math.min(3, options.countPerNetwork ?? 2));
  const brand = getBrand();
  const system = buildMasterSystemPrompt();

  const prompt = `Sos un asistente de employee advocacy para ${brand.company_name || 'la empresa'}.

Contenido base a compartir:
${baseContent.slice(0, 2000)}

${campaign.instructions ? `Instrucciones de la campaña:\n${campaign.instructions}\n` : ''}
Redes objetivo: ${networks.join(', ')}

Generá ${countPerNetwork} variante(s) de copy por cada red, adaptadas al tono y formato de esa red, manteniendo el mensaje original. Devolvé ÚNICAMENTE un array JSON con objetos { "network": "<canal>", "content": "<texto>", "engagementEstimate": <número 0-100 estimado> }.

Reglas por red:
- linkedin_personal / linkedin_page / linkedin_community: profesional, 150-250 palabras, 3-5 hashtags.
- twitter: máximo 280 caracteres, gancho inicial.
- facebook_page: conversacional, emojis opcionales.
- instagram: caption visual, emojis, hashtags, líneas cortas.
- bluesky: similar a X pero permite más extensión, tono conversacional.
- tiktok: script/caption directo y CTA.
- pinterest: título llamativo + descripción.
- google_business: breve y local.
- youtube: título + descripción corta.
- threads: hilo corto o post único conversacional.
- mastodon: texto plano, hashtags.

No incluyas explicaciones ni metatexto; solo el JSON.`;

  const result = await generateContent({ prompt, system, configId: options.llmConfigId, maxTokens: 2500 });
  if (!result.success) {
    return { success: false, error: result.error };
  }

  try {
    const parsed = JSON.parse(extractJsonArray(result.text));
    if (!Array.isArray(parsed)) throw new Error('La respuesta no es un array');
    const variants: AdvocacyVariant[] = parsed
      .filter((v: any) => typeof v.content === 'string' && networks.includes(String(v.network) as PublicationChannel))
      .map((v: any) => ({
        content: String(v.content).trim(),
        network: String(v.network) as PublicationChannel,
        engagementEstimate: Math.max(0, Math.min(100, Number(v.engagementEstimate) || estimateEngagement(String(v.network), String(v.content)))),
      }));
    if (!variants.length) throw new Error('No se generaron variantes válidas');
    return { success: true, variants };
  } catch (err: any) {
    logger.warn('[advocacy] Error parseando variantes, usando fallback:', err.message);
    // Fallback simple por red
    const fallback: AdvocacyVariant[] = networks.flatMap(network =>
      Array.from({ length: countPerNetwork }).map((_, i) => ({
        network,
        content: fallbackVariant(baseContent, network, i + 1),
        engagementEstimate: estimateEngagement(network, baseContent),
      }))
    );
    return { success: true, variants: fallback };
  }
}

function extractJsonArray(text: string): string {
  const match = text.match(/\[[\s\S]*\]/);
  return match ? match[0] : text;
}

function fallbackVariant(baseContent: string, network: string, index: number): string {
  const snippets = baseContent.split(/\n{2,}/).filter(Boolean);
  const core = snippets[0] || baseContent;
  const prefixes = ['Comparto:', 'Me sumo:', 'Desde mi experiencia:'];
  const prefix = prefixes[(index - 1) % prefixes.length];
  if (network === 'twitter') {
    return `${prefix} ${core.slice(0, 240)}`.trim();
  }
  if (network === 'linkedin_personal' || network === 'linkedin_page' || network === 'linkedin_community') {
    return `${prefix}\n\n${core}\n\n#advocacy #empleado`;
  }
  return `${prefix}\n\n${core}`;
}

function estimateEngagement(network: string, content: string): number {
  const base = 30;
  const lengthScore = Math.max(0, 100 - Math.abs(content.length - idealLength(network)) / 2);
  const hasHashtags = /#\w+/.test(content) ? 10 : 0;
  const hasCta = /\b(ver|leer|compartir|comentar|descubrir)\b/i.test(content) ? 10 : 0;
  return Math.min(100, Math.round(base + lengthScore * 0.4 + hasHashtags + hasCta));
}

function idealLength(network: string): number {
  switch (network) {
    case 'twitter': return 200;
    case 'linkedin_personal':
    case 'linkedin_page':
    case 'linkedin_community': return 600;
    case 'instagram': return 400;
    case 'facebook_page': return 350;
    case 'bluesky': return 250;
    case 'tiktok': return 150;
    case 'pinterest': return 200;
    case 'google_business': return 250;
    case 'youtube': return 300;
    case 'threads': return 250;
    case 'mastodon': return 300;
    default: return 300;
  }
}

export function scheduleAdvocacyShare(
  campaignId: number,
  userId: number,
  account: UnifiedAccount,
  variantContent: string,
  scheduledAt?: string | null,
  engagementEstimate = 0
): AdvocacyShare {
  const campaign = getAdvocacyCampaignById(campaignId);
  if (!campaign) throw new Error('Campaña no encontrada');
  if (campaign.status !== 'active') throw new Error('La campaña no está activa');

  const now = new Date().toISOString();
  if (campaign.scheduled_window_start && campaign.scheduled_window_start > now) {
    throw new Error('La campaña aún no abrió su ventana de publicación');
  }
  if (campaign.scheduled_window_end && campaign.scheduled_window_end < now) {
    throw new Error('La ventana de publicación de la campaña ya cerró');
  }

  const status: AdvocacyShare['status'] = scheduledAt ? 'scheduled' : 'pending';
  return dbCreateShare({
    campaignId,
    userId,
    accountChannel: account.channel,
    accountId: account.account_id,
    variantContent,
    status,
    scheduledAt,
    engagementEstimate,
  });
}

export async function publishDueAdvocacyShares(): Promise<{ processed: number; errors: number }> {
  const dueShares = dbListShares({ status: ['scheduled', 'pending'], due: true, limit: 100 });
  if (!dueShares.length) return { processed: 0, errors: 0 };

  let processed = 0;
  let errors = 0;

  for (const share of dueShares) {
    try {
      const campaign = getAdvocacyCampaignById(share.campaign_id);
      if (!campaign || campaign.status !== 'active') {
        dbUpdateShare(share.id, { status: 'error' });
        errors++;
        continue;
      }

      const draftId = campaign.draft_id;
      if (!draftId) {
        dbUpdateShare(share.id, { status: 'error' });
        errors++;
        continue;
      }

      const publication = createPublication({
        draftId,
        channel: share.account_channel,
        accountId: share.account_id,
        scheduledAt: new Date().toISOString(),
        status: 'pending',
      });

      dbUpdateShare(share.id, { publicationId: publication.id, status: 'scheduled' });

      // Publicar inmediatamente usando el scheduler existente
      const { publishScheduledPosts } = await import('./index.js');
      await publishScheduledPosts();

      const updatedPub = getPublicationById(publication.id);
      if (updatedPub?.status === 'success') {
        dbUpdateShare(share.id, {
          status: 'shared',
          externalUrl: updatedPub.url,
          scheduledAt: updatedPub.published_at,
        });
        processed++;
      } else {
        dbUpdateShare(share.id, {
          status: 'error',
        });
        errors++;
      }
    } catch (err: any) {
      logger.error('[advocacy] Error publicando share', share.id, err.message);
      dbUpdateShare(share.id, { status: 'error' });
      errors++;
    }
  }

  return { processed, errors };
}

export function getAdvocacyLeaderboard(limit = 20) {
  return dbGetLeaderboard(limit);
}

export function listAdvocacyShares(filters?: { campaignId?: number; userId?: number; status?: any; due?: boolean; limit?: number }): AdvocacyShare[] {
  return dbListShares(filters);
}

export function listMyAdvocacyShares(userId: number): AdvocacyShare[] {
  return dbListShares({ userId });
}

export function getAdvocacyFeedForUser(userId: number): AdvocacyFeedItem[] {
  const campaigns = dbListCampaigns({ status: 'active', activeWindow: true });
  const myShares = dbListShares({ userId });
  return campaigns.map(c => ({
    ...c,
    draft: c.draft_id ? (getDraftById(c.draft_id) || null) : null,
    shares_count: countAdvocacySharesByCampaign(c.id),
    already_shared: myShares.some(s => s.campaign_id === c.id && s.status !== 'error'),
  }));
}
