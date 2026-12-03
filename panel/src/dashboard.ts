import {
  db,
  getAllKpiGoals,
  getAllNotifications,
  getDashboardMetrics,
  normalizeScheduledAt,
  type DashboardMetrics,
} from './db';
import { listAllAccounts, getAccountHealth, type UnifiedAccount, type AccountHealth } from './social-intel/accounts';

export interface DashboardSparkline {
  label: string;
  values: number[];
  color?: string;
}

export type DashboardAlertType = 'token' | 'kpi' | 'publish' | 'schedule' | 'notification';
export type DashboardAlertPriority = 'high' | 'medium' | 'low';

export interface DashboardAlert {
  id: string;
  type: DashboardAlertType;
  priority: DashboardAlertPriority;
  title: string;
  message: string;
  link?: string;
  actionLabel?: string;
}

export interface UpcomingPublication {
  id: number;
  draft_id: number;
  draft_title: string | null;
  channel: string;
  scheduled_at: string;
  status: string;
  url: string;
  review_url: string;
  is_soon: boolean;
}

export interface AccountHealthItem {
  channel: string;
  account_id: number;
  name: string;
  handle: string | null;
  status: AccountHealth['status'];
  link: string;
  expires_at: string | null;
}

export interface DashboardSummaryData {
  metrics: DashboardMetrics;
  sparklines: DashboardSparkline[];
  alerts: DashboardAlert[];
  accountHealth: AccountHealthItem[];
  upcoming: UpcomingPublication[];
}

const CHANNEL_ADMIN_LINKS: Record<string, string> = {
  linkedin_personal: '/admin/accounts',
  linkedin_page: '/admin/accounts',
  linkedin_community: '/admin/accounts',
  twitter: '/admin/twitter',
  facebook_page: '/admin/facebook',
  instagram: '/admin/instagram',
  bluesky: '/admin/bluesky',
  tiktok: '/admin/tiktok',
  pinterest: '/admin/pinterest',
  google_business: '/admin/google-business',
  youtube: '/admin/youtube',
  threads: '/admin/threads',
  mastodon: '/admin/mastodon',
};

const CHANNEL_LABELS: Record<string, string> = {
  linkedin_personal: 'LinkedIn Personal',
  linkedin_page: 'LinkedIn Página',
  linkedin_community: 'LinkedIn Community',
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
 * Generate a 7-day daily trend for key dashboard metrics.
 */
export function getDashboardSparklines(days = 7): DashboardSparkline[] {
  const results: DashboardSparkline[] = [];

  const successRows = db.prepare(`
    SELECT date(created_at) as day, COUNT(*) as c
    FROM publications
    WHERE status = 'success' AND created_at >= datetime('now', '-${days} days')
    GROUP BY date(created_at)
    ORDER BY day ASC
  `).all() as { day: string; c: number }[];

  const errorRows = db.prepare(`
    SELECT date(created_at) as day, COUNT(*) as c
    FROM publications
    WHERE status = 'error' AND created_at >= datetime('now', '-${days} days')
    GROUP BY date(created_at)
    ORDER BY day ASC
  `).all() as { day: string; c: number }[];

  const engagementRows = db.prepare(`
    SELECT date(metric_date) as day,
      COALESCE(SUM(reactions + comments + shares), 0) as engagement,
      COALESCE(SUM(impressions), 0) as impressions
    FROM social_metrics
    WHERE metric_date >= datetime('now', '-${days} days')
    GROUP BY date(metric_date)
    ORDER BY day ASC
  `).all() as { day: string; engagement: number; impressions: number }[];

  const dateMap = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    dateMap.set(iso, days - 1 - i);
  }

  const successValues = Array(days).fill(0);
  for (const row of successRows) {
    const idx = dateMap.get(row.day);
    if (idx !== undefined) successValues[idx] = Number(row.c) || 0;
  }

  const errorValues = Array(days).fill(0);
  for (const row of errorRows) {
    const idx = dateMap.get(row.day);
    if (idx !== undefined) errorValues[idx] = Number(row.c) || 0;
  }

  const engagementValues = Array(days).fill(0);
  const impressionsValues = Array(days).fill(0);
  for (const row of engagementRows) {
    const idx = dateMap.get(row.day);
    if (idx !== undefined) {
      engagementValues[idx] = Number(row.engagement) || 0;
      impressionsValues[idx] = Number(row.impressions) || 0;
    }
  }

  results.push({ label: 'Publicaciones exitosas', values: successValues, color: '#22c55e' });
  results.push({ label: 'Publicaciones con error', values: errorValues, color: '#ef4444' });
  results.push({ label: 'Engagement total', values: engagementValues, color: '#f59e0b' });
  results.push({ label: 'Impresiones', values: impressionsValues, color: '#00f0ff' });

  return results;
}

