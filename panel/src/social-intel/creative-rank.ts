import { db } from '../db';
import { engagementForMetric, impressionsForMetric, getMetricForPublication } from './engine';
import type { CreativeScore } from './types';

function inferStyle(prompt?: string | null): string {
  if (!prompt) return 'sin_estilo';
  const lower = prompt.toLowerCase();
  if (lower.includes('futurista') || lower.includes('tecnológico')) return 'futurista_tecnologico';
  if (lower.includes('corporativo') || lower.includes('profesional')) return 'corporativo';
  if (lower.includes('humano') || lower.includes('persona') || lower.includes('retrato')) return 'humano';
  if (lower.includes('diagrama') || lower.includes('esquema')) return 'diagrama';
  if (lower.includes('data center') || lower.includes('datacenter')) return 'datacenter';
  if (lower.includes('5g') || lower.includes('redes')) return 'tecnologia';
  return 'mixto';
}

function inferRatio(path?: string | null, network?: string | null): string {
  if (path?.includes('1080x1080') || path?.includes('square')) return '1:1';
  if (path?.includes('1080x1350')) return '4:5';
  if (path?.includes('1200x627') || path?.includes('linkedin')) return '1.91:1';
  if (path?.includes('1080x1920') || path?.includes('reel') || path?.includes('tiktok') || path?.includes('shorts')) return '9:16';
  if (path?.includes('16') && path?.includes('9')) return '16:9';
  if (network === 'instagram') return '1:1';
  if (network === 'tiktok') return '9:16';
  if (network?.startsWith('linkedin')) return '1.91:1';
  return 'desconocida';
}

export function rankCreatives(days = 90): CreativeScore[] {
  const pubs = db.prepare(`
    SELECT p.id, p.channel, p.video_project_id, d.hero_image, d.title, d.keywords, d.target
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    WHERE p.status = 'success'
      AND p.published_at >= datetime('now', '-${days} days')
      AND (d.hero_image IS NOT NULL OR p.video_project_id IS NOT NULL)
  `).all() as Array<{ id: number; channel: string; video_project_id: number | null; hero_image: string | null; title: string; keywords: string | null; target: string | null }>;

  const scores: CreativeScore[] = [];
  const seen = new Set<string>();

  for (const p of pubs) {
    const metric = getMetricForPublication(p.id, p.channel || '');

    const engagement = engagementForMetric(metric, p.channel || '');
    const impressions = impressionsForMetric(metric);

    if (p.hero_image) {
      const variants = db.prepare('SELECT variant_path, network FROM image_variants WHERE master_path = ?').all(p.hero_image) as Array<{ variant_path: string; network: string }>;
      const key = `${p.hero_image}|${p.channel}`;
      if (!seen.has(key)) {
        seen.add(key);
        scores.push({
          path: p.hero_image,
          prompt: `${p.title} ${p.keywords || ''} ${p.target || ''}`.trim(),
          network: p.channel,
          variant: variants.find(v => v.network === p.channel)?.variant_path,
          avgEngagement: engagement,
          impressions,
          reactions: Number((metric as any)?.reactions ?? (metric as any)?.likes ?? 0),
          score: Math.round(engagement * 10 + impressions * 0.001),
        });
      }

      for (const v of variants) {
        const vkey = `${v.variant_path}|${v.network}`;
        if (!seen.has(vkey)) {
          seen.add(vkey);
          scores.push({
            path: v.variant_path,
            prompt: `${p.title} ${p.keywords || ''} ${p.target || ''}`.trim(),
            network: v.network,
            variant: v.variant_path,
            avgEngagement: engagement,
            impressions,
            reactions: Number((metric as any)?.reactions ?? (metric as any)?.likes ?? 0),
            score: Math.round(engagement * 10 + impressions * 0.001),
          });
        }
      }
    }

    if (p.video_project_id) {
      const project = db.prepare('SELECT * FROM video_projects WHERE id = ?').get(p.video_project_id) as { output_path: string | null; initial_image_path: string | null; final_image_path: string | null } | undefined;
      if (project) {
        const path = project.output_path || project.initial_image_path || project.final_image_path;
        if (path) {
          const vkey = `${path}|${p.channel}|video`;
          if (!seen.has(vkey)) {
            seen.add(vkey);
            scores.push({
              path,
              prompt: `${p.title} ${p.keywords || ''} ${p.target || ''}`.trim(),
              network: p.channel,
              variant: 'video',
              avgEngagement: engagement,
              impressions,
              reactions: Number((metric as any)?.reactions ?? (metric as any)?.likes ?? 0),
              score: Math.round(engagement * 15 + impressions * 0.0015),
            });
          }
        }
      }
    }
  }

  return scores.sort((a, b) => b.score - a.score);
}

export function rankCreativesByStyle(days = 90): Array<{ style: string; count: number; avgScore: number; topPath: string | null }> {
  const scores = rankCreatives(days);
  const byStyle: Record<string, { count: number; totalScore: number; topPath: string | null; topScore: number }> = {};

  for (const s of scores) {
    const style = inferStyle(s.prompt);
    if (!byStyle[style]) byStyle[style] = { count: 0, totalScore: 0, topPath: null, topScore: -1 };
    byStyle[style].count += 1;
    byStyle[style].totalScore += s.score;
    if (s.score > byStyle[style].topScore) {
      byStyle[style].topScore = s.score;
      byStyle[style].topPath = s.path;
    }
  }

  return Object.entries(byStyle)
    .map(([style, v]) => ({ style, count: v.count, avgScore: v.totalScore / v.count, topPath: v.topPath }))
    .sort((a, b) => b.avgScore - a.avgScore);
}

export function rankCreativesByRatio(days = 90): Array<{ ratio: string; count: number; avgScore: number; topPath: string | null }> {
  const scores = rankCreatives(days);
  const byRatio: Record<string, { count: number; totalScore: number; topPath: string | null; topScore: number }> = {};

  for (const s of scores) {
    const ratio = inferRatio(s.path, s.network);
    if (!byRatio[ratio]) byRatio[ratio] = { count: 0, totalScore: 0, topPath: null, topScore: -1 };
    byRatio[ratio].count += 1;
    byRatio[ratio].totalScore += s.score;
    if (s.score > byRatio[ratio].topScore) {
      byRatio[ratio].topScore = s.score;
      byRatio[ratio].topPath = s.path;
    }
  }

  return Object.entries(byRatio)
    .map(([ratio, v]) => ({ ratio, count: v.count, avgScore: v.totalScore / v.count, topPath: v.topPath }))
    .sort((a, b) => b.avgScore - a.avgScore);
}
