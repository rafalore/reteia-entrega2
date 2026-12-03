/**
 * UTM Builder + ROI Tracking para campañas.
 *
 * Construye URLs con parámetros UTM estándar, las persiste vinculadas a
 * campañas/borradores y permite registrar métricas diarias para calcular
 * CTR, CPC y ROI simple.
 */
import {
  createUtmLink as dbCreateUtmLink,
  getUtmLinks as dbGetUtmLinks,
  getUtmLinkById,
  deleteUtmLink as dbDeleteUtmLink,
  createUtmMetric,
  getUtmMetricsByLinkId as dbGetUtmMetricsByLinkId,
  aggregateUtmMetrics as dbAggregateUtmMetrics,
  aggregateUtmMetricsByCampaign,
  updateUtmLinkDraft,
  type UtmLink,
  type UtmMetric,
  type UtmAggregate,
} from './db';

export interface UtmParams {
  source: string;
  medium: string;
  campaign: string;
  term?: string;
  content?: string;
}

export interface UtmLinkInput {
  baseUrl: string;
  source: string;
  medium: string;
  campaign: string;
  term?: string;
  content?: string;
  campaignId?: number | null;
  draftId?: number | null;
  channel?: string;
  createdBy?: number | null;
}

export interface UtmMetricInput {
  date: string;
  clicks?: number;
  impressions?: number;
  conversions?: number;
  cost?: number;
  revenue?: number;
  rawJson?: any;
}

export interface CampaignRoiSummary extends UtmAggregate {
  link_count: number;
}

const ALLOWED_SCHEMES = ['http:', 'https:'];

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return ALLOWED_SCHEMES.includes(url.protocol);
  } catch {
    return false;
  }
}

/**
 * Construye una URL completa con parámetros UTM.
 * Valida que la URL base sea http/https y normaliza los valores.
 */
export function buildUtmUrl(baseUrl: string, params: UtmParams): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) throw new Error('La URL base es obligatoria.');
  if (!isValidHttpUrl(trimmed)) {
    throw new Error('La URL base debe ser una URL válida de http o https.');
  }

  const url = new URL(trimmed);
  const set = (key: string, value: string | undefined) => {
    const v = (value || '').trim();
    if (v) url.searchParams.set(key, v);
  };

  set('utm_source', params.source);
  set('utm_medium', params.medium);
  set('utm_campaign', params.campaign);
  set('utm_term', params.term);
  set('utm_content', params.content);

  return url.toString();
}

/**
 * Crea un UTM link validando y construyendo la URL completa.
 */
export function createUtmLink(fields: UtmLinkInput): UtmLink {
  const fullUrl = buildUtmUrl(fields.baseUrl, {
    source: fields.source,
    medium: fields.medium,
    campaign: fields.campaign,
    term: fields.term,
    content: fields.content,
  });

  return dbCreateUtmLink({
    baseUrl: fields.baseUrl,
    source: fields.source,
    medium: fields.medium,
    campaign: fields.campaign,
    term: fields.term,
    content: fields.content,
    fullUrl,
    campaignId: fields.campaignId,
    draftId: fields.draftId,
    channel: fields.channel,
    createdBy: fields.createdBy,
  });
}

export function getUtmLinks(filters?: {
  campaignId?: number | null;
  draftId?: number | null;
  createdBy?: number | null;
  channel?: string;
  search?: string;
  limit?: number;
}): UtmLink[] {
  return dbGetUtmLinks(filters);
}

export function getUtmLink(id: number, tenantId?: string): UtmLink | undefined {
  return getUtmLinkById(id, tenantId);
}

export function deleteUtmLink(id: number) {
  dbDeleteUtmLink(id);
}

/**
 * Asocia o desasocia un UTM link de un borrador.
 */
export function setUtmLinkDraft(utmLinkId: number, draftId: number | null) {
  const link = getUtmLinkById(utmLinkId);
  if (!link) throw new Error('Link UTM no encontrado');
  updateUtmLinkDraft(utmLinkId, draftId);
}

/**
 * Registra métricas para un UTM link. Si ya existe una fila para la fecha,
 * la reemplaza (upsert).
 */
export function getUtmMetricsByLinkId(utmLinkId: number): UtmMetric[] {
  return dbGetUtmMetricsByLinkId(utmLinkId);
}

export function recordUtmMetrics(utmLinkId: number, metrics: UtmMetricInput): UtmMetric {
  const link = getUtmLinkById(utmLinkId);
  if (!link) throw new Error('Link UTM no encontrado');

  const date = metrics.date || new Date().toISOString().slice(0, 10);
  return createUtmMetric({
    utmLinkId,
    date,
    clicks: metrics.clicks,
    impressions: metrics.impressions,
    conversions: metrics.conversions,
    cost: metrics.cost,
    revenue: metrics.revenue,
    rawJson: metrics.rawJson,
  });
}

/**
 * Métricas agregadas de un link UTM con KPIs derivados.
 */
export function aggregateUtmMetrics(utmLinkId: number): UtmAggregate {
  const link = getUtmLinkById(utmLinkId);
  if (!link) throw new Error('Link UTM no encontrado');
  return dbAggregateUtmMetrics(utmLinkId);
}

/**
 * Resumen de ROI agregado para una campaña.
 */
export function getCampaignRoi(campaignId: number): CampaignRoiSummary {
  return aggregateUtmMetricsByCampaign(campaignId);
}

/**
 * Lista los links UTM asociados a un borrador, incluyendo sus agregados.
 */
export function getUtmLinksForDraft(draftId: number): Array<UtmLink & { aggregate: UtmAggregate }> {
  const links = dbGetUtmLinks({ draftId });
  return links.map(link => ({
    ...link,
    aggregate: dbAggregateUtmMetrics(link.id),
  }));
}

/**
 * Lista los links UTM asociados a una campaña, incluyendo sus agregados.
 */
export function getUtmLinksForCampaign(campaignId: number): Array<UtmLink & { aggregate: UtmAggregate }> {
  const links = dbGetUtmLinks({ campaignId });
  return links.map(link => ({
    ...link,
    aggregate: dbAggregateUtmMetrics(link.id),
  }));
}

/**
 * Retorna el UTM link asociado a un borrador, si existe.
 */
export function getUtmLinkByDraftId(draftId: number): UtmLink | undefined {
  return dbGetUtmLinks({ draftId, limit: 1 })[0];
}

export { type UtmLink, type UtmMetric, type UtmAggregate };
