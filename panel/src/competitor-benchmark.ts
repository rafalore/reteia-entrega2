import {
  createCompetitor,
  getCompetitor,
  listCompetitors,
  deleteCompetitor as deleteCompetitorDb,
  createCompetitorPost,
  getCompetitorPostsByCompetitor,
  getCompetitorPostCount,
  type Competitor,
  type CompetitorPost,
  db,
} from './db';
import { fetchRssFeed, parseRssXml, type RssArticle } from './rss';
import { generateContent } from './llm';
import { logger } from './logger';
import { assertUrlAllowed } from './security';

export type { Competitor, CompetitorPost };

export interface CompetitorInput {
  name: string;
  website?: string;
  rssUrl?: string;
  socialHandles?: Record<string, string>;
  keywords?: string;
  notes?: string;
  isActive?: boolean;
  createdBy?: number;
}

export interface FetchResult {
  success: boolean;
  posts: CompetitorPost[];
  manual?: boolean;
  message?: string;
  error?: string;
}

export interface CompetitorAnalysis {
  competitor: Competitor;
  totalPosts: number;
  avgEngagement: number | null;
  topHashtags: { tag: string; count: number }[];
  topThemes: { theme: string; count: number }[];
  bestPosts: CompetitorPost[];
  postingFrequency: {
    firstPost: string | null;
    lastPost: string | null;
    postsPerWeek: number | null;
  };
  insights?: string;
}

export interface BenchmarkReport {
  generatedAt: string;
  competitors: CompetitorAnalysis[];
  own: {
    totalPublications: number;
    totalDrafts: number;
    avgPostLength: number | null;
    topHashtags: { tag: string; count: number }[];
    topThemes: { theme: string; count: number }[];
    recentPostTitles: string[];
  };
  comparison: {
    totalCompetitorPosts: number;
    avgCompetitorEngagement: number | null;
    contentGaps: string[];
    topicSuggestions: string[];
  };
}

const STOPWORDS = new Set([
  'de', 'la', 'el', 'en', 'y', 'a', 'los', 'del', 'se', 'las', 'por', 'un', 'para', 'con', 'no',
  'una', 'su', 'al', 'lo', 'más', 'pero', 'sus', 'le', 'ya', 'o', 'este', 'sí', 'porque', 'esta',
  'entre', 'cuando', 'muy', 'sin', 'sobre', 'también', 'me', 'hasta', 'hay', 'donde', 'quien',
  'desde', 'todo', 'nos', 'durante', 'todos', 'uno', 'les', 'ni', 'contra', 'otros', 'ese', 'eso',
  'ante', 'ellos', 'e', 'esto', 'mí', 'antes', 'algunos', 'qué', 'unos', 'yo', 'otro', 'otras',
  'otra', 'él', 'tanto', 'esa', 'estos', 'mucho', 'quienes', 'nada', 'muchos', 'cual', 'poco',
  'ella', 'estar', 'estas', 'algunas', 'algo', 'nosotros', 'mi', 'mis', 'tú', 'te', 'ti', 'tu',
  'tus', 'ellas', 'nosotras', 'vosotros', 'vosotras', 'os', 'mío', 'mía', 'míos', 'mías', 'tuyo',
  'tuya', 'tuyos', 'tuyas', 'suyo', 'suya', 'suyos', 'suyas', 'nuestro', 'nuestra', 'nuestros',
  'nuestras', 'vuestro', 'vuestra', 'vuestros', 'vuestras', 'esos', 'esas', 'estoy', 'estás',
  'está', 'estamos', 'estáis', 'están', 'esté', 'estés', 'estemos', 'estéis', 'estén', 'estaré',
  'estarás', 'estará', 'estaremos', 'estaréis', 'estarán', 'the', 'and', 'for', 'are', 'but',
  'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one', 'our', 'out', 'day', 'get', 'has',
  'him', 'his', 'how', 'its', 'may', 'new', 'now', 'old', 'see', 'two', 'who', 'boy', 'did',
  'she', 'use', 'her', 'way', 'many', 'oil', 'sit', 'set', 'run', 'eat', 'far', 'sea', 'eye',
  'ago', 'off', 'too', 'any', 'say', 'man', 'try', 'ask', 'end', 'why', 'let', 'put', 'say',
  'she', 'try', 'way', 'own', 'say', 'too', 'old', 'tell', 'very', 'when', 'much', 'would',
]);

