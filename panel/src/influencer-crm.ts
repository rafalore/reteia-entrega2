import {
  db,
  createInfluencerDb,
  getInfluencerById,
  listInfluencersDb,
  countInfluencersDb,
  updateInfluencerDb,
  deleteInfluencerDb,
  createInfluencerCollaborationDb,
  listInfluencerCollaborationsDb,
  updateInfluencerCollaborationDb,
  getInfluencerCollaborationById,
  deleteInfluencerCollaborationDb,
  getInfluencerDistinctNichesDb,
  getInfluencerDistinctTagsDb,
  type Influencer,
  type InfluencerStatus,
  type InfluencerCollaboration,
  type InfluencerCollaborationStatus,
} from './db';
import { logger } from './logger';

export type { Influencer, InfluencerStatus, InfluencerCollaboration, InfluencerCollaborationStatus };

export interface InfluencerInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  niche?: string | null;
  location?: string | null;
  followersEstimate?: number;
  engagementEstimate?: number;
  notes?: string | null;
  tags?: string[];
  status?: InfluencerStatus;
  socialHandles?: Record<string, string>;
  rateCurrency?: string | null;
  rateAmount?: number | null;
}

export interface InfluencerUpdateInput extends Partial<InfluencerInput> {}

export interface CollaborationInput {
  influencerId: number;
  campaignName?: string | null;
  draftId?: number | null;
  status?: InfluencerCollaborationStatus;
  deliverables?: string | null;
  dueDate?: string | null;
  cost?: number | null;
  notes?: string | null;
}

export interface CollaborationUpdateInput extends Partial<Omit<CollaborationInput, 'influencerId'>> {}

export interface InfluencerFilters {
  status?: InfluencerStatus;
  niche?: string;
  tag?: string;
  search?: string;
  createdBy?: number;
  minFollowers?: number;
  maxFollowers?: number;
  limit?: number;
  offset?: number;
}

export interface InfluencerListResult {
  influencers: Influencer[];
  total: number;
  niches: string[];
  tags: string[];
}

export interface InfluencerDetail extends Influencer {
  collaborations: InfluencerCollaboration[];
  score: number;
}

const STATUS_MULTIPLIERS: Record<InfluencerStatus, number> = {
  active: 1.2,
  negotiating: 1.1,
  contacted: 1.0,
  prospect: 0.9,
  inactive: 0.5,
};

function parseJsonArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

function parseJsonObject(value: string | null | undefined): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Calcula un score simple para un influencer basado en engagement estimado,
 * alcance, completitud de datos y estado.
 */
export function calculateInfluencerScore(influencer: Influencer): number {
  const followers = Math.max(0, Number(influencer.followers_estimate) || 0);
  const engagement = Math.max(0, Number(influencer.engagement_estimate) || 0);

  // Engagement base: engagement rate estimado escalado.
  let score = engagement * 10;

  // Bonus por alcance (logarítmico para no sobredimensionar mega-influencers).
  score += Math.min(Math.log10(followers + 1) * 10, 50);

  // Completitud de datos.
  if (influencer.email) score += 2;
  if (influencer.phone) score += 2;
  if (influencer.rate_amount && influencer.rate_amount > 0) score += 5;
  if (influencer.location) score += 1;
  if (parseJsonArray(influencer.tags).length > 0) score += 1;
  if (Object.keys(parseJsonObject(influencer.social_handles)).length > 0) score += 2;

  // Multiplicador por estado.
  score *= STATUS_MULTIPLIERS[influencer.status] ?? 1;

  return Math.round(score * 10) / 10;
}

export function createInfluencer(input: InfluencerInput, createdBy?: number): Influencer {
  return createInfluencerDb({ ...input, createdBy });
}

export function getInfluencer(id: number, tenantId?: string): InfluencerDetail | undefined {
  const influencer = getInfluencerById(id, tenantId);
  if (!influencer) return undefined;
  const collaborations = listInfluencerCollaborationsDb({ influencerId: id });
  return {
    ...influencer,
    collaborations,
    score: calculateInfluencerScore(influencer),
  };
}

export function listInfluencers(filters?: InfluencerFilters): InfluencerListResult {
  const baseFilters = {
    status: filters?.status,
    niche: filters?.niche,
    tag: filters?.tag,
    search: filters?.search,
    createdBy: filters?.createdBy,
    limit: filters?.limit,
    offset: filters?.offset,
  };

  let influencers = listInfluencersDb(baseFilters);

  if (filters?.minFollowers !== undefined) {
    influencers = influencers.filter(i => i.followers_estimate >= filters.minFollowers!);
  }
  if (filters?.maxFollowers !== undefined) {
    influencers = influencers.filter(i => i.followers_estimate <= filters.maxFollowers!);
  }

  const total = countInfluencersDb(baseFilters);
  const niches = getInfluencerDistinctNichesDb();
  const tags = getInfluencerDistinctTagsDb();

  return { influencers, total, niches, tags };
}

