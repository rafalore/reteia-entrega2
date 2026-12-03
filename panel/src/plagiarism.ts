/**
 * Plagiarism / originality checker.
 *
 * Estrategia de capas:
 *  1. Similitud local con embeddings + cosine similarity (siempre disponible).
 *  2. Búsqueda web: DuckDuckGo Lite y/o SearxNG self-hosted.
 *  3. Fallback pago: Copyleaks API (cliente paga su propio token).
 */
import { db, getAppSetting, setAppSetting } from './db';
import { generateEmbedding, type EmbeddingResult } from './embeddings';
import { encryptSecret, decryptSecret } from './crypto';
import { assertUrlAllowed, pinnedFetch } from './security';
import { logger } from './logger';

export interface PlagiarismMatch {
  text: string;
  similarity: number;
  source?: string;
  url?: string;
  start: number;
  end: number;
}

export interface PlagiarismSource {
  title?: string;
  url: string;
  snippet?: string;
}

export interface PlagiarismResult {
  score: number;
  matches: PlagiarismMatch[];
  sources: PlagiarismSource[];
  provider: string;
}

export interface PlagiarismOptions {
  draftId?: number;
  provider?: 'local' | 'duckduckgo' | 'searxng' | 'copyleaks';
  corpus?: string[];
  /** habilitar búsqueda web automática después de la similitud local */
  useWebSearch?: boolean;
  /** forzar Copyleaks aunque el score local sea bajo */
  useCopyleaks?: boolean;
}

const SETTINGS_PREFIX = 'plagiarism_';

function chunkText(text: string, maxChars = 300): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if ((current + ' ' + sentence).length > maxChars && current.length > 0) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = current ? current + ' ' + sentence : sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.length ? chunks : [clean];
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return Math.max(0, Math.min(1, dot));
}

async function embedOne(text: string): Promise<number[]> {
  const res: EmbeddingResult = await generateEmbedding(text);
  if (res.success && res.embedding.length) return res.embedding;
  throw new Error(res.error || 'Embedding vacío');
}

async function localSimilarity(text: string, corpus: string[] = []): Promise<PlagiarismResult> {
  const chunks = chunkText(text);
  const chunkEmbeddings: { text: string; embedding: number[]; start: number; end: number }[] = [];
  let offset = 0;
  for (const chunk of chunks) {
    try {
      const embedding = await embedOne(chunk);
      chunkEmbeddings.push({ text: chunk, embedding, start: offset, end: offset + chunk.length });
    } catch (err: any) {
      logger.warn('[plagiarism] No se pudo generar embedding para chunk:', err.message);
    }
    offset += chunk.length + 1;
  }

  const matches: PlagiarismMatch[] = [];

  // 1. Corpus externo
  for (const entry of corpus.filter(Boolean)) {
    try {
      const embedding = await embedOne(entry);
      for (const chunk of chunkEmbeddings) {
        const sim = cosineSimilarity(chunk.embedding, embedding);
        if (sim >= 0.82) {
          matches.push({
            text: chunk.text,
            similarity: sim,
            source: 'corpus',
            url: undefined,
            start: chunk.start,
            end: chunk.end,
          });
        }
      }
    } catch { /* ignore corpus entry */ }
  }

  // 2. Contexto del sitio (RAG)
  try {
    const rows = db.prepare('SELECT content FROM site_context_chunks ORDER BY updated_at DESC LIMIT 200').all() as { content: string }[];
    for (const row of rows) {
      if (!row.content) continue;
      try {
        const embedding = await embedOne(row.content.slice(0, 1200));
        for (const chunk of chunkEmbeddings) {
          const sim = cosineSimilarity(chunk.embedding, embedding);
          if (sim >= 0.85) {
            matches.push({
              text: chunk.text,
              similarity: sim,
              source: 'site_context',
              url: undefined,
              start: chunk.start,
              end: chunk.end,
            });
          }
        }
      } catch { /* ignore chunk */ }
    }
  } catch (err: any) {
    logger.warn('[plagiarism] Error leyendo site_context_chunks:', err.message);
  }

  const score = matches.length ? Math.round(Math.max(...matches.map(m => m.similarity)) * 100) : 0;
  return { score, matches, sources: [], provider: 'local' };
}

