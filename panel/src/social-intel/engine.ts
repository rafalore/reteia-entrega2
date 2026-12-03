import { db, getSocialMetrics, getLatestSocialMetric, getLinkedInAnalytics, type Publication, type SocialMetric, type LinkedInAnalytic } from '../db';
import type { NetworkPerformanceSummary } from './types';

export interface PublicationWithDraft extends Publication {
  keywords?: string | null;
  target?: string | null;
  hero_image?: string | null;
  draft_title?: string | null;
}

const DAYS_DEFAULT = 30;

function clamp(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

function avg(values: number[]): number {
  if (!values.length) return 0;
  return clamp(values.reduce((a, b) => a + b, 0) / values.length);
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = avg(values);
  return clamp(Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length));
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

export function engagementForMetric(
  m: Partial<SocialMetric> | Partial<LinkedInAnalytic> | null | undefined,
  channel: string
): number {
  if (!m) return 0;
  const reactions = Number((m as any).reactions ?? (m as any).likes ?? 0);
  const comments = Number((m as any).comments ?? 0);
  const shares = Number((m as any).shares ?? 0);
  const clicks = Number((m as any).clicks ?? 0);
  const saves = Number((m as any).saves ?? 0);
  // Peso ligeramente mayor a shares y saves
  const engagement = reactions + comments + shares * 2 + clicks + saves * 2;
  return clamp(engagement);
}

export function impressionsForMetric(m: Partial<SocialMetric> | Partial<LinkedInAnalytic> | null | undefined): number {
  if (!m) return 0;
  return Number((m as any).impressions ?? (m as any).reach ?? 0);
}

export function getSuccessfulPublications(days = DAYS_DEFAULT): PublicationWithDraft[] {
  return db.prepare(`
    SELECT p.*, d.keywords, d.target, d.hero_image, d.title as draft_title
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    WHERE p.status = 'success'
      AND p.published_at >= datetime('now', '-${days} days')
    ORDER BY p.published_at DESC
  `).all() as PublicationWithDraft[];
}

export function getNetworkPerformance(days = DAYS_DEFAULT): NetworkPerformanceSummary[] {
  const pubs = getSuccessfulPublications(days);
  const byChannel: Record<string, Publication[]> = {};
  for (const p of pubs) {
    byChannel[p.channel] = byChannel[p.channel] || [];
    byChannel[p.channel].push(p);
  }

  const summaries: NetworkPerformanceSummary[] = [];
  for (const [channel, list] of Object.entries(byChannel)) {
    const reactions: number[] = [];
    const comments: number[] = [];
    const shares: number[] = [];
    const impressions: number[] = [];
    const clicks: number[] = [];
    const saves: number[] = [];
    const engagements: number[] = [];
    let topPostId: number | null = null;
    let topEngagement = -1;

    for (const p of list) {
      let metric: SocialMetric | LinkedInAnalytic | undefined;
      if (channel.startsWith('linkedin')) {
        metric = getLinkedInAnalytics(p.id) ?? (getLatestSocialMetric(p.id) as SocialMetric | undefined);
      } else if (channel === 'blog') {
        // Para blog usamos view_count como engagement proxy
        const blogEngagement = Number(p.view_count || 0);
        reactions.push(0);
        comments.push(0);
        shares.push(0);
        impressions.push(blogEngagement);
        clicks.push(0);
        saves.push(0);
        engagements.push(blogEngagement);
        if (blogEngagement > topEngagement) {
          topEngagement = blogEngagement;
          topPostId = p.id;
        }
        continue;
      } else {
        metric = getLatestSocialMetric(p.id) as SocialMetric | undefined;
      }

      const re = Number((metric as any)?.reactions ?? (metric as any)?.likes ?? 0);
      const co = Number((metric as any)?.comments ?? 0);
      const sh = Number((metric as any)?.shares ?? 0);
      const im = Number((metric as any)?.impressions ?? (metric as any)?.reach ?? 0);
      const cl = Number((metric as any)?.clicks ?? 0);
      const sa = Number((metric as any)?.saves ?? 0);
      const eng = engagementForMetric(metric, channel);

      reactions.push(re);
      comments.push(co);
      shares.push(sh);
      impressions.push(im);
      clicks.push(cl);
      saves.push(sa);
      engagements.push(eng);

      if (eng > topEngagement) {
        topEngagement = eng;
        topPostId = p.id;
      }
    }

    const totalImpressions = impressions.reduce((a, b) => a + b, 0);
    const totalEngagements = engagements.reduce((a, b) => a + b, 0);
    const engagementRate = totalImpressions > 0 ? (totalEngagements / totalImpressions) * 100 : 0;

    summaries.push({
      channel,
      total_posts: list.length,
      avg_reactions: avg(reactions),
      avg_comments: avg(comments),
      avg_shares: avg(shares),
      avg_impressions: avg(impressions),
      avg_clicks: avg(clicks),
      avg_saves: avg(saves),
      engagement_rate: clamp(engagementRate),
      growth_rate: calculateGrowthRate(channel, days),
      top_performing_post_id: topPostId,
    });
  }

  return summaries;
}

export function detectOutliers(days = DAYS_DEFAULT): Array<{ publication_id: number; channel: string; engagement: number; reason: string }> {
  const pubs = getSuccessfulPublications(days);
  const byChannel: Record<string, Array<{ pub: Publication; engagement: number }>> = {};

  for (const p of pubs) {
    let engagement = 0;
    if (p.channel === 'blog') {
      engagement = Number(p.view_count || 0);
    } else if (p.channel.startsWith('linkedin')) {
      const metric = getLinkedInAnalytics(p.id) ?? getLatestSocialMetric(p.id);
      engagement = engagementForMetric(metric, p.channel);
    } else {
      const metric = getLatestSocialMetric(p.id);
      engagement = engagementForMetric(metric, p.channel);
    }
    byChannel[p.channel] = byChannel[p.channel] || [];
    byChannel[p.channel].push({ pub: p, engagement });
  }

  const outliers: Array<{ publication_id: number; channel: string; engagement: number; reason: string }> = [];
  for (const [channel, items] of Object.entries(byChannel)) {
    if (items.length < 3) continue;
    const values = items.map(i => i.engagement);
    const mean = avg(values);
    const sd = stdDev(values);
    const p90 = percentile(values, 90);

    for (const item of items) {
      const isP90 = item.engagement >= p90;
      const isZscore = sd > 0 && item.engagement > mean + 2 * sd;
      if (isP90 || isZscore) {
        outliers.push({
          publication_id: item.pub.id,
          channel,
          engagement: item.engagement,
          reason: [isP90 ? 'Percentil 90' : '', isZscore ? '>2σ sobre la media' : ''].filter(Boolean).join(' + '),
        });
      }
    }
  }

  return outliers.sort((a, b) => b.engagement - a.engagement);
}

export function calculateGrowthRate(channel: string, days = DAYS_DEFAULT): number {
  if (days < 14) return 0;
  const half = Math.floor(days / 2);
  const recent = getChannelEngagementSum(channel, half);
  const previous = getChannelEngagementSum(channel, half, half);
  if (previous === 0) return recent > 0 ? 100 : 0;
  return clamp(((recent - previous) / previous) * 100);
}

function getChannelEngagementSum(channel: string, days: number, offset = 0): number {
  const pubs = db.prepare(`
    SELECT p.* FROM publications p
    WHERE p.status = 'success'
      AND p.channel = ?
      AND p.published_at >= datetime('now', '-${offset + days} days')
      AND p.published_at < datetime('now', '-${offset} days')
  `).all(channel) as Publication[];

  let total = 0;
  for (const p of pubs) {
    if (channel === 'blog') {
      total += Number(p.view_count || 0);
    } else if (channel.startsWith('linkedin')) {
      const metric = getLinkedInAnalytics(p.id) ?? getLatestSocialMetric(p.id);
      total += engagementForMetric(metric, channel);
    } else {
      const metric = getLatestSocialMetric(p.id);
      total += engagementForMetric(metric, channel);
    }
  }
  return total;
}

export function rankNetworksByEngagement(days = DAYS_DEFAULT): NetworkPerformanceSummary[] {
  return getNetworkPerformance(days).sort((a, b) => b.engagement_rate - a.engagement_rate);
}

export function generateWeeklySummary(): string {
  const perf = getNetworkPerformance(7);
  const outliers = detectOutliers(7);
  const lines: string[] = [];

  if (!perf.length) {
    return 'No hay publicaciones exitosas en la última semana para generar un resumen.';
  }

  const growing = perf.filter(p => p.growth_rate > 0).sort((a, b) => b.growth_rate - a.growth_rate);
  const falling = perf.filter(p => p.growth_rate < 0).sort((a, b) => a.growth_rate - b.growth_rate);

  lines.push(`Resumen semanal: ${perf.length} redes activas, ${perf.reduce((sum, p) => sum + p.total_posts, 0)} publicaciones.`);

  if (growing.length) {
    lines.push(`Redes en crecimiento: ${growing.map(p => `${p.channel} (+${p.growth_rate.toFixed(1)}%)`).join(', ')}.`);
  }
  if (falling.length) {
    lines.push(`Redes a observar: ${falling.map(p => `${p.channel} (${p.growth_rate.toFixed(1)}%)`).join(', ')}.`);
  }

  const topNetwork = perf.sort((a, b) => b.engagement_rate - a.engagement_rate)[0];
  lines.push(`Mejor engagement: ${topNetwork.channel} (${topNetwork.engagement_rate.toFixed(2)}%).`);

  if (outliers.length) {
    const top = outliers.slice(0, 3);
    lines.push(`Posts destacados: ${top.map(o => `#${o.publication_id} en ${o.channel}`).join(', ')}.`);
  }

  return lines.join(' ');
}

export function getMetricForPublication(publicationId: number, channel: string): Partial<SocialMetric> | Partial<LinkedInAnalytic> | null {
  if (channel.startsWith('linkedin')) {
    return getLinkedInAnalytics(publicationId) ?? getLatestSocialMetric(publicationId) ?? null;
  }
  return getLatestSocialMetric(publicationId) ?? null;
}

export { avg, clamp, percentile, stdDev };
