/**
 * reports.ts - Generate daily, weekly, and A/B test reports
 *
 * Aggregates panel activity from the local SQLite database and formats it
 * as plain text and HTML. Daily and weekly reports count drafts, generations,
 * publications, and scheduled posts, while A/B test reports compute per-variant
 * engagement metrics and pick a winner.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { db } from './db';
import { getBrand } from './brand';

/**
 * ReportData - Common shape for a generated report.
 */
export interface ReportData {
  title: string;
  text: string;
  html: string;
}

/**
 * reportTitle - Build a report title branded with the current workspace.
 * @param base - Base title text.
 * @returns Title string with brand suffix.
 */
function reportTitle(base: string): string {
  const brand = getBrand();
  // Fallback chain: panel title first, then company name, then generic default.
  const suffix = brand.panel_title || brand.company_name || 'Panel IA';
  return `${base} — ${suffix}`;
}

/**
 * buildDailyReport - Compile a daily activity digest.
 * @returns ReportData with today's counts in plain text and HTML.
 */
export function buildDailyReport(): ReportData {
  const title = reportTitle('Resumen diario');
  // Aggregate today's activity across drafts, publications, generation jobs, and scheduled posts.
  const draftsToday = db.prepare("SELECT COUNT(*) as c FROM drafts WHERE date(created_at) = date('now')").get() as any;
  const publicationsToday = db.prepare("SELECT COUNT(*) as c FROM publications WHERE status = 'success' AND date(published_at) = date('now')").get() as any;
  const errorsToday = db.prepare("SELECT COUNT(*) as c FROM publications WHERE status = 'error' AND date(created_at) = date('now')").get() as any;
  const generationsToday = db.prepare("SELECT COUNT(*) as c FROM generation_jobs WHERE status = 'completed' AND date(created_at) = date('now')").get() as any;
  const pendingScheduled = db.prepare(`
    SELECT COUNT(*) as c FROM publications
    WHERE status = 'pending' AND scheduled_at IS NOT NULL AND scheduled_at > datetime('now')
  `).get() as any;

  const text = `${title}

- Borradores creados hoy: ${draftsToday.c}
- Generaciones completadas hoy: ${generationsToday.c}
- Publicaciones exitosas hoy: ${publicationsToday.c}
- Publicaciones con error hoy: ${errorsToday.c}
- Publicaciones agendadas pendientes: ${pendingScheduled.c}
`;

  const html = `
    <h2>${title}</h2>
    <ul>
      <li>Borradores creados hoy: <strong>${draftsToday.c}</strong></li>
      <li>Generaciones completadas hoy: <strong>${generationsToday.c}</strong></li>
      <li>Publicaciones exitosas hoy: <strong>${publicationsToday.c}</strong></li>
      <li>Publicaciones con error hoy: <strong>${errorsToday.c}</strong></li>
      <li>Publicaciones agendadas pendientes: <strong>${pendingScheduled.c}</strong></li>
    </ul>
  `;

  return { title, text, html };
}

/**
 * buildWeeklyReport - Compile a seven-day activity digest and top content list.
 * @returns ReportData with weekly counts and most-published drafts.
 */
export function buildWeeklyReport(): ReportData {
  const title = reportTitle('Reporte semanal');
  // Aggregate activity over the last seven days.
  const draftsWeek = db.prepare("SELECT COUNT(*) as c FROM drafts WHERE created_at >= datetime('now', '-7 days')").get() as any;
  const publicationsWeek = db.prepare("SELECT COUNT(*) as c FROM publications WHERE status = 'success' AND published_at >= datetime('now', '-7 days')").get() as any;
  const errorsWeek = db.prepare("SELECT COUNT(*) as c FROM publications WHERE status = 'error' AND created_at >= datetime('now', '-7 days')").get() as any;
  const generationsWeek = db.prepare("SELECT COUNT(*) as c FROM generation_jobs WHERE status = 'completed' AND created_at >= datetime('now', '-7 days')").get() as any;
  // Top five drafts by number of successful publications in the last seven days.
  const topDrafts = db.prepare(`
    SELECT d.title, COUNT(p.id) as pub_count
    FROM drafts d
    LEFT JOIN publications p ON p.draft_id = d.id
    WHERE d.created_at >= datetime('now', '-7 days')
    GROUP BY d.id
    ORDER BY pub_count DESC
    LIMIT 5
  `).all() as any[];

  let text = `${title}

- Borradores creados (7 días): ${draftsWeek.c}
- Generaciones completadas (7 días): ${generationsWeek.c}
- Publicaciones exitosas (7 días): ${publicationsWeek.c}
- Publicaciones con error (7 días): ${errorsWeek.c}

Contenido más publicado:
`;
  for (const d of topDrafts) {
    text += `- ${d.title || 'Sin título'}: ${d.pub_count} publicación(es)\n`;
  }

  let html = `
    <h2>${title}</h2>
    <ul>
      <li>Borradores creados (7 días): <strong>${draftsWeek.c}</strong></li>
      <li>Generaciones completadas (7 días): <strong>${generationsWeek.c}</strong></li>
      <li>Publicaciones exitosas (7 días): <strong>${publicationsWeek.c}</strong></li>
      <li>Publicaciones con error (7 días): <strong>${errorsWeek.c}</strong></li>
    </ul>
    <h3>Contenido más publicado</h3>
    <ul>
  `;
  for (const d of topDrafts) {
    html += `<li>${escapeHtml(d.title || 'Sin título')}: <strong>${d.pub_count}</strong> publicación(es)</li>`;
  }
  html += '</ul>';

  return { title, text, html };
}