function normalizeText(text: string | null | undefined): string {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function extractHashtags(text: string | null | undefined): string[] {
  if (!text) return [];
  const matches = text.match(/#[\wáéíóúüñç]+/gi) || [];
  return matches.map((t) => t.slice(1).toLowerCase());
}

function tokenizeThemes(text: string): string[] {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[^\w\sáéíóúüñ]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
}

export function extractTopThemes(texts: (string | null | undefined)[], topN = 8): { theme: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const token of tokenizeThemes(normalizeText(text))) {
      counts.set(token, (counts.get(token) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(([theme, count]) => ({ theme, count }));
}

function frequencyFromStrings(items: string[], topN = 10): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item, (counts.get(item) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(([tag, count]) => ({ tag, count }));
}

function parsePublishedAt(value: string | undefined | null): string | null {
  if (!value) return null;
  const cleaned = value.trim();
  const date = new Date(cleaned);
  if (!Number.isNaN(date.getTime())) return date.toISOString();
  return cleaned;
}

export function calculateEngagementScore(post: any): number | null {
  if (!post || typeof post !== 'object') return null;
  const likes = Number(post.likeCount ?? post.likes ?? post.reactions ?? post.favoriteCount ?? 0);
  const shares = Number(post.repostCount ?? post.reposts ?? post.shares ?? post.retweetCount ?? 0);
  const comments = Number(post.replyCount ?? post.replies ?? post.comments ?? 0);

  if (likes === 0 && shares === 0 && comments === 0) {
    return null;
  }

  const raw = likes + shares * 2 + comments * 1.5;
  const score = Math.min(100, Math.round((raw / (raw + 50)) * 100));
  return Number.isFinite(score) ? score : null;
}

export function addCompetitor(fields: CompetitorInput): Competitor {
  return createCompetitor(fields);
}

export { listCompetitors };

export function deleteCompetitor(id: number) {
  deleteCompetitorDb(id);
}

export async function fetchCompetitorPosts(competitor: Competitor): Promise<FetchResult> {
  if (!competitor.rss_url) {
    return {
      success: true,
      posts: getCompetitorPostsByCompetitor(competitor.id),
      manual: true,
      message: 'No hay feed RSS configurado. Mostrando posts cargados manualmente.',
    };
  }

  const ssrfError = await assertUrlAllowed(competitor.rss_url);
  if (ssrfError) {
    return { success: false, posts: [], error: ssrfError };
  }

  try {
    const articles = await fetchRssFeed(competitor.rss_url);
    const created: CompetitorPost[] = [];

    for (const article of articles.slice(0, 50)) {
      const text = `${article.title || ''} ${article.description || ''}`;
      const hashtags = extractHashtags(text);
      const publishedAt = parsePublishedAt(article.pubDate);
      const engagement = calculateEngagementScore(article);

      const post = createCompetitorPost({
        competitor_id: competitor.id,
        external_url: article.link || article.guid,
        title: article.title || null,
        content: article.description || article.title || null,
        published_at: publishedAt,
        network: 'blog',
        engagement_estimate: engagement,
        hashtags,
        raw_json: article,
      });
      created.push(post);
    }

    return { success: true, posts: created };
  } catch (err: any) {
    logger.error('[fetchCompetitorPosts] RSS error:', err.message);
    return { success: false, posts: [], error: err.message };
  }
}

export function analyzeCompetitor(competitorId: number, options?: { includeInsights?: boolean }): CompetitorAnalysis {
  const competitor = getCompetitor(competitorId);
  if (!competitor) {
    throw new Error('Competidor no encontrado');
  }

  const posts = getCompetitorPostsByCompetitor(competitorId, 200);
  const totalPosts = posts.length;

  const engagements = posts
    .map((p) => p.engagement_estimate)
    .filter((e): e is number => e !== null && e !== undefined);
  const avgEngagement = engagements.length ? Math.round((engagements.reduce((a, b) => a + b, 0) / engagements.length) * 10) / 10 : null;

  const allHashtags: string[] = [];
  for (const post of posts) {
    try {
      const parsed = JSON.parse(post.hashtags || '[]');
      if (Array.isArray(parsed)) allHashtags.push(...parsed.map((h: string) => String(h).toLowerCase()));
    } catch {
      // ignore
    }
  }

  const topHashtags = frequencyFromStrings(allHashtags, 10);
  const topThemes = extractTopThemes(posts.map((p) => `${p.title || ''} ${p.content || ''}`), 10);
  const bestPosts = [...posts]
    .filter((p) => p.engagement_estimate !== null && p.engagement_estimate !== undefined)
    .sort((a, b) => (b.engagement_estimate ?? 0) - (a.engagement_estimate ?? 0))
    .slice(0, 5);

  const dates = posts
    .map((p) => (p.published_at ? new Date(p.published_at).getTime() : null))
    .filter((t): t is number => t !== null && !Number.isNaN(t))
    .sort((a, b) => a - b);

  let postsPerWeek: number | null = null;
  if (dates.length >= 2) {
    const weeks = Math.max(1, (dates[dates.length - 1] - dates[0]) / (1000 * 60 * 60 * 24 * 7));
    postsPerWeek = Math.round((dates.length / weeks) * 10) / 10;
  }

  const result: CompetitorAnalysis = {
    competitor,
    totalPosts,
    avgEngagement,
    topHashtags,
    topThemes,
    bestPosts,
    postingFrequency: {
      firstPost: dates.length ? new Date(dates[0]).toISOString() : null,
      lastPost: dates.length ? new Date(dates[dates.length - 1]).toISOString() : null,
      postsPerWeek,
    },
  };

  if (options?.includeInsights) {
    result.insights = generateLocalInsights(result);
  }

  return result;
}

function generateLocalInsights(analysis: CompetitorAnalysis): string {
  const parts: string[] = [];
  parts.push(`Volumen: ${analysis.totalPosts} posts.`);
  if (analysis.avgEngagement !== null) {
    parts.push(`Engagement estimado promedio: ${analysis.avgEngagement}/100.`);
  }
  if (analysis.topThemes.length) {
    parts.push(`Temas frecuentes: ${analysis.topThemes.slice(0, 5).map((t) => t.theme).join(', ')}.`);
  }
  if (analysis.topHashtags.length) {
    parts.push(`Hashtops usados: ${analysis.topHashtags.slice(0, 5).map((h) => '#' + h.tag).join(', ')}.`);
  }
  if (analysis.bestPosts.length) {
    parts.push(`Mejor contenido: "${analysis.bestPosts[0].title || analysis.bestPosts[0].content?.slice(0, 80)}".`);
  }
  parts.push('Sugerencia: replicar los formatos de mayor engagement y cubrir los temas donde la competencia tiene presencia y nosotros no.');
  return parts.join(' ');
}

export async function generateAiInsights(analysis: CompetitorAnalysis): Promise<string> {
  const prompt = `Sos un analista de contenidos. A partir del siguiente análisis de un competidor, generá un párrafo corto (máximo 150 palabras) con insights accionables en español neutro.

Análisis:
${JSON.stringify(
    {
      totalPosts: analysis.totalPosts,
      avgEngagement: analysis.avgEngagement,
      topThemes: analysis.topThemes.slice(0, 8),
      topHashtags: analysis.topHashtags.slice(0, 8),
      bestPosts: analysis.bestPosts.slice(0, 3).map((p) => p.title || p.content?.slice(0, 100)),
      postingFrequency: analysis.postingFrequency,
    },
    null,
    2
  )}

Reglas:
- No inventés datos que no estén en el análisis.
- Incluí 2 o 3 recomendaciones concretas.
- Devolvé solo el párrafo, sin JSON ni metatexto.`;

  const result = await generateContent({ prompt, maxTokens: 600 });
  if (!result.success || !result.text.trim()) {
    return generateLocalInsights(analysis);
  }
  return result.text.trim();
}

function getOwnContentForBenchmark(limit = 100): { publications: any[]; drafts: any[] } {
  const publications = db.prepare(`
    SELECT p.id, p.channel, p.published_at, d.title, d.content, d.keywords
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    WHERE p.status = 'success'
    ORDER BY p.published_at DESC
    LIMIT ?
  `).all(limit) as any[];

  const drafts = db.prepare(`
    SELECT id, title, content, keywords, status, created_at
    FROM drafts
    WHERE status IN ('published', 'approved', 'pending')
    ORDER BY created_at DESC
    LIMIT ?
  `).all(limit) as any[];

  return { publications, drafts };
}

export async function generateBenchmarkReport(competitorIds?: number[]): Promise<BenchmarkReport> {
  const competitors = competitorIds?.length
    ? competitorIds.map((id) => getCompetitor(id)).filter((c): c is Competitor => !!c)
    : listCompetitors(true);

  const competitorAnalyses = competitors.map((c) => analyzeCompetitor(c.id));

  const own = getOwnContentForBenchmark(100);
  const ownHashtags: string[] = [];
  const ownTexts: string[] = [];
  const ownTitles: string[] = [];

  for (const pub of own.publications) {
    const text = `${pub.title || ''} ${pub.content || ''}`;
    ownTexts.push(text);
    ownHashtags.push(...extractHashtags(text));
    if (pub.title) ownTitles.push(pub.title);
  }
  for (const d of own.drafts) {
    const text = `${d.title || ''} ${d.content || ''}`;
    ownTexts.push(text);
    ownHashtags.push(...extractHashtags(text));
    if (d.title) ownTitles.push(d.title);
  }

  const ownAvgLength = ownTexts.length
    ? Math.round(ownTexts.reduce((sum, t) => sum + t.length, 0) / ownTexts.length)
    : null;

  const totalCompetitorPosts = competitorAnalyses.reduce((sum, c) => sum + c.totalPosts, 0);
  const competitorEngagements = competitorAnalyses
    .map((c) => c.avgEngagement)
    .filter((e): e is number => e !== null);
  const avgCompetitorEngagement = competitorEngagements.length
    ? Math.round((competitorEngagements.reduce((a, b) => a + b, 0) / competitorEngagements.length) * 10) / 10
    : null;

  const competitorThemes = new Set(competitorAnalyses.flatMap((c) => c.topThemes.map((t) => t.theme)));
  const ownThemes = new Set(extractTopThemes(ownTexts, 30).map((t) => t.theme));
  const contentGaps = [...competitorThemes].filter((t) => !ownThemes.has(t)).slice(0, 10);

  const report: BenchmarkReport = {
    generatedAt: new Date().toISOString(),
    competitors: competitorAnalyses,
    own: {
      totalPublications: own.publications.length,
      totalDrafts: own.drafts.length,
      avgPostLength: ownAvgLength,
      topHashtags: frequencyFromStrings(ownHashtags, 10),
      topThemes: extractTopThemes(ownTexts, 10),
      recentPostTitles: ownTitles.slice(0, 10),
    },
    comparison: {
      totalCompetitorPosts,
      avgCompetitorEngagement,
      contentGaps,
      topicSuggestions: deriveTopicSuggestions(competitorAnalyses, ownThemes),
    },
  };

  return report;
}

function deriveTopicSuggestions(analyses: CompetitorAnalysis[], ownThemes: Set<string>): string[] {
  const suggestions: string[] = [];
  for (const analysis of analyses) {
    for (const theme of analysis.topThemes.slice(0, 5)) {
      if (!ownThemes.has(theme.theme)) {
        suggestions.push(`Cubrir el tema "${theme.theme}" (${analysis.competitor.name} lo publicó ${theme.count} veces).`);
      }
    }
  }
  return [...new Set(suggestions)].slice(0, 10);
}

export function importManualPosts(competitorId: number, rows: { title?: string; content?: string; url?: string; publishedAt?: string; network?: string; engagementEstimate?: number; hashtags?: string[] }[]): { saved: number; errors: string[] } {
  const errors: string[] = [];
  let saved = 0;
  const competitor = getCompetitor(competitorId);
  if (!competitor) {
    return { saved: 0, errors: ['Competidor no encontrado'] };
  }

  for (const row of rows) {
    try {
      createCompetitorPost({
        competitor_id: competitorId,
        external_url: row.url || null,
        title: row.title || null,
        content: row.content || null,
        published_at: parsePublishedAt(row.publishedAt),
        network: row.network || 'manual',
        engagement_estimate: row.engagementEstimate ?? null,
        hashtags: row.hashtags || extractHashtags(`${row.title || ''} ${row.content || ''}`),
      });
      saved++;
    } catch (err: any) {
      errors.push(err.message);
    }
  }

  return { saved, errors };
}

export async function fetchAllActiveCompetitors(): Promise<{ competitorId: number; name: string; success: boolean; count: number; error?: string }[]> {
  const competitors = listCompetitors(true);
  const results: { competitorId: number; name: string; success: boolean; count: number; error?: string }[] = [];
  for (const competitor of competitors) {
    try {
      const result = await fetchCompetitorPosts(competitor);
      results.push({
        competitorId: competitor.id,
        name: competitor.name,
        success: result.success,
        count: result.posts.length,
        error: result.error,
      });
    } catch (err: any) {
      logger.error(`[fetchAllActiveCompetitors] Error competidor ${competitor.id}:`, err.message);
      results.push({ competitorId: competitor.id, name: competitor.name, success: false, count: 0, error: err.message });
    }
  }
  return results;
}

export { parseRssXml };
