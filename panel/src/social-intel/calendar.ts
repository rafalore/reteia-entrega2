import { db, getAppSetting } from '../db';

export interface CalendarItem {
  id: number;
  draft_id: number;
  channel: string;
  account_id: number | null;
  title: string | null;
  date: string;
  type: 'scheduled' | 'published';
  status: 'pending' | 'success' | 'error';
  url: string | null;
  campaign_id: number | null;
  campaign_name: string | null;
  campaign_color: string | null;
  draft_status: string | null;
  content_snippet: string | null;
  error_message: string | null;
  is_thread_post: number;
  thread_parent_id: number | null;
  thread_order: number;
  /** CW-172: distingue publicaciones de campañas de email (ids pueden colisionar). */
  item_kind?: 'publication' | 'email';
}

function campaignColor(id: number): string {
  const colors = ['#00f0ff', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#6366f1', '#14b8a6', '#f97316'];
  return colors[Math.abs(id) % colors.length];
}

export function getCalendarItems(start?: string, end?: string, campaignId?: number): CalendarItem[] {
  const params: any[] = [];
  let dateFilter = '';
  let campaignFilter = '';

  if (start) {
    dateFilter += ' AND COALESCE(p.scheduled_at, p.published_at) >= ?';
    params.push(start);
  }
  if (end) {
    dateFilter += ' AND COALESCE(p.scheduled_at, p.published_at) < ?';
    params.push(end);
  }
  if (campaignId && campaignId > 0) {
    campaignFilter += ' AND d.campaign_id = ?';
    params.push(campaignId);
  }

  const rows = db.prepare(`
    SELECT
      p.id,
      p.draft_id,
      p.channel,
      p.account_id,
      d.title,
      COALESCE(p.scheduled_at, p.published_at) as date,
      CASE WHEN p.status = 'success' THEN 'published' ELSE 'scheduled' END as type,
      p.status,
      p.url,
      d.campaign_id,
      c.name as campaign_name,
      d.status as draft_status,
      substr(d.content, 1, 280) as content_snippet,
      p.error_message,
      d.is_thread_post,
      d.thread_parent_id,
      d.thread_order
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    LEFT JOIN campaigns c ON c.id = d.campaign_id
    WHERE (p.scheduled_at IS NOT NULL OR p.published_at IS NOT NULL)
      ${dateFilter}
      ${campaignFilter}
    ORDER BY date ASC
  `).all(...params) as CalendarItem[];

  // CW-172: incluir las campañas de email agendadas como items del calendario
  // (channel 'email', título = subject). Mismos filtros de fecha/campaña vía
  // el borrador asociado; el id puede colisionar con publications, por eso se
  // marca item_kind.
  const emailParams: any[] = [];
  let emailDateFilter = '';
  let emailCampaignFilter = '';
  if (start) {
    emailDateFilter += ' AND ec.scheduled_at >= ?';
    emailParams.push(start);
  }
  if (end) {
    emailDateFilter += ' AND ec.scheduled_at < ?';
    emailParams.push(end);
  }
  if (campaignId && campaignId > 0) {
    emailCampaignFilter += ' AND d.campaign_id = ?';
    emailParams.push(campaignId);
  }

  const emailRows = db.prepare(`
    SELECT
      ec.id,
      ec.draft_id,
      'email' as channel,
      NULL as account_id,
      ec.subject as title,
      ec.scheduled_at as date,
      'scheduled' as type,
      'pending' as status,
      NULL as url,
      d.campaign_id,
      c.name as campaign_name,
      d.status as draft_status,
      substr(d.content, 1, 280) as content_snippet,
      NULL as error_message,
      0 as is_thread_post,
      NULL as thread_parent_id,
      0 as thread_order
    FROM email_campaigns ec
    LEFT JOIN drafts d ON d.id = ec.draft_id
    LEFT JOIN campaigns c ON c.id = d.campaign_id
    WHERE ec.status = 'scheduled' AND ec.scheduled_at IS NOT NULL
      ${emailDateFilter}
      ${emailCampaignFilter}
  `).all(...emailParams) as CalendarItem[];

  const items: CalendarItem[] = [
    ...rows.map(r => ({ ...r, item_kind: 'publication' as const })),
    ...emailRows.map(r => ({ ...r, item_kind: 'email' as const })),
  ];
  items.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  return items.map(r => ({
    ...r,
    campaign_color: r.campaign_id ? campaignColor(r.campaign_id) : null,
  }));
}

export function getMaxPostsPerDay(): number {
  const raw = getAppSetting('calendar_max_posts_per_day');
  const value = parseInt(raw || '5', 10);
  return isNaN(value) || value < 1 ? 5 : value;
}

export function countScheduledPostsForDay(date: string): number {
  const day = date.slice(0, 10);
  const row = db.prepare(`
    SELECT COUNT(*) as c
    FROM publications
    WHERE status = 'pending'
      AND scheduled_at IS NOT NULL
      AND date(scheduled_at) = date(?)
  `).get(day) as { c: number } | undefined;
  return row?.c || 0;
}

export function updatePublicationSchedule(
  publicationId: number,
  newScheduledAt: string
): { success: boolean; error?: string } {
  const existing = db.prepare('SELECT id, scheduled_at, status FROM publications WHERE id = ?').get(publicationId) as { id: number; scheduled_at: string | null; status: string } | undefined;
  if (!existing) {
    return { success: false, error: 'Publicación no encontrada' };
  }
  if (existing.status === 'success') {
    return { success: false, error: 'No se puede mover una publicación ya publicada' };
  }

  const newDay = newScheduledAt.slice(0, 10);
  const currentDay = existing.scheduled_at ? existing.scheduled_at.slice(0, 10) : null;

  // Si cambia de día, validar límite
  if (newDay !== currentDay) {
    const count = countScheduledPostsForDay(newDay);
    const max = getMaxPostsPerDay();
    if (count >= max) {
      return { success: false, error: `Límite de ${max} posts programados para el ${newDay}` };
    }
  }

  db.prepare('UPDATE publications SET scheduled_at = ? WHERE id = ?').run(newScheduledAt, publicationId);
  return { success: true };
}

export function getCalendarItemById(id: number): CalendarItem | undefined {
  // Solo busca publicaciones: los ids de campañas de email pueden colisionar.
  const rows = getCalendarItems();
  return rows.find(r => r.id === id && r.item_kind !== 'email');
}
