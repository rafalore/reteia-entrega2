import { config } from './config';
import { logger } from './logger';
import { analyzeSentiment } from './sentiment';
import {
  createListeningMention,
  updateListeningMentionSentiment,
  getListeningQueries,
  getGoogleBusinessReviews,
  type ListeningQuery,
} from './db';

export interface MentionCandidate {
  network: string;
  external_item_id: string;
  author_name?: string | null;
  author_handle?: string | null;
  content?: string | null;
  url?: string | null;
  published_at?: string | null;
  raw_json?: any;
}

export interface CollectResult {
  network: string;
  fetched: number;
  saved: number;
  error?: string;
}

function serviceUrl(service: string, path: string): string {
  const base = service.startsWith('http') ? service : `https://${service}`;
  return `${base.replace(/\/$/, '')}${path}`;
}

function parseNetworks(query: ListeningQuery): string[] {
  if (!query.networks) return [];
  try {
    const parsed = JSON.parse(query.networks);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    // not JSON
  }
  return query.networks.split(',').map(s => s.trim()).filter(Boolean);
}

function matchesQuery(text: string, query: string): boolean {
  const terms = query
    .toLowerCase()
    .replace(/\b(or|and|not)\b/gi, ' ')
    .split(/\s+/)
    .filter(t => t.length > 1 && !['@', '#'].includes(t));
  if (!terms.length) return true;
  const lower = text.toLowerCase();
  return terms.some(t => lower.includes(t));
}

async function collectBluesky(query: ListeningQuery): Promise<MentionCandidate[]> {
  const service = config.bluesky.service;
  const url = new URL(serviceUrl(service, '/xrpc/app.bsky.feed.searchPosts'));
  url.searchParams.set('q', query.query);
  url.searchParams.set('limit', '25');

  try {
    const res = await fetch(url.toString());
    if (!res.ok) {
      const err = await res.text().catch(() => `HTTP ${res.status}`);
      throw new Error(err);
    }
    const data = await res.json();
    const posts = data.posts || [];
    return posts.map((post: any): MentionCandidate => {
      const record = post.record || {};
      const author = post.author || {};
      const rkey = (post.uri || '').split('/').pop() || post.uri || '';
      return {
        network: 'bluesky',
        external_item_id: post.uri || record.cid || `${author.handle}-${Date.now()}`,
        author_name: author.displayName || null,
        author_handle: author.handle || null,
        content: record.text || null,
        url: author.handle ? `https://bsky.app/profile/${author.handle}/post/${rkey}` : null,
        published_at: record.createdAt || null,
        raw_json: post,
      };
    });
  } catch (err: any) {
    logger.warn('[listening-collector] Bluesky search error:', err.message);
    throw err;
  }
}

async function collectTwitter(query: ListeningQuery): Promise<MentionCandidate[]> {
  const bearerToken = config.twitter.bearerToken;
  if (!bearerToken) {
    logger.info('[listening-collector] Twitter/X bearer token no configurado, se omite.');
    return [];
  }

  const url = new URL('https://api.twitter.com/2/tweets/search/recent');
  url.searchParams.set('query', query.query);
  url.searchParams.set('max_results', '25');
  url.searchParams.set('tweet.fields', 'created_at,author_id,public_metrics');
  url.searchParams.set('expansions', 'author_id');
  url.searchParams.set('user.fields', 'username,display_name');

  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (!res.ok) {
      const err = await res.text().catch(() => `HTTP ${res.status}`);
      throw new Error(err);
    }
    const data = await res.json();
    const tweets = data.data || [];
    const users = new Map<string, any>((data.includes?.users || []).map((u: any) => [u.id, u]));

    return tweets.map((tweet: any): MentionCandidate => {
      const author = users.get(tweet.author_id);
      return {
        network: 'twitter',
        external_item_id: tweet.id,
        author_name: author?.name || null,
        author_handle: author?.username || null,
        content: tweet.text || null,
        url: `https://x.com/${author?.username || 'i'}/status/${tweet.id}`,
        published_at: tweet.created_at || null,
        raw_json: tweet,
      };
    });
  } catch (err: any) {
    logger.warn('[listening-collector] Twitter/X search error:', err.message);
    throw err;
  }
}

async function collectGoogleBusiness(query: ListeningQuery): Promise<MentionCandidate[]> {
  try {
    const reviews = getGoogleBusinessReviews() as any[];
    const candidates: MentionCandidate[] = [];
    for (const review of reviews) {
      const text = [review.comment, review.author_name].filter(Boolean).join(' ');
      if (!text || !matchesQuery(text, query.query)) continue;
      candidates.push({
        network: 'google_business',
        external_item_id: review.external_review_id,
        author_name: review.author_name || null,
        author_handle: null,
        content: review.comment || null,
        url: null,
        published_at: review.review_date || review.created_at || null,
        raw_json: review,
      });
    }
    return candidates;
  } catch (err: any) {
    logger.warn('[listening-collector] Google Business reviews error:', err.message);
    throw err;
  }
}

