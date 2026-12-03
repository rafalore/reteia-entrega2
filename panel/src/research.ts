/**
 * Research & Citations assistant.
 *
 * Proveedores soportados:
 *  - searxng   (self-hosted, JSON)
 *  - duckduckgo (DuckDuckGo Lite scraping)
 *  - tavily    (REST, optimizado para LLMs)
 *  - serpapi   (Google SERP API)
 *  - firecrawl (scrape → markdown)
 */
import { db, getAppSetting, setAppSetting } from './db';
import { generateEmbedding } from './embeddings';
import { encryptSecret, decryptSecret } from './crypto';
import { assertUrlAllowed, pinnedFetch } from './security';
import { logger } from './logger';

export interface ResearchSource {
  id?: number;
  title: string;
  url: string;
  snippet: string;
  provider: string;
}

export interface ResearchOptions {
  draftId?: number;
  provider?: 'searxng' | 'duckduckgo' | 'tavily' | 'serpapi' | 'firecrawl';
  limit?: number;
  /** incluir scrape de contenido completo cuando el provider lo permita */
  includeContent?: boolean;
}

export interface Citation {
  id: number;
  draft_id: number;
  source_url: string;
  title: string;
  snippet: string;
  format: 'APA' | 'MLA';
  created_at: string;
}

export interface CitedDraftResult {
  text: string;
  sources: ResearchSource[];
}

const PROVIDER_ORDER: ResearchOptions['provider'][] = ['searxng', 'duckduckgo', 'tavily', 'serpapi', 'firecrawl'];

function normalizeUrl(url: string): string {
  return url.replace(/\/$/, '');
}

async function searchSearxNG(query: string, limit: number): Promise<ResearchSource[]> {
  const settings = getResearchSettings();
  const base = normalizeUrl(settings.searxng_url || '');
  if (!base) return [];
  const ssrf = await assertUrlAllowed(`${base}/search`);
  if (ssrf) {
    logger.warn('[research] SearxNG SSRF bloqueado:', ssrf);
    return [];
  }
  try {
    const res = await pinnedFetch(`${base}/search?q=${encodeURIComponent(query)}&format=json`, {
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).slice(0, limit).map((r: any, idx: number) => ({
      id: idx + 1,
      title: String(r.title || ''),
      url: String(r.url || r.link || ''),
      snippet: String(r.content || r.snippet || '').slice(0, 400),
      provider: 'searxng',
    })).filter((s: ResearchSource) => s.url.startsWith('http'));
  } catch (err: any) {
    logger.warn('[research] SearxNG error:', err.message);
    return [];
  }
}

async function searchDuckDuckGo(query: string, limit: number): Promise<ResearchSource[]> {
  try {
    const res = await fetch(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query.slice(0, 240))}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ReteiaBot/1.0)' },
      signal: AbortSignal.timeout(15000),
    });
    const html = await res.text();
    const sources: ResearchSource[] = [];
    const rows = html.split('<tr>').slice(1);
    for (const row of rows) {
      const linkMatch = row.match(/<a[^>]+href="([^"]+)"[^>]*>(.*?)<\/a>/is);
      if (!linkMatch) continue;
      const url = linkMatch[1].replace(/&amp;/g, '&');
      const title = linkMatch[2].replace(/<[^>]+>/g, ' ').trim();
      const snippet = row.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
      if (url.startsWith('http')) {
        sources.push({ id: sources.length + 1, title, url, snippet, provider: 'duckduckgo' });
        if (sources.length >= limit) break;
      }
    }
    return sources;
  } catch (err: any) {
    logger.warn('[research] DuckDuckGo error:', err.message);
    return [];
  }
}

async function searchTavily(query: string, limit: number, includeContent: boolean): Promise<ResearchSource[]> {
  const settings = getResearchSettings();
  const apiKey = settings.tavily_api_key;
  if (!apiKey) return [];
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        max_results: limit,
        search_depth: includeContent ? 'advanced' : 'basic',
        include_answer: false,
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).slice(0, limit).map((r: any, idx: number) => ({
      id: idx + 1,
      title: String(r.title || ''),
      url: String(r.url || ''),
      snippet: String(r.content || r.snippet || '').slice(0, 500),
      provider: 'tavily',
    })).filter((s: ResearchSource) => s.url.startsWith('http'));
  } catch (err: any) {
    logger.warn('[research] Tavily error:', err.message);
    return [];
  }
}

