import { db } from './db';
import { getMetricForPublication } from './social-intel/engine';
import { generateContent } from './llm';

export type Confidence = 'high' | 'medium' | 'low';

export interface BestTimeSlot {
  dayOfWeek: string;
  hour: number;
  score: number;
  confidence: Confidence;
}

export interface BestTimeOptions {
  network?: string;
  days?: number;
  count?: number;
}

export interface HeatmapCell {
  dayIndex: number;
  hour: number;
  score: number;
}

const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const WEIGHTS = {
  impressions: 1,
  clicks: 2,
  likes: 1,
  shares: 3,
  comments: 2,
  blogViews: 1,
};

const NETWORK_LABELS: Record<string, string> = {
  blog: 'Blog',
  linkedin_personal: 'LinkedIn personal',
  linkedin_page: 'LinkedIn página',
  linkedin_community: 'LinkedIn comunidad',
  twitter: 'X / Twitter',
  facebook_page: 'Facebook',
  instagram: 'Instagram',
  bluesky: 'Bluesky',
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
  google_business: 'Google Business',
};

export function getNetworkLabel(network?: string): string {
  return (network && NETWORK_LABELS[network]) || network || 'Todas las redes';
}

function clampScore(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

function computeConfidence(postCount: number): Confidence {
  if (postCount >= 10) return 'high';
  if (postCount >= 3) return 'medium';
  return 'low';
}

interface RawSlot {
  dow: number;
  hour: number;
  score: number;
  count: number;
}

function getHistoricalSlots(network?: string, days = 90): RawSlot[] {
  const params: (string | number)[] = [];
  const whereNetwork = network ? 'AND p.channel = ?' : '';
  if (network) params.push(network);

  const rows = db.prepare(`
    SELECT
      p.id,
      p.channel,
      p.view_count,
      CAST(strftime('%w', p.published_at) AS INTEGER) AS dow,
      CAST(strftime('%H', p.published_at) AS INTEGER) AS hour
    FROM publications p
    WHERE p.status = 'success'
      AND p.published_at IS NOT NULL
      AND p.published_at >= datetime('now', '-${days} days')
      ${whereNetwork}
    ORDER BY p.published_at DESC
    LIMIT 1000
  `).all(...params) as Array<{
    id: number;
    channel: string;
    view_count: number;
    dow: number;
    hour: number;
  }>;

  const map = new Map<string, RawSlot>();
  for (const row of rows) {
    const key = `${row.dow}-${row.hour}`;
    let slot = map.get(key);
    if (!slot) {
      slot = { dow: row.dow, hour: row.hour, score: 0, count: 0 };
      map.set(key, slot);
    }

    let score = 0;
    if (row.channel === 'blog') {
      score = (row.view_count || 0) * WEIGHTS.blogViews;
    } else {
      const m = getMetricForPublication(row.id, row.channel) as Record<string, unknown> | null;
      if (m) {
        const impressions = Number(m.impressions ?? m.reach ?? 0);
        const clicks = Number(m.clicks ?? 0);
        const likes = Number(m.reactions ?? m.likes ?? 0);
        const shares = Number(m.shares ?? 0);
        const comments = Number(m.comments ?? 0);
        score =
          impressions * WEIGHTS.impressions +
          clicks * WEIGHTS.clicks +
          likes * WEIGHTS.likes +
          shares * WEIGHTS.shares +
          comments * WEIGHTS.comments;
      }
    }

    slot.score += score;
    slot.count += 1;
  }

  return Array.from(map.values());
}

function getHeuristicSlots(_network?: string): BestTimeSlot[] {
  const slots: BestTimeSlot[] = [];
  for (let dow = 0; dow < 7; dow++) {
    const isWeekend = dow === 0 || dow === 6;
    const hours = isWeekend ? [10] : [9, 12, 18];
    for (const hour of hours) {
      slots.push({
        dayOfWeek: DAY_NAMES[dow],
        hour,
        score: isWeekend ? 5 : 10,
        confidence: 'low',
      });
    }
  }
  return slots.sort(
    (a, b) =>
      b.score - a.score ||
      DAY_NAMES.indexOf(a.dayOfWeek) - DAY_NAMES.indexOf(b.dayOfWeek) ||
      a.hour - b.hour
  );
}

function sortSlots(a: BestTimeSlot, b: BestTimeSlot): number {
  return (
    b.score - a.score ||
    DAY_NAMES.indexOf(a.dayOfWeek) - DAY_NAMES.indexOf(b.dayOfWeek) ||
    a.hour - b.hour
  );
}

export function getBestTimesToPost(options: BestTimeOptions = {}): BestTimeSlot[] {
  const { network, days = 90, count = 5 } = options;
  const historical = getHistoricalSlots(network, days);

  let slots: BestTimeSlot[];
  if (historical.length > 0) {
    slots = historical.map(s => ({
      dayOfWeek: DAY_NAMES[s.dow],
      hour: s.hour,
      score: clampScore(s.score),
      confidence: computeConfidence(s.count),
    }));
  } else {
    slots = getHeuristicSlots(network);
  }

  return slots.sort(sortSlots).slice(0, Math.max(1, count));
}

export function getBestTimeHeatmap(network?: string, days = 90): { maxScore: number; cells: HeatmapCell[] } {
  const historical = getHistoricalSlots(network, days);
  const cells: HeatmapCell[] = [];
  let maxScore = 1;

  if (historical.length > 0) {
    for (const s of historical) {
      cells.push({ dayIndex: s.dow, hour: s.hour, score: s.score });
      if (s.score > maxScore) maxScore = s.score;
    }
  } else {
    for (const h of getHeuristicSlots(network)) {
      const dayIndex = DAY_NAMES.indexOf(h.dayOfWeek);
      cells.push({ dayIndex, hour: h.hour, score: h.score });
    }
  }

  return { maxScore, cells };
}

export function formatBestTimeSlot(slot: BestTimeSlot): string {
  return `${slot.dayOfWeek} a las ${String(slot.hour).padStart(2, '0')}:00`;
}

export async function explainBestTime(
  network: string | undefined,
  slot: BestTimeSlot
): Promise<string> {
  const label = getNetworkLabel(network);
  const prompt = `Explicá en una sola oración en español (máximo 25 palabras) por qué se recomienda publicar en ${label} el ${formatBestTimeSlot(slot)}.`;

  try {
    const result = await generateContent({
      prompt,
      system: 'Sos un experto en redes sociales. Respondé en español neutro, profesional y claro, sin jerga regional.',
      maxTokens: 120,
    });
    if (result.success) {
      const text = result.text.trim();
      if (text) return text;
    }
  } catch {
    // fallback silencioso
  }

  return `Se recomienda ${formatBestTimeSlot(slot)} para ${label} según tus datos históricos.`;
}