/**
 * escapeHtml - Escape HTML special characters in a string.
 * @param str - Raw text to escape.
 * @returns Escaped string safe for HTML interpolation.
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * AbTestVariantMetrics - Per-variant statistics for an A/B test.
 */
export interface AbTestVariantMetrics {
  draftId: number;
  variant: number;
  title: string;
  publications: number;
  impressions: number;
  reach: number;
  engagement: number;
  clicks: number;
  ctr: number;
  score: number;
}

/**
 * AbTestMetricsReport - Aggregated A/B test report with selected metric and winner.
 */
export interface AbTestMetricsReport {
  metric: 'clicks' | 'engagement' | 'reach' | 'conversions';
  variants: AbTestVariantMetrics[];
  winner: AbTestVariantMetrics | null;
}

/**
 * computeAbTestMetrics - Calculate per-variant metrics and select a winner.
 * @param testId - A/B test identifier stored on draft rows.
 * @param metric - Metric used to score variants; defaults to engagement.
 * @returns Report with computed variants and the winning variant, if any.
 */
export function computeAbTestMetrics(testId: string, metric: AbTestMetricsReport['metric'] = 'engagement'): AbTestMetricsReport {
  // Load all draft variants belonging to the test, ordered by variant number.
  const variants = db.prepare('SELECT * FROM drafts WHERE ab_test_id = ? ORDER BY ab_variant ASC, id ASC').all(testId) as any[];

  const computed: AbTestVariantMetrics[] = variants.map((draft) => {
    // Count successful publications for this variant.
    const pubs = db.prepare("SELECT COUNT(*) as c FROM publications WHERE draft_id = ? AND status = 'success'").get(draft.id) as { c: number };
    // Sum social metrics across all publications of this variant.
    const metrics = db.prepare(`
      SELECT
        COALESCE(SUM(impressions), 0) as impressions,
        COALESCE(SUM(reach), 0) as reach,
        COALESCE(SUM(reactions), 0) as reactions,
        COALESCE(SUM(comments), 0) as comments,
        COALESCE(SUM(shares), 0) as shares,
        COALESCE(SUM(clicks), 0) as clicks
      FROM social_metrics
      WHERE publication_id IN (SELECT id FROM publications WHERE draft_id = ?)
    `).get(draft.id) as any;

    const impressions = Number(metrics.impressions) || 0;
    const reach = Number(metrics.reach) || 0;
    const reactions = Number(metrics.reactions) || 0;
    const comments = Number(metrics.comments) || 0;
    const shares = Number(metrics.shares) || 0;
    const clicks = Number(metrics.clicks) || 0;
    const engagement = reactions + comments + shares;
    const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;

    // Score each variant using the metric selected by the caller.
    let score = 0;
    if (metric === 'clicks') score = clicks;
    else if (metric === 'engagement') score = engagement;
    else if (metric === 'reach') score = reach || impressions;
    else if (metric === 'conversions') score = clicks + (shares * 2) + (comments * 3);

    return {
      draftId: draft.id,
      variant: draft.ab_variant,
      title: draft.title,
      publications: pubs.c,
      impressions,
      reach,
      engagement,
      clicks,
      ctr,
      score,
    };
  });

  // Winner is the variant with the highest score; null when no variants exist.
  const winner = computed.length ? computed.reduce((best, current) => (current.score > best.score ? current : best), computed[0]) : null;

  return { metric, variants: computed, winner };
}