async function searchSerpApi(query: string, limit: number): Promise<ResearchSource[]> {
  const settings = getResearchSettings();
  const apiKey = settings.serpapi_api_key;
  if (!apiKey) return [];
  try {
    const url = `https://serpapi.com/search?engine=google&q=${encodeURIComponent(query)}&api_key=${encodeURIComponent(apiKey)}&num=${limit}&hl=es&gl=ar`;
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return [];
    const data = await res.json();
    const organic = (data.organic_results || []).slice(0, limit);
    return organic.map((r: any, idx: number) => ({
      id: idx + 1,
      title: String(r.title || ''),
      url: String(r.link || r.url || ''),
      snippet: String(r.snippet || '').slice(0, 400),
      provider: 'serpapi',
    })).filter((s: ResearchSource) => s.url.startsWith('http'));
  } catch (err: any) {
    logger.warn('[research] SerpAPI error:', err.message);
    return [];
  }
}

async function searchFirecrawl(query: string, limit: number): Promise<ResearchSource[]> {
  const settings = getResearchSettings();
  const apiKey = settings.firecrawl_api_key;
  const base = normalizeUrl(settings.firecrawl_endpoint || 'https://api.firecrawl.dev/v1');
  if (!apiKey) return [];
  const ssrf = await assertUrlAllowed(`${base}/search`);
  if (ssrf) {
    logger.warn('[research] Firecrawl SSRF bloqueado:', ssrf);
    return [];
  }
  try {
    const res = await pinnedFetch(`${base}/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ query, limit }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const results = (data.data || data.results || []).slice(0, limit);
    return results.map((r: any, idx: number) => ({
      id: idx + 1,
      title: String(r.title || r.metadata?.title || ''),
      url: String(r.url || r.metadata?.sourceURL || ''),
      snippet: String(r.markdown || r.content || r.description || '').slice(0, 500),
      provider: 'firecrawl',
    })).filter((s: ResearchSource) => s.url.startsWith('http'));
  } catch (err: any) {
    logger.warn('[research] Firecrawl error:', err.message);
    return [];
  }
}

async function runProvider(provider: ResearchOptions['provider'], query: string, options: ResearchOptions): Promise<ResearchSource[]> {
  const limit = options.limit ?? 5;
  switch (provider) {
    case 'searxng':
      return searchSearxNG(query, limit);
    case 'duckduckgo':
      return searchDuckDuckGo(query, limit);
    case 'tavily':
      return searchTavily(query, limit, options.includeContent ?? false);
    case 'serpapi':
      return searchSerpApi(query, limit);
    case 'firecrawl':
      return searchFirecrawl(query, limit);
    default:
      return [];
  }
}

export async function researchTopic(query: string, options: ResearchOptions = {}): Promise<ResearchSource[]> {
  const settings = getResearchSettings();
  const requested = options.provider || settings.default_provider || 'duckduckgo';
  const order = [requested, ...PROVIDER_ORDER.filter(p => p !== requested)];

  let allSources: ResearchSource[] = [];
  for (const provider of order) {
    const sources = await runProvider(provider, query, options);
    if (sources.length) {
      // normalizar ids globales
      allSources = sources.map((s, i) => ({ ...s, id: allSources.length + i + 1 }));
      if (requested !== 'duckduckgo' && allSources.length < (options.limit ?? 5)) {
        continue;
      }
      break;
    }
  }

  // deduplicar por URL
  const seen = new Set<string>();
  const deduped = allSources.filter(s => {
    if (seen.has(s.url)) return false;
    seen.add(s.url);
    return true;
  }).map((s, i) => ({ ...s, id: i + 1 }));

  if (options.draftId) {
    saveResearchQuery(options.draftId, query, requested, deduped);
  }

  return deduped;
}

export async function generateCitedDraft(
  topic: string,
  sources: ResearchSource[],
  options: { tone?: string; maxLength?: number; format?: 'post' | 'article' } = {},
): Promise<CitedDraftResult> {
  const intro = `# ${topic}\n\n`;
  const paragraphs: string[] = [];

  // Resumen con citas
  paragraphs.push(
    `Según diversas fuentes, ${topic.toLowerCase()} es un tema clave para las organizaciones actuales. ` +
    `${sources[0]?.snippet || ''} [citation:1]`
  );

  for (let i = 1; i < sources.length; i++) {
    const s = sources[i];
    paragraphs.push(`${s.snippet} [citation:${i + 1}]`);
  }

  const closing = `\n\n_Este borrador fue generado con fuentes consultadas automáticamente. Revisá cada cita antes de publicar._`;
  let text = intro + paragraphs.join('\n\n') + closing;
  if (options.maxLength && text.length > options.maxLength) {
    text = text.slice(0, options.maxLength).trim() + '…';
  }
  return { text, sources };
}

export interface ResearchSettings {
  default_provider: ResearchOptions['provider'];
  searxng_url: string;
  tavily_api_key: string;
  serpapi_api_key: string;
  firecrawl_api_key: string;
  firecrawl_endpoint: string;
}

export function getResearchSettings(): ResearchSettings {
  return {
    default_provider: (getAppSetting('research_default_provider') as any) || 'duckduckgo',
    searxng_url: getAppSetting('research_searxng_url') || '',
    tavily_api_key: decryptSecret(getAppSetting('research_tavily_api_key')) || '',
    serpapi_api_key: decryptSecret(getAppSetting('research_serpapi_api_key')) || '',
    firecrawl_api_key: decryptSecret(getAppSetting('research_firecrawl_api_key')) || '',
    firecrawl_endpoint: getAppSetting('research_firecrawl_endpoint') || 'https://api.firecrawl.dev/v1',
  };
}

export function setResearchSettings(settings: Partial<ResearchSettings>) {
  if (settings.default_provider !== undefined) setAppSetting('research_default_provider', settings.default_provider);
  if (settings.searxng_url !== undefined) setAppSetting('research_searxng_url', settings.searxng_url);
  if (settings.tavily_api_key !== undefined) setAppSetting('research_tavily_api_key', encryptSecret(settings.tavily_api_key) ?? '');
  if (settings.serpapi_api_key !== undefined) setAppSetting('research_serpapi_api_key', encryptSecret(settings.serpapi_api_key) ?? '');
  if (settings.firecrawl_api_key !== undefined) setAppSetting('research_firecrawl_api_key', encryptSecret(settings.firecrawl_api_key) ?? '');
  if (settings.firecrawl_endpoint !== undefined) setAppSetting('research_firecrawl_endpoint', settings.firecrawl_endpoint);
}

export function saveResearchQuery(draftId: number, query: string, provider: string, results: ResearchSource[]) {
  db.prepare(`
    INSERT INTO research_queries (draft_id, query, provider, results, created_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
  `).run(draftId, query, provider, JSON.stringify(results));
}

export function getResearchQueriesByDraft(draftId: number) {
  const rows = db.prepare('SELECT * FROM research_queries WHERE draft_id = ? ORDER BY created_at DESC').all(draftId) as any[];
  return rows.map(r => ({ ...r, results: safeJsonParse(r.results, []) }));
}

export function saveCitation(draftId: number, source: ResearchSource, format: 'APA' | 'MLA' = 'APA'): Citation {
  const stmt = db.prepare(`
    INSERT INTO citations (draft_id, source_url, title, snippet, format, created_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `);
  const res = stmt.run(draftId, source.url, source.title, source.snippet, format);
  return getCitationById(Number(res.lastInsertRowid))!;
}

export function getCitationById(id: number): Citation | undefined {
  return db.prepare('SELECT * FROM citations WHERE id = ?').get(id) as Citation | undefined;
}

export function getCitationsByDraft(draftId: number): Citation[] {
  return db.prepare('SELECT * FROM citations WHERE draft_id = ? ORDER BY created_at DESC').all(draftId) as Citation[];
}

export function deleteCitation(id: number) {
  db.prepare('DELETE FROM citations WHERE id = ?').run(id);
}

export function formatCitation(source: ResearchSource, format: 'APA' | 'MLA'): string {
  const title = source.title || 'Sin título';
  const url = source.url;
  const today = new Date().toLocaleDateString('es-AR', { year: 'numeric', month: 'short', day: 'numeric' });
  if (format === 'MLA') {
    return `${title}. Web. ${today}. ${url}`;
  }
  // APA simplificado
  return `${title}. (s.f.). Recuperado el ${today}, de ${url}`;
}

function safeJsonParse<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
