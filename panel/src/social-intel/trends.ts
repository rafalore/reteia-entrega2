import { db } from '../db';
import { getSuccessfulPublications, engagementForMetric, getMetricForPublication, type PublicationWithDraft } from './engine';
import type { TrendCluster, BestTimeSlot, ContentInsight } from './types';

const STOPWORDS = new Set([
  'de', 'la', 'el', 'en', 'y', 'a', 'los', 'del', 'se', 'las', 'por', 'un', 'para', 'con', 'no', 'una', 'su', 'al', 'lo', 'más', 'pero', 'sus', 'le', 'ya', 'o', 'este', 'sí', 'porque', 'esta', 'entre', 'cuando', 'muy', 'sin', 'sobre', 'también', 'me', 'hasta', 'hay', 'donde', 'quien', 'desde', 'todo', 'nos', 'durante', 'todos', 'uno', 'les', 'ni', 'contra', 'otros', 'ese', 'eso', 'ante', 'ellos', 'e', 'esto', 'mí', 'antes', 'algunos', 'qué', 'unos', 'yo', 'otro', 'otras', 'otra', 'él', 'tanto', 'esa', 'estos', 'mucho', 'quienes', 'nada', 'muchos', 'cual', 'poco', 'ella', 'estar', 'estas', 'algunas', 'algo', 'nosotros', 'mi', 'mis', 'tú', 'te', 'ti', 'tu', 'tus', 'ellas', 'nosotras', 'vosotros', 'vosotras', 'os', 'mío', 'mía', 'míos', 'mías', 'tuyo', 'tuya', 'tuyos', 'tuyas', 'suyo', 'suya', 'suyos', 'suyas', 'nuestro', 'nuestra', 'nuestros', 'nuestras', 'vuestro', 'vuestra', 'vuestros', 'vuestras', 'esos', 'esas', 'estoy', 'estás', 'está', 'estamos', 'estáis', 'están', 'esté', 'estés', 'estemos', 'estéis', 'estén', 'estaré', 'estarás', 'estará', 'estaremos', 'estaréis', 'estarán', 'estaría', 'estarías', 'estaríamos', 'estaríais', 'estarían', 'estaba', 'estabas', 'estábamos', 'estabais', 'estaban', 'estuve', 'estuviste', 'estuvo', 'estuvimos', 'estuvisteis', 'estuvieron', 'estuviera', 'estuvieras', 'estuviéramos', 'estuvierais', 'estuvieran', 'estuviese', 'estuvieses', 'estuviésemos', 'estuvieseis', 'estuviesen', 'estando', 'estado', 'estada', 'estados', 'estadas', 'estad', 'he', 'has', 'ha', 'hemos', 'habéis', 'han', 'haya', 'hayas', 'hayamos', 'hayáis', 'hayan', 'habré', 'habrás', 'habrá', 'habremos', 'habréis', 'habrán', 'habría', 'habrías', 'habríamos', 'habríais', 'habrían', 'había', 'habías', 'habíamos', 'habíais', 'habían', 'hube', 'hubiste', 'hubo', 'hubimos', 'hubisteis', 'hubieron', 'hubiera', 'hubieras', 'hubiéramos', 'hubierais', 'hubieran', 'hubiese', 'hubieses', 'hubiésemos', 'hubieseis', 'hubiesen', 'habiendo', 'habido', 'habida', 'habidos', 'habidas', 'soy', 'eres', 'es', 'somos', 'sois', 'son', 'sea', 'seas', 'seamos', 'seáis', 'sean', 'seré', 'serás', 'será', 'seremos', 'seréis', 'serán', 'sería', 'serías', 'seríamos', 'seríais', 'serían', 'era', 'eras', 'éramos', 'erais', 'eran', 'fui', 'fuiste', 'fue', 'fuimos', 'fuisteis', 'fueron', 'fuera', 'fueras', 'fuéramos', 'fuerais', 'fueran', 'fuese', 'fueses', 'fuésemos', 'fueseis', 'fuesen', 'siendo', 'sido', 'tengo', 'tienes', 'tiene', 'tenemos', 'tenéis', 'tienen', 'tenga', 'tengas', 'tengamos', 'tengáis', 'tengan', 'tendré', 'tendrás', 'tendrá', 'tendremos', 'tendréis', 'tendrán', 'tendría', 'tendrías', 'tendríamos', 'tendríais', 'tendrían', 'tenía', 'tenías', 'teníamos', 'teníais', 'tenían', 'tuve', 'tuviste', 'tuvo', 'tuvimos', 'tuvisteis', 'tuvieron', 'tuviera', 'tuvieras', 'tuviéramos', 'tuvierais', 'tuvieran', 'tuviese', 'tuvieses', 'tuviésemos', 'tuvieseis', 'tuviesen', 'teniendo', 'tenido', 'tenida', 'tenidos', 'tenidas', 'tened',
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'its', 'may', 'new', 'now', 'old', 'see', 'two', 'who', 'boy', 'did', 'she', 'use', 'her', 'way', 'many', 'oil', 'sit', 'set', 'run', 'eat', 'far', 'sea', 'eye', 'ago', 'off', 'too', 'any', 'say', 'man', 'try', 'ask', 'end', 'why', 'let', 'put', 'say', 'she', 'try', 'way', 'own', 'say',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[áàäâ]/g, 'a')
    .replace(/[éèëê]/g, 'e')
    .replace(/[íìïî]/g, 'i')
    .replace(/[óòöô]/g, 'o')
    .replace(/[úùüû]/g, 'u')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 3 && !STOPWORDS.has(w));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const intersection = new Set([...a].filter(x => b.has(x)));
  return intersection.size / (a.size + b.size - intersection.size);
}