async function searchDuckDuckGoLite(query: string): Promise<PlagiarismSource[]> {
  const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query.slice(0, 240))}`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ReteiaBot/1.0)' },
      signal: AbortSignal.timeout(15000),
    });
    const html = await res.text();
    const sources: PlagiarismSource[] = [];
    const resultRows = html.split('<tr>').slice(1);
    for (const row of resultRows.slice(0, 5)) {
      const linkMatch = row.match(/<a[^>]+href="([^"]+)"[^>]*>(.*?)<\/a>/is);
      if (!linkMatch) continue;
      const url = linkMatch[1].replace(/&amp;/g, '&');
      const title = linkMatch[2].replace(/<[^>]+>/g, ' ').trim();
      const snippet = row.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
      if (url.startsWith('http')) sources.push({ title, url, snippet });
    }
    return sources;
  } catch (err: any) {
    logger.warn('[plagiarism] DuckDuckGo Lite error:', err.message);
    return [];
  }
}

async function searchSearxNG(query: string): Promise<PlagiarismSource[]> {
  const settings = getPlagiarismSettings();
  const base = (settings.searxng_url || '').replace(/\/$/, '');
  if (!base) return [];
  const ssrf = await assertUrlAllowed(`${base}/search`);
  if (ssrf) {
    logger.warn('[plagiarism] SearxNG SSRF bloqueado:', ssrf);
    return [];
  }
  try {
    const res = await pinnedFetch(`${base}/search?q=${encodeURIComponent(query.slice(0, 240))}&format=json`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const results = (data.results || []).slice(0, 5);
    return results.map((r: any) => ({
      title: String(r.title || ''),
      url: String(r.url || r.link || ''),
      snippet: String(r.content || r.snippet || '').slice(0, 240),
    })).filter((s: PlagiarismSource) => s.url.startsWith('http'));
  } catch (err: any) {
    logger.warn('[plagiarism] SearxNG error:', err.message);
    return [];
  }
}

async function webSearchFallback(text: string): Promise<{ matches: PlagiarismMatch[]; sources: PlagiarismSource[] }> {
  const settings = getPlagiarismSettings();
  const query = text.slice(0, 320).replace(/\n/g, ' ');
  const sources: PlagiarismSource[] = [];

  if (settings.searxng_url) {
    sources.push(...(await searchSearxNG(query)));
  }
  if (sources.length === 0) {
    sources.push(...(await searchDuckDuckGoLite(query)));
  }

  const matches: PlagiarismMatch[] = [];
  for (const source of sources) {
    try {
      const embedding = await embedOne(source.snippet || source.title || '');
      const chunks = chunkText(text);
      let offset = 0;
      for (const chunk of chunks) {
        const chunkEmbedding = await embedOne(chunk);
        const sim = cosineSimilarity(chunkEmbedding, embedding);
        if (sim >= 0.75) {
          matches.push({
            text: chunk,
            similarity: sim,
            source: source.title,
            url: source.url,
            start: offset,
            end: offset + chunk.length,
          });
        }
        offset += chunk.length + 1;
      }
    } catch { /* ignore source */ }
  }
  return { matches, sources };
}

async function copyleaksCheck(text: string): Promise<PlagiarismResult> {
  const settings = getPlagiarismSettings();
  const apiKey = settings.copyleaks_api_key;
  const endpoint = (settings.copyleaks_endpoint || 'https://api.copyleaks.com/v2').replace(/\/$/, '');
  if (!apiKey) {
    return { score: 0, matches: [], sources: [], provider: 'copyleaks' };
  }
  const ssrf = await assertUrlAllowed(endpoint);
  if (ssrf) {
    return { score: 0, matches: [], sources: [], provider: 'copyleaks' };
  }
  try {
    const res = await pinnedFetch(`${endpoint}/plagiarism-check`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ text: text.slice(0, 8000) }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      const err = await res.text();
      logger.warn('[plagiarism] Copyleaks HTTP error:', res.status, err.slice(0, 200));
      return { score: 0, matches: [], sources: [], provider: 'copyleaks' };
    }
    const data = await res.json();
    const score = Math.max(0, Math.min(100, Number(data.score ?? data.plagiarismScore ?? 0)));
    const matches: PlagiarismMatch[] = (data.matches || data.results || []).map((m: any) => ({
      text: String(m.text || m.fragment || ''),
      similarity: Math.max(0, Math.min(1, Number(m.similarity ?? m.score ?? 0) / 100)),
      source: m.source,
      url: m.url,
      start: Number(m.start ?? 0),
      end: Number(m.end ?? m.start ?? 0),
    }));
    const sources: PlagiarismSource[] = (data.sources || []).map((s: any) => ({
      title: s.title,
      url: String(s.url || ''),
      snippet: s.snippet,
    }));
    return { score, matches, sources, provider: 'copyleaks' };
  } catch (err: any) {
    logger.warn('[plagiarism] Copyleaks error:', err.message);
    return { score: 0, matches: [], sources: [], provider: 'copyleaks' };
  }
}

export async function checkPlagiarism(text: string, options: PlagiarismOptions = {}): Promise<PlagiarismResult> {
  const settings = getPlagiarismSettings();
  const provider = options.provider || 'local';

  // Capa 1: local
  const local = await localSimilarity(text, options.corpus || []);
  if (provider === 'local' && !options.useWebSearch && !options.useCopyleaks) return local;

  // Capa 2: web search
  if (provider === 'duckduckgo' || provider === 'searxng' || options.useWebSearch) {
    const web = await webSearchFallback(text);
    const allMatches = [...local.matches, ...web.matches];
    const allSources = [...web.sources];
    const score = allMatches.length ? Math.round(Math.max(...allMatches.map(m => m.similarity)) * 100) : local.score;
    const providerLabel = provider === 'local' ? 'web' : provider;
    return { score, matches: allMatches, sources: allSources, provider: providerLabel };
  }

  // Capa 3: Copyleaks
  if (provider === 'copyleaks' || options.useCopyleaks) {
    const copyleaks = await copyleaksCheck(text);
    const allMatches = [...local.matches, ...copyleaks.matches];
    const allSources = [...copyleaks.sources];
    const score = Math.max(local.score, copyleaks.score);
    return { score, matches: allMatches, sources: allSources, provider: 'copyleaks' };
  }

  return local;
}

export interface PlagiarismSettings {
  enabled: boolean;
  default_provider: 'local' | 'duckduckgo' | 'searxng' | 'copyleaks';
  searxng_url: string;
  copyleaks_api_key: string;
  copyleaks_endpoint: string;
}

export function getPlagiarismSettings(): PlagiarismSettings {
  return {
    enabled: getAppSetting('plagiarism_enabled') === 'true',
    default_provider: (getAppSetting('plagiarism_default_provider') as any) || 'local',
    searxng_url: getAppSetting('plagiarism_searxng_url') || '',
    copyleaks_api_key: decryptSecret(getAppSetting('plagiarism_copyleaks_api_key')) || '',
    copyleaks_endpoint: getAppSetting('plagiarism_copyleaks_endpoint') || 'https://api.copyleaks.com/v2',
  };
}

export function setPlagiarismSettings(settings: Partial<PlagiarismSettings>) {
  if (settings.enabled !== undefined) setAppSetting('plagiarism_enabled', settings.enabled ? 'true' : 'false');
  if (settings.default_provider !== undefined) setAppSetting('plagiarism_default_provider', settings.default_provider);
  if (settings.searxng_url !== undefined) setAppSetting('plagiarism_searxng_url', settings.searxng_url);
  if (settings.copyleaks_api_key !== undefined) setAppSetting('plagiarism_copyleaks_api_key', encryptSecret(settings.copyleaks_api_key) ?? '');
  if (settings.copyleaks_endpoint !== undefined) setAppSetting('plagiarism_copyleaks_endpoint', settings.copyleaks_endpoint);
}

export interface PlagiarismCheckRow {
  id: number;
  draft_id: number | null;
  score: number;
  matches: PlagiarismMatch[];
  sources: PlagiarismSource[];
  provider: string;
  created_at: string;
}

export function savePlagiarismCheck(draftId: number | null, result: PlagiarismResult): PlagiarismCheckRow {
  const stmt = db.prepare(`
    INSERT INTO plagiarism_checks (draft_id, score, matches, sources, provider, created_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `);
  const res = stmt.run(
    draftId ?? null,
    result.score,
    JSON.stringify(result.matches),
    JSON.stringify(result.sources),
    result.provider,
  );
  return getPlagiarismCheckById(Number(res.lastInsertRowid))!;
}

export function getPlagiarismCheckById(id: number): PlagiarismCheckRow | undefined {
  const row = db.prepare('SELECT * FROM plagiarism_checks WHERE id = ?').get(id) as any;
  if (!row) return undefined;
  return parsePlagiarismRow(row);
}

export function getPlagiarismChecksByDraft(draftId: number): PlagiarismCheckRow[] {
  const rows = db.prepare('SELECT * FROM plagiarism_checks WHERE draft_id = ? ORDER BY created_at DESC').all(draftId) as any[];
  return rows.map(parsePlagiarismRow);
}

function parsePlagiarismRow(row: any): PlagiarismCheckRow {
  return {
    ...row,
    matches: safeJsonParse(row.matches, []),
    sources: safeJsonParse(row.sources, []),
  };
}

function safeJsonParse<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