export function updateInfluencer(id: number, input: InfluencerUpdateInput): Influencer | undefined {
  const existing = getInfluencerById(id);
  if (!existing) return undefined;
  updateInfluencerDb(id, input);
  return getInfluencerById(id);
}

export function deleteInfluencer(id: number): boolean {
  const existing = getInfluencerById(id);
  if (!existing) return false;
  deleteInfluencerDb(id);
  return true;
}

export function searchInfluencers(filters?: InfluencerFilters): InfluencerListResult {
  return listInfluencers(filters);
}

export function addCollaboration(input: CollaborationInput): InfluencerCollaboration {
  const influencer = getInfluencerById(input.influencerId);
  if (!influencer) {
    throw new Error(`Influencer ${input.influencerId} no encontrado`);
  }
  return createInfluencerCollaborationDb(input);
}

export function listCollaborations(influencerId?: number): InfluencerCollaboration[] {
  return listInfluencerCollaborationsDb(influencerId !== undefined ? { influencerId } : undefined);
}

export function updateCollaborationStatus(
  id: number,
  status: InfluencerCollaborationStatus,
  fields?: CollaborationUpdateInput
): InfluencerCollaboration | undefined {
  const existing = getInfluencerCollaborationById(id);
  if (!existing) return undefined;
  updateInfluencerCollaborationDb(id, { ...fields, status });
  return getInfluencerCollaborationById(id);
}

export function deleteCollaboration(id: number): boolean {
  const existing = getInfluencerCollaborationById(id);
  if (!existing) return false;
  deleteInfluencerCollaborationDb(id);
  return true;
}

export function getCollaborationById(id: number): InfluencerCollaboration | undefined {
  return getInfluencerCollaborationById(id);
}

export function getInfluencerKpis(): {
  total: number;
  byStatus: Record<InfluencerStatus, number>;
  activeCollaborations: number;
  avgScore: number;
} {
  const influencers = listInfluencersDb();
  const collaborations = listInfluencerCollaborationsDb({ status: 'in_progress' });

  const byStatus = {
    prospect: 0,
    contacted: 0,
    negotiating: 0,
    active: 0,
    inactive: 0,
  };

  let totalScore = 0;
  for (const influencer of influencers) {
    byStatus[influencer.status] = (byStatus[influencer.status] || 0) + 1;
    totalScore += calculateInfluencerScore(influencer);
  }

  return {
    total: influencers.length,
    byStatus,
    activeCollaborations: collaborations.length,
    avgScore: influencers.length ? Math.round((totalScore / influencers.length) * 10) / 10 : 0,
  };
}

export function syncInfluencerFromUnifiedAccount(
  account: { channel: string; account_id: number; name: string; handle: string | null },
  createdBy?: number
): Influencer {
  const existing = db.prepare('SELECT id FROM influencers WHERE social_handles LIKE ?').get(`%"${account.channel}":"${account.handle}"%`) as { id: number } | undefined;
  if (existing) {
    return getInfluencerById(existing.id)!;
  }

  const socialHandles: Record<string, string> = {};
  if (account.handle) {
    socialHandles[account.channel] = account.handle;
  }

  return createInfluencer({
    name: account.name,
    niche: account.channel,
    socialHandles,
    status: 'prospect',
  }, createdBy);
}

export function getInfluencerNiches(): string[] {
  return getInfluencerDistinctNichesDb();
}

export function getInfluencerTags(): string[] {
  return getInfluencerDistinctTagsDb();
}

// Hook para actualizar el status de un influencer automáticamente si tiene colaboraciones activas.
export function refreshInfluencerStatusFromCollaborations(influencerId: number): Influencer | undefined {
  const influencer = getInfluencerById(influencerId);
  if (!influencer) return undefined;

  const collaborations = listInfluencerCollaborationsDb({ influencerId });
  const hasActive = collaborations.some(c => c.status === 'in_progress');
  const hasCompleted = collaborations.some(c => c.status === 'completed');

  let newStatus: InfluencerStatus | undefined;
  if (hasActive) {
    newStatus = 'active';
  } else if (hasCompleted && influencer.status === 'active') {
    newStatus = 'inactive';
  }

  if (newStatus && newStatus !== influencer.status) {
    updateInfluencerDb(influencerId, { status: newStatus });
    logger.info(`[InfluencerCRM] Influencer ${influencerId} status actualizado a ${newStatus}`);
    return getInfluencerById(influencerId);
  }

  return influencer;
}