export function analyzeTrends(days = 30): TrendCluster[] {
  const pubs = getSuccessfulPublications(days);
  const docs = pubs
    .filter(p => p.keywords || p.target)
    .map(p => ({
      pub: p,
      tokens: new Set([...tokenize(String(p.keywords || '')), ...tokenize(String(p.target || '')), ...tokenize(String(p.draft_title || ''))]),
    }));

  const clusters: Array<{ tokens: Set<string>; items: typeof docs }> = [];
  const SIMILARITY_THRESHOLD = 0.25;

  for (const doc of docs) {
    let bestCluster: typeof clusters[number] | null = null;
    let bestSim = 0;
    for (const cluster of clusters) {
      const sim = jaccard(doc.tokens, cluster.tokens);
      if (sim > bestSim && sim >= SIMILARITY_THRESHOLD) {
        bestSim = sim;
        bestCluster = cluster;
      }
    }
    if (bestCluster) {
      bestCluster.items.push(doc);
      // actualizar tokens del cluster
      for (const t of doc.tokens) bestCluster.tokens.add(t);
    } else {
      clusters.push({ tokens: new Set(doc.tokens), items: [doc] });
    }
  }

  return clusters
    .filter(c => c.items.length >= 2)
    .map(c => {
      const keywords = Array.from(c.tokens).slice(0, 8);
      let topPostId: number | null = null;
      let topEngagement = -1;
      let totalEngagement = 0;
      for (const item of c.items) {
        const p = item.pub;
        const engagement = p.channel === 'blog'
          ? Number(p.view_count || 0)
          : engagementForMetric(getMetricForPublication(p.id, p.channel || ''), p.channel || '');
        totalEngagement += engagement;
        if (engagement > topEngagement) {
          topEngagement = engagement;
          topPostId = p.id;
        }
      }
      return {
        id: crypto.randomUUID(),
        label: keywords.slice(0, 3).join(', '),
        keywords,
        count: c.items.length,
        avgEngagement: totalEngagement / c.items.length,
        topPostId,
      };
    })
    .sort((a, b) => b.avgEngagement - a.avgEngagement);
}