/**
 * Fetch upcoming scheduled publications with review and publication links.
 */
export function getDashboardUpcomingPublications(limit = 5): UpcomingPublication[] {
  // CW-172: comparar en el mismo formato naive UTC en que se persisten los
  // scheduled_at; ISO desplaza la comparación lexicográfica y excluye filas.
  const now = normalizeScheduledAt(new Date().toISOString()) as string;
  const soonThreshold = normalizeScheduledAt(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()) as string;

  const rows = db.prepare(`
    SELECT p.id, p.draft_id, d.title as draft_title, p.channel, p.scheduled_at, p.status
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    WHERE p.status = 'pending' AND p.scheduled_at IS NOT NULL AND p.scheduled_at > ?
    ORDER BY p.scheduled_at ASC
    LIMIT ?
  `).all(now, limit) as {
    id: number;
    draft_id: number;
    draft_title: string | null;
    channel: string;
    scheduled_at: string;
    status: string;
  }[];

  return rows.map((p) => ({
    id: p.id,
    draft_id: p.draft_id,
    draft_title: p.draft_title,
    channel: p.channel,
    scheduled_at: p.scheduled_at,
    status: p.status,
    url: '/admin/publications',
    review_url: `/admin/review/${p.draft_id}`,
    is_soon: p.scheduled_at < soonThreshold,
  }));
}

/**
 * Aggregate social account health with edit links.
 */
export function getDashboardAccountHealth(): AccountHealthItem[] {
  const accounts = listAllAccounts();
  const items: AccountHealthItem[] = [];

  for (const account of accounts) {
    const health = getAccountHealth(account.channel, account.account_id);
    items.push({
      channel: account.channel,
      account_id: account.account_id,
      name: account.name,
      handle: account.handle,
      status: health.status,
      link: `${CHANNEL_ADMIN_LINKS[account.channel] || '/admin/community'}`,
      expires_at: health.expires_at,
    });
  }

  return items.sort((a, b) => {
    const order = { error: 0, warning: 1, inactive: 2, ok: 3 };
    return order[a.status] - order[b.status] || a.channel.localeCompare(b.channel);
  });
}

/**
 * Build actionable alerts from accounts, KPIs, failed publications, notifications and upcoming posts.
 */
