import {
  type RssFeed,
  getActiveRssFeedsDue,
  getRssFeedById,
  getRssItemByGuid,
  createRssItem,
  listPendingRssItems,
  updateRssItemStatus,
  markRssFeedChecked,
  createManualDraft,
} from './db';
import { generateContent } from './llm';
import { assertUrlAllowed, pinnedFetch } from './security';
import { logger } from './logger';

export interface RssArticle {
  guid: string;
  title: string;
  link: string;
  description: string;
  pubDate: string;
}

export interface RssDraftResult {
  title: string;
  content: string;
  content_type: 'post' | 'article';
}

export interface ProcessFeedResult {
  articlesFound: number;
  draftsCreated: number;
  errors: number;
}

const MAX_ITEMS_PER_RUN = parseInt(process.env.RSS_MAX_ITEMS_PER_RUN || '10', 10);
const MAX_ITEMS_PER_FEED = parseInt(process.env.RSS_MAX_ITEMS_PER_FEED || '5', 10);

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function stripTags(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? match[1].trim() : '';
}

function stripCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
}

export function parseRssXml(xml: string): RssArticle[] {
  const items: RssArticle[] = [];
  const itemMatches = xml.match(/<item[^>]*>([\s\S]*?)<\/item>/gi) || [];

  for (const itemBlock of itemMatches) {
    const title = stripTags(stripCdata(decodeXmlEntities(extractTag(itemBlock, 'title'))));
    const link = stripTags(stripCdata(decodeXmlEntities(extractTag(itemBlock, 'link'))));
    const description = stripTags(stripCdata(decodeXmlEntities(extractTag(itemBlock, 'description'))));
    let guid = stripTags(stripCdata(decodeXmlEntities(extractTag(itemBlock, 'guid'))));
    const pubDate = stripTags(stripCdata(decodeXmlEntities(extractTag(itemBlock, 'pubDate'))));

    if (!guid) guid = link || title;
    if (!guid) continue;

    items.push({
      guid,
      title: title || guid,
      link: link || '',
      description: description || '',
      pubDate: pubDate || '',
    });
  }

  return items;
}

export async function fetchRssFeed(url: string): Promise<RssArticle[]> {
  const ssrfError = await assertUrlAllowed(url);
  if (ssrfError) {
    throw new Error(ssrfError);
  }

  // SSRF (1013): pinned to the validated IP; redirects followed manually (max 3),
  // each hop re-validated by pinnedFetch.
  let current = url;
  let response: Response;
  for (let hop = 0; ; hop++) {
    response = await pinnedFetch(current, {
      headers: {
        'User-Agent': 'Reteia RSS Bot (+https://reteia.com; feed reader)',
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
      },
    });
    if (!(response.status >= 300 && response.status < 400)) break;
    const location = response.headers.get('location');
    if (!location) break;
    if (hop >= 3) throw new Error('Demasiados redirects');
    current = new URL(location, current).toString();
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }

  const xml = await response.text();
  return parseRssXml(xml);
}

export function articleMatchesKeywords(article: RssArticle, keywordsFilter: string): boolean {
  const raw = keywordsFilter.trim();
  if (!raw) return true;

  const haystack = `${article.title} ${article.description}`.toLowerCase();
  const keywords = raw
    .split(/[\n,;]+/)
    .map(k => k.trim().toLowerCase())
    .filter(Boolean);

  if (!keywords.length) return true;
  return keywords.some(k => haystack.includes(k));
}

function parseJsonFromLlm(text: string): any {
  const cleaned = text.trim();
  const codeBlock = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = codeBlock ? codeBlock[1].trim() : cleaned;

  try {
    return JSON.parse(candidate);
  } catch {
    const objectMatch = candidate.match(/\{[\s\S]*\}/);
    if (objectMatch) {
      try {
        return JSON.parse(objectMatch[0]);
      } catch {
        // ignore
      }
    }
  }
  return null;
}