export function getBestPostingTimes(channel?: string): BestTimeSlot[] {
  const sql = channel
    ? `SELECT p.id, p.published_at, p.channel, p.view_count FROM publications p WHERE p.status = 'success' AND p.channel = ? AND p.published_at IS NOT NULL ORDER BY p.published_at DESC LIMIT 500`
    : `SELECT p.id, p.published_at, p.channel, p.view_count FROM publications p WHERE p.status = 'success' AND p.published_at IS NOT NULL ORDER BY p.published_at DESC LIMIT 500`;
  const pubs = (channel ? db.prepare(sql).all(channel) : db.prepare(sql).all()) as Array<{ id: number; published_at: string; channel: string; view_count: number }>;

  const slots: Record<string, { day: number; hour: number; engagements: number[]; count: number }> = {};

  for (const p of pubs) {
    const date = new Date(p.published_at);
    if (Number.isNaN(date.getTime())) continue;
    const day = date.getDay();
    const hour = date.getHours();
    const key = `${day}-${hour}`;
    if (!slots[key]) slots[key] = { day, hour, engagements: [], count: 0 };

    const engagement = p.channel === 'blog'
      ? Number(p.view_count || 0)
      : engagementForMetric(getMetricForPublication(p.id, p.channel), p.channel);

    slots[key].engagements.push(engagement);
    slots[key].count += 1;
  }

  const result = Object.values(slots)
    .filter(s => s.count >= 2)
    .map(s => ({
      dayOfWeek: s.day,
      hour: s.hour,
      label: `${['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][s.day]} ${String(s.hour).padStart(2, '0')}:00`,
      avgEngagement: s.engagements.reduce((a, b) => a + b, 0) / s.engagements.length,
      postCount: s.count,
    }))
    .sort((a, b) => b.avgEngagement - a.avgEngagement)
    .slice(0, 10);

  return result;
}

export function getTrendingTopics(days = 30): Array<{ keyword: string; count: number; avgEngagement: number; totalEngagement: number }> {
  const pubs = getSuccessfulPublications(days);
  const keywordMap: Record<string, { count: number; engagements: number[] }> = {};

  for (const p of pubs) {
    const tokens = new Set([
      ...tokenize(String(p.keywords || '')),
      ...tokenize(String(p.target || '')),
      ...tokenize(String(p.draft_title || '')),
    ]);

    const engagement = p.channel === 'blog'
      ? Number(p.view_count || 0)
      : engagementForMetric(getMetricForPublication(p.id, p.channel || ''), p.channel || '');

    for (const kw of tokens) {
      if (!keywordMap[kw]) keywordMap[kw] = { count: 0, engagements: [] };
      keywordMap[kw].count += 1;
      keywordMap[kw].engagements.push(engagement);
    }
  }

  return Object.entries(keywordMap)
    .filter(([_, v]) => v.count >= 2)
    .map(([keyword, v]) => ({
      keyword,
      count: v.count,
      avgEngagement: v.engagements.reduce((a, b) => a + b, 0) / v.engagements.length,
      totalEngagement: v.engagements.reduce((a, b) => a + b, 0),
    }))
    .sort((a, b) => b.avgEngagement * b.count - a.avgEngagement * a.count)
    .slice(0, 20);
}

export function buildTrendInsights(days = 30): ContentInsight[] {
  const clusters = analyzeTrends(days);
  const topics = getTrendingTopics(days);
  const insights: ContentInsight[] = [];

  for (const cluster of clusters.slice(0, 5)) {
    insights.push({
      type: 'trend',
      title: `Tendencia: ${cluster.label}`,
      description: `${cluster.count} publicaciones con keywords ${cluster.keywords.join(', ')}. Engagement promedio ${cluster.avgEngagement.toFixed(1)}.`,
      data_json: JSON.stringify(cluster),
    });
  }

  for (const topic of topics.slice(0, 5)) {
    insights.push({
      type: 'trend',
      title: `Topic trending: ${topic.keyword}`,
      description: `Aparece en ${topic.count} publicaciones con engagement promedio ${topic.avgEngagement.toFixed(1)}.`,
      data_json: JSON.stringify(topic),
    });
  }

  return insights;
}