export function getDashboardAlerts(metrics: DashboardMetrics): DashboardAlert[] {
  const alerts: DashboardAlert[] = [];

  // Account health issues
  const healthItems = getDashboardAccountHealth();
  for (const item of healthItems) {
    if (item.status === 'error') {
      alerts.push({
        id: `account-error-${item.channel}-${item.account_id}`,
        type: 'token',
        priority: 'high',
        title: `${CHANNEL_LABELS[item.channel] || item.channel}: token expirado o inválido`,
        message: `La cuenta "${item.name}" necesita reconexión.`,
        link: item.link,
        actionLabel: 'Reconectar cuenta',
      });
    } else if (item.status === 'warning') {
      alerts.push({
        id: `account-warning-${item.channel}-${item.account_id}`,
        type: 'token',
        priority: 'medium',
        title: `${CHANNEL_LABELS[item.channel] || item.channel}: token próximo a vencer`,
        message: `La cuenta "${item.name}" vence ${item.expires_at ? new Date(item.expires_at).toLocaleDateString('es-AR') : 'pronto'}.`,
        link: item.link,
        actionLabel: 'Verificar cuenta',
      });
    } else if (item.status === 'inactive') {
      alerts.push({
        id: `account-inactive-${item.channel}-${item.account_id}`,
        type: 'token',
        priority: 'low',
        title: `${CHANNEL_LABELS[item.channel] || item.channel}: cuenta inactiva`,
        message: `La cuenta "${item.name}" está inactiva.`,
        link: item.link,
        actionLabel: 'Activar cuenta',
      });
    }
  }

  // KPI goals
  const goals = getAllKpiGoals().filter((g) => g.enabled && g.goal_value !== null);
  for (const goal of goals) {
    const value = getMetricValue(metrics, goal.kpi_key);
    if (value === null) continue;
    const higherIsBetter = goal.kpi_key !== 'publication_error_rate';
    const outOfGoal = higherIsBetter ? value < goal.goal_value! : value > goal.goal_value!;
    if (outOfGoal) {
      alerts.push({
        id: `kpi-${goal.kpi_key}`,
        type: 'kpi',
        priority: 'medium',
        title: `KPI fuera de meta: ${formatKpiKey(goal.kpi_key)}`,
        message: `Actual: ${formatMetricValue(goal.kpi_key, value)} — Meta: ${formatMetricValue(goal.kpi_key, goal.goal_value!)}.`,
        link: '/admin/analytics',
        actionLabel: 'Ver analytics',
      });
    }
  }

  // Failed publications
  if (metrics.publicationsError > 0) {
    alerts.push({
      id: 'failed-publications',
      type: 'publish',
      priority: 'high',
      title: `${metrics.publicationsError} publicación${metrics.publicationsError === 1 ? '' : 'es'} fallida${metrics.publicationsError === 1 ? '' : 's'}`,
      message: 'Revisá el histórico de publicaciones para ver los errores.',
      link: '/admin/publications',
      actionLabel: 'Revisar publicaciones',
    });
  }

  // Upcoming due soon
  const upcoming = getDashboardUpcomingPublications(5);
  for (const pub of upcoming) {
    if (pub.is_soon) {
      alerts.push({
        id: `upcoming-${pub.id}`,
        type: 'schedule',
        priority: 'medium',
        title: `Publicación programada en menos de 24h`,
        message: `"${pub.draft_title || `Borrador #${pub.draft_id}`}" para ${CHANNEL_LABELS[pub.channel] || pub.channel}.`,
        link: pub.review_url,
        actionLabel: 'Revisar borrador',
      });
    }
  }

  // Unread system notifications
  const notifications = getAllNotifications().filter((n) => !n.is_read);
  for (const n of notifications) {
    alerts.push({
      id: `notification-${n.id}`,
      type: 'notification',
      priority: n.type === 'error' ? 'high' : n.type === 'warning' ? 'medium' : 'low',
      title: n.title,
      message: n.message,
      link: n.link || '/admin/notifications',
      actionLabel: 'Ver notificación',
    });
  }

  return alerts.sort((a, b) => {
    const order = { high: 0, medium: 1, low: 2 };
    return order[a.priority] - order[b.priority];
  });
}

/**
 * Build a structured text context for the AI daily summary.
 */