async function collectLinkedIn(_query: ListeningQuery): Promise<MentionCandidate[]> {
  logger.info('[listening-collector] LinkedIn no expone búsqueda pública; se omite.');
  return [];
}

const COLLECTORS: Record<string, (query: ListeningQuery) => Promise<MentionCandidate[]>> = {
  bluesky: collectBluesky,
  twitter: collectTwitter,
  x: collectTwitter,
  google_business: collectGoogleBusiness,
  linkedin: collectLinkedIn,
  linkedin_personal: collectLinkedIn,
  linkedin_page: collectLinkedIn,
  linkedin_community: collectLinkedIn,
};

export async function collectMentionsForQuery(query: ListeningQuery): Promise<CollectResult[]> {
  const networks = parseNetworks(query);
  if (!networks.length) {
    logger.info(`[listening-collector] Query ${query.id} sin redes configuradas.`);
    return [];
  }

  const results: CollectResult[] = [];
  for (const network of networks) {
    const collector = COLLECTORS[network];
    if (!collector) {
      logger.info(`[listening-collector] Red no soportada: ${network}`);
      results.push({ network, fetched: 0, saved: 0, error: 'Red no soportada' });
      continue;
    }

    try {
      const candidates = await collector(query);
      let saved = 0;
      for (const candidate of candidates) {
        try {
          const sentiment = candidate.content ? await analyzeSentiment(candidate.content) : { label: 'unknown' as const, score: 0 };
          createListeningMention({
            query_id: query.id,
            network: candidate.network,
            external_item_id: candidate.external_item_id,
            author_name: candidate.author_name ?? null,
            author_handle: candidate.author_handle ?? null,
            content: candidate.content ?? null,
            url: candidate.url ?? null,
            published_at: candidate.published_at ?? null,
            sentiment: sentiment.label,
            sentiment_score: sentiment.score,
            raw_json: candidate.raw_json ? JSON.stringify(candidate.raw_json) : null,
          });
          saved++;
        } catch (err: any) {
          logger.warn('[listening-collector] Error guardando mención:', err.message);
        }
      }
      results.push({ network, fetched: candidates.length, saved });
    } catch (err: any) {
      results.push({ network, fetched: 0, saved: 0, error: err.message });
    }
  }

  return results;
}

export async function syncActiveListeningQueries(): Promise<{ queryId: number; results: CollectResult[] }[]> {
  const queries = getListeningQueries('active');
  const summary: { queryId: number; results: CollectResult[] }[] = [];
  for (const query of queries) {
    logger.info(`[listening-collector] Sincronizando query ${query.id}: ${query.name}`);
    const results = await collectMentionsForQuery(query);
    summary.push({ queryId: query.id, results });
  }
  return summary;
}

export function parseCsvMentions(csvText: string): MentionCandidate[] {
  const lines = csvText.split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/^"|"$/g, ''));
  const getIndex = (name: string) => headers.indexOf(name);
  const items: MentionCandidate[] = [];
  for (let i = 1; i < lines.length; i++) {
    const row = lines[i].split(',').map(cell => cell.trim().replace(/^"|"$/g, ''));
    const external_item_id = row[getIndex('external_item_id')] || row[getIndex('id')] || '';
    if (!external_item_id) continue;
    items.push({
      network: row[getIndex('network')] || 'manual',
      external_item_id,
      author_name: row[getIndex('author_name')] || row[getIndex('author')] || null,
      author_handle: row[getIndex('author_handle')] || row[getIndex('username')] || null,
      content: row[getIndex('content')] || row[getIndex('text')] || null,
      url: row[getIndex('url')] || row[getIndex('link')] || null,
      published_at: row[getIndex('published_at')] || row[getIndex('date')] || null,
    });
  }
  return items;
}

export function importListeningMentions(
  queryId: number,
  network: string,
  items: MentionCandidate[]
): { saved: number; errors: string[] } {
  const errors: string[] = [];
  let saved = 0;

  for (const item of items) {
    if (!item.external_item_id) {
      errors.push('Ítem sin external_item_id');
      continue;
    }
    try {
      const mention = createListeningMention({
        query_id: queryId,
        network,
        external_item_id: item.external_item_id,
        author_name: item.author_name ?? null,
        author_handle: item.author_handle ?? null,
        content: item.content ?? null,
        url: item.url ?? null,
        published_at: item.published_at ?? null,
        sentiment: null,
        sentiment_score: null,
        raw_json: item.raw_json ? JSON.stringify(item.raw_json) : null,
      });
      saved++;
      if (item.content) {
        analyzeSentiment(item.content).then(sentiment => {
          updateListeningMentionSentiment(mention.id, sentiment.label, sentiment.score);
        }).catch(() => {
          // ignore
        });
      }
    } catch (err: any) {
      errors.push(err.message);
    }
  }

  return { saved, errors };
}