export async function generateDraftFromRssItem(
  article: RssArticle,
  feed: RssFeed
): Promise<RssDraftResult> {
  const contentType: 'post' | 'article' = feed.default_channel === 'blog' ? 'article' : 'post';

  const prompt = `A partir de la siguiente fuente, generá un borrador de ${contentType === 'article' ? 'artículo de blog' : 'post para redes sociales'} en español neutro, alineado al tono de marca "${feed.default_tone}".

Reglas:
- No inventes datos que no estén en la fuente.
- Incluí un enlace a la fuente original al final del contenido.
- El título debe ser claro, atractivo y reflejar el contenido real.
- El contenido debe estar en Markdown limpio, sin metatexto como "Aquí tienes...".
- Longitud aproximada: ${contentType === 'article' ? '400-800 palabras' : '150-250 palabras'}.

Fuente:
Título: ${article.title}
Link: ${article.link}
Descripción: ${article.description}

Devolvé exclusivamente un objeto JSON con esta estructura:
{
  "title": "...",
  "content": "..."
}`;

  const result = await generateContent({ prompt, maxTokens: contentType === 'article' ? 1600 : 600 });
  if (!result.success || !result.text.trim()) {
    throw new Error(result.error || 'El LLM no generó contenido');
  }

  const parsed = parseJsonFromLlm(result.text);
  if (parsed && typeof parsed.title === 'string' && typeof parsed.content === 'string') {
    return {
      title: parsed.title.trim(),
      content: parsed.content.trim(),
      content_type: contentType,
    };
  }

  const lines = result.text.split('\n').filter(l => l.trim());
  const title = lines[0].replace(/^#+\s*/, '').trim() || article.title;
  const content = lines.slice(1).join('\n\n').trim() || result.text.trim();
  return { title, content, content_type: contentType };
}

function persistNewArticles(feed: RssFeed, articles: RssArticle[]): number {
  let created = 0;
  for (const article of articles) {
    const existing = getRssItemByGuid(feed.id, article.guid);
    if (existing) continue;

    createRssItem({
      feedId: feed.id,
      guid: article.guid,
      title: article.title,
      link: article.link,
      description: article.description,
      publishedAt: article.pubDate || new Date().toISOString(),
      rawJson: article,
      status: 'new',
    });
    created += 1;
  }
  return created;
}

async function processPendingItemsForFeed(feed: RssFeed, maxItems: number): Promise<{ draftsCreated: number; ignored: number; errors: number }> {
  const pending = listPendingRssItems(feed.id, maxItems);
  let draftsCreated = 0;
  let ignored = 0;
  let errors = 0;

  for (const item of pending) {
    const article: RssArticle = {
      guid: item.guid,
      title: item.title,
      link: item.link,
      description: item.description || '',
      pubDate: item.published_at || '',
    };

    if (!articleMatchesKeywords(article, feed.keywords_filter)) {
      updateRssItemStatus(item.id, 'ignored', { processedAt: new Date().toISOString() });
      ignored += 1;
      continue;
    }

    try {
      const draftResult = await generateDraftFromRssItem(article, feed);
      const draft = createManualDraft({
        title: draftResult.title,
        content: `${draftResult.content}\n\n---\n\nFuente: [${article.title}](${article.link})`,
        content_type: draftResult.content_type,
        category: feed.category,
        tone: feed.default_tone,
        keywords: feed.keywords_filter,
        target: feed.default_channel,
        status: 'pending',
      });

      updateRssItemStatus(item.id, 'processed', {
        draftId: draft.id,
        processedAt: new Date().toISOString(),
      });
      draftsCreated += 1;
    } catch (err: any) {
      logger.error(`[RSS] Error generando borrador para item ${item.id}:`, err.message);
      updateRssItemStatus(item.id, 'error', {
        processedAt: new Date().toISOString(),
        rawJson: { error: err.message },
      });
      errors += 1;
    }
  }

  return { draftsCreated, ignored, errors };
}

async function processSingleFeed(feed: RssFeed): Promise<ProcessFeedResult> {
  logger.info(`[RSS] Procesando feed: ${feed.name} (${feed.url})`);

  try {
    const articles = await fetchRssFeed(feed.url);
    const articlesFound = persistNewArticles(feed, articles);
    markRssFeedChecked(feed.id);

    const budget = Math.min(MAX_ITEMS_PER_FEED, MAX_ITEMS_PER_RUN);
    const { draftsCreated, ignored, errors } = await processPendingItemsForFeed(feed, budget);

    logger.info(`[RSS] Feed ${feed.name}: ${articlesFound} artículos nuevos, ${draftsCreated} borradores generados, ${ignored} ignorados`);
    return { articlesFound, draftsCreated, errors };
  } catch (err: any) {
    logger.error(`[RSS] Error procesando feed ${feed.id}:`, err.message);
    markRssFeedChecked(feed.id);
    return { articlesFound: 0, draftsCreated: 0, errors: 1 };
  }
}

export async function processRssFeeds(): Promise<{ feedsProcessed: number; draftsCreated: number; errors: number }> {
  const dueFeeds = getActiveRssFeedsDue();
  let draftsCreated = 0;
  let errors = 0;

  for (const feed of dueFeeds) {
    const result = await processSingleFeed(feed);
    draftsCreated += result.draftsCreated;
    errors += result.errors;
  }

  return { feedsProcessed: dueFeeds.length, draftsCreated, errors };
}

export async function processRssFeedById(feedId: number): Promise<ProcessFeedResult> {
  const feed = getRssFeedById(feedId);
  if (!feed) throw new Error('Feed no encontrado');
  if (!feed.is_active) throw new Error('El feed está inactivo');

  return processSingleFeed(feed);
}