export function buildDashboardAiContext(
  metrics: DashboardMetrics,
  alerts: DashboardAlert[],
  accountHealth: AccountHealthItem[],
  upcoming: UpcomingPublication[]
): string {
  const disconnected = accountHealth.filter((a) => a.status === 'error' || a.status === 'inactive').length;
  const warningAccounts = accountHealth.filter((a) => a.status === 'warning').length;
  const highAlerts = alerts.filter((a) => a.priority === 'high').length;
  const kpiAlerts = alerts.filter((a) => a.type === 'kpi');

  const parts = [
    `Estado actual del panel:`,
    `- Borradores pendientes: ${metrics.draftsPending ?? 0}`,
    `- Borradores aprobados listos para publicar: ${metrics.draftsApproved ?? 0}`,
    `- Publicaciones agendadas pendientes: ${metrics.scheduledPending ?? 0}`,
    `- Publicaciones exitosas este mes: ${metrics.publicationsThisMonth ?? 0}`,
    `- Publicaciones fallidas: ${metrics.publicationsError ?? 0}`,
    `- Cuentas desconectadas o con error: ${disconnected}`,
    `- Cuentas con token próximo a vencer: ${warningAccounts}`,
    `- Alertas de alta prioridad: ${highAlerts}`,
    `- KPIs fuera de meta: ${kpiAlerts.length}${kpiAlerts.length ? ` (${kpiAlerts.map((k) => k.title.replace('KPI fuera de meta: ', '')).join(', ')})` : ''}`,
    `- Próximas publicaciones: ${upcoming.length}`,
  ];

  if (upcoming.length > 0) {
    parts.push(
      upcoming
        .slice(0, 3)
        .map((p) => `  • ${p.draft_title || `Borrador #${p.draft_id}`} (${CHANNEL_LABELS[p.channel] || p.channel}) a las ${new Date(p.scheduled_at).toLocaleString('es-AR')}`)
        .join('\n')
    );
  }

  return parts.join('\n');
}

/**
 * Generate a fallback rule-based summary when the LLM is unavailable.
 */
export function generateDashboardFallbackSummary(
  metrics: DashboardMetrics,
  alerts: DashboardAlert[],
  accountHealth: AccountHealthItem[],
  upcoming: UpcomingPublication[]
): string {
  const parts: string[] = [];

  if (alerts.some((a) => a.priority === 'high')) {
    const highTitles = alerts.filter((a) => a.priority === 'high').map((a) => a.title);
    parts.push(`Atención: ${highTitles.join('; ')}.`);
  }

  const disconnected = accountHealth.filter((a) => a.status === 'error').length;
  if (disconnected > 0) {
    parts.push(`${disconnected} cuenta${disconnected === 1 ? '' : 's'} social${disconnected === 1 ? '' : 'es'} desconectada${disconnected === 1 ? '' : 's'} — revisá la configuración de cuentas.`);
  }

  if (metrics.draftsPending > 0) {
    parts.push(`Tenés ${metrics.draftsPending} borrador${metrics.draftsPending === 1 ? '' : 'es'} pendiente${metrics.draftsPending === 1 ? '' : 's'} de revisión.`);
  }

  if (upcoming.length > 0) {
    const next = upcoming[0];
    parts.push(`La próxima publicación es "${next.draft_title || `Borrador #${next.draft_id}`}" (${CHANNEL_LABELS[next.channel] || next.channel}) el ${new Date(next.scheduled_at).toLocaleString('es-AR')}.`);
  }

  if (parts.length === 0) {
    parts.push('Todo en orden. No hay alertas críticas ni cuentas desconectadas.');
  }

  return parts.join(' ');
}

function getMetricValue(metrics: DashboardMetrics, key: string): number | null {
  switch (key) {
    case 'engagement_rate':
      return metrics.publicationsTotal > 0 ? (metrics.linkedinLikes + metrics.linkedinComments + metrics.linkedinShares) / metrics.publicationsTotal : null;
    case 'ctr':
      return metrics.linkedinImpressions > 0 ? (metrics.linkedinClicks / metrics.linkedinImpressions) * 100 : null;
    case 'approval_rate':
      return metrics.draftsTotal > 0 ? (metrics.draftsApproved / metrics.draftsTotal) * 100 : null;
    case 'publication_error_rate':
      return metrics.publicationsTotal > 0 ? (metrics.publicationsError / metrics.publicationsTotal) * 100 : null;
    case 'impressions':
      return metrics.linkedinImpressions || null;
    case 'engagement':
      return (metrics.linkedinLikes || 0) + (metrics.linkedinComments || 0) + (metrics.linkedinShares || 0) || null;
    default:
      return null;
  }
}

function formatKpiKey(key: string): string {
  const map: Record<string, string> = {
    engagement_rate: 'Engagement rate',
    ctr: 'CTR',
    approval_rate: 'Approval rate',
    publication_error_rate: 'Error rate',
    impressions: 'Impresiones',
    engagement: 'Engagement',
  };
  return map[key] || key;
}

function formatMetricValue(key: string, value: number): string {
  if (['engagement_rate', 'ctr', 'approval_rate', 'publication_error_rate'].includes(key)) {
    return `${Number(value).toFixed(1)}%`;
  }
  return Number(value).toLocaleString('es-AR');
}

/**
 * Load the full enriched dashboard summary.
 */
export function loadDashboardSummary(): DashboardSummaryData {
  const metrics = getDashboardMetrics();
  const sparklines = getDashboardSparklines();
  const alerts = getDashboardAlerts(metrics);
  const accountHealth = getDashboardAccountHealth();
  const upcoming = getDashboardUpcomingPublications();
  return { metrics, sparklines, alerts, accountHealth, upcoming };
}
