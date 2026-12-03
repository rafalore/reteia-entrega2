/**
 * rag.ts - Site context management and semantic search for the RAG pipeline.
 *
 * Fetches public pages, chunks them, persists raw text and vector embeddings in
 * SQLite, and exposes keyword/semantic search used by LLM generation tasks.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { db } from './db';
import { fetchUrlText } from './scraper';
import { generateEmbedding, generateEmbeddingPinned, dominantEmbeddingModel } from './embeddings';
import { config } from './config';
import { getBrand } from './brand';
import { logger } from './logger';
import { isHybridSearchEnabled, hybridRetrieve, rerankWithLLM, type HybridCandidate } from './rag-hybrid';

/**
 * SiteContextChunk - A raw page stored for retrieval-augmented generation.
 */
export interface SiteContextChunk {
  id: number;
  source: string;
  title: string;
  content: string;
  updated_at: string;
}

/**
 * SemanticChunk - A vectorized text chunk used for similarity search.
 */
export interface SemanticChunk {
  id: number;
  source: string;
  chunk_index: number;
  content: string;
  embedding: number[];
  updated_at: string;
}

function getDefaultPages(): string[] {
  // Honor an explicit environment override before deriving defaults from brand config.
  if (process.env.RAG_DEFAULT_PAGES) {
    try {
      const parsed = JSON.parse(process.env.RAG_DEFAULT_PAGES);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      // Log malformed config but continue with brand-derived defaults.
      logger.warn('[rag] RAG_DEFAULT_PAGES no es un JSON array válido');
    }
  }
  const brand = getBrand();
  const base = brand.website_url || config.panelUrl;
  if (!base) return [];
  const root = base.replace(/\/$/, '');
  return [`${root}/`, `${root}/servicios/`, `${root}/nosotros/`, `${root}/blog/`];
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  // Guard against zero vectors to avoid NaN results.
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function chunkText(text: string, maxChars = 1200): string[] {
  // Split on blank lines and concatenate paragraphs until the chunk size limit is reached.
  const paragraphs = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  for (const p of paragraphs) {
    if (current.length + p.length > maxChars && current.length > 0) {
      chunks.push(current.trim());
      current = '';
    }
    current += '\n\n' + p;
  }
  if (current.trim()) chunks.push(current.trim());
  // Return at least one chunk, even for oversized single paragraphs.
  return chunks.length ? chunks : [text.slice(0, maxChars)];
}

/**
 * getSiteContext - Retrieve the most recent raw site context as a single string.
 *
 * Concatenates pages from `site_context` until `maxChars` is reached. Useful as a
 * fast full-text fallback when semantic search is unavailable.
 *
 * @param maxChars - Maximum length of the returned context string.
 * @returns Formatted page context, trimmed and capped by length.
 */
export function getSiteContext(maxChars = 8000): string {
  const rows = db.prepare('SELECT source, title, content FROM site_context ORDER BY updated_at DESC').all() as SiteContextChunk[];
  let out = '';
  for (const row of rows) {
    const header = `PÁGINA ${row.title || row.source} (${row.source}):`;
    const chunk = `${header}\n${row.content}\n\n`;
    // Enforce the caller's context budget.
    if (out.length + chunk.length > maxChars) break;
    out += chunk;
  }
  return out.trim();
}

/**
 * saveSiteContext - Insert or update a raw page in the site context table.
 *
 * Uses an `ON CONFLICT(source)` upsert so the same URL can be refreshed without
 * creating duplicate rows.
 *
 * @param source - Canonical URL of the page.
 * @param title - Page title used as a header in generated context.
 * @param content - Raw text content of the page.
 */
export function saveSiteContext(source: string, title: string, content: string) {
  // SQLite upsert: update title, content and timestamp when the source already exists.
  db.prepare(`
    INSERT INTO site_context (source, title, content, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(source) DO UPDATE SET
      title = excluded.title,
      content = excluded.content,
      updated_at = CURRENT_TIMESTAMP
  `).run(source, title, content);
}

/**
 * clearSiteContext - Remove every row from the raw site context table.
 */
export function clearSiteContext() {
  // Truncate the raw context table before a refresh.
  db.prepare('DELETE FROM site_context').run();
}

/**
 * clearSemanticChunks - Remove vector chunks, optionally scoped to one source.
 *
 * @param source - Optional page URL; when provided, only chunks for that source
 *   are deleted. When omitted, the entire chunk table is truncated.
 */
export function clearSemanticChunks(source?: string) {
  if (source) {
    db.prepare('DELETE FROM site_context_chunks WHERE source = ?').run(source);
  } else {
    db.prepare('DELETE FROM site_context_chunks').run();
  }
}

// Build vector chunks for a page, skipping any chunk whose embedding request fails.
async function buildSemanticChunks(_source: string, title: string, content: string): Promise<{ chunk_index: number; content: string; embedding: number[]; model: string }[]> {
  const chunks = chunkText(`${title}\n${content}`, 1200);
  const out: { chunk_index: number; content: string; embedding: number[]; model: string }[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const embed = await generateEmbedding(chunks[i]);
    if (embed.success) {
      out.push({ chunk_index: i, content: chunks[i], embedding: embed.embedding, model: embed.model });
    }
  }
  return out;
}

/**
 * refreshSiteContext - Re-fetch configured pages and rebuild RAG storage.
 *
 * Clears existing raw context and semantic chunks, fetches every page in
 * parallel, persists the raw text, then embeds and stores chunks. Returns a
 * summary of successes, failures, and the total number of chunks indexed.
 *
 * @param pages - List of absolute URLs to crawl; defaults to brand-derived pages.
 * @returns Summary object with success count, errors, and chunk count.
 */
export async function refreshSiteContext(pages: string[] = getDefaultPages()): Promise<{ success: number; errors: string[]; chunks: number }> {
  // Clear previous raw context and embeddings so the index is consistent.
  clearSiteContext();
  clearSemanticChunks();
  const errors: string[] = [];
  let success = 0;
  let totalChunks = 0;

  // Fetch all pages concurrently to reduce refresh latency.
  const results = await Promise.all(pages.map(fetchUrlText));
  for (const r of results) {
    if (r.error || !r.text) {
      errors.push(`${r.url}: ${r.error || 'sin contenido'}`);
    } else {
      // Persist raw text before building embeddings.
      saveSiteContext(r.url, r.title || '', r.text);
      const chunks = await buildSemanticChunks(r.url, r.title || '', r.text);
      for (const c of chunks) {
        // Store embedding as JSON because SQLite has no native vector type.
        // `model` guarda el fingerprint del espacio (proveedor:modelo) para que
        // searchSiteContext pinchar la query al mismo espacio y nunca mezcle
        // vectores de distintos providers (fallback de LLM).
        db.prepare(`
          INSERT INTO site_context_chunks (source, chunk_index, content, embedding, model)
          VALUES (?, ?, ?, ?, ?)
        `).run(r.url, c.chunk_index, c.content, JSON.stringify(c.embedding), c.model);
        totalChunks++;
      }
      success++;
    }
  }

  return { success, errors, chunks: totalChunks };
}

/**
 * hybridSearchSiteContext - CW-196: búsqueda híbrida (BM25 + vectorial + RRF
 * + re-rank con LLM) activada por el flag `rag_hybrid`. El re-rank es
 * fail-open: si el LLM falla, se mantiene el orden RRF.
 *
 * @param query - User or agent query to match against indexed content.
 * @param topK - Maximum number of chunks to return.
 * @param maxChars - Maximum length of the returned context string.
 * @returns Relevant context text with the same `[source]` formatting as the
 *   classic search, or '' when the hybrid pipeline found nothing (the caller
 *   then falls back to the legacy path).
 */
async function hybridSearchSiteContext(query: string, topK: number, maxChars: number): Promise<string> {
  const retrieved = await hybridRetrieve(query, topK);
  if (!retrieved.length) return '';
  const ranked: HybridCandidate[] = await rerankWithLLM(query, retrieved);
  let out = '';
  for (const r of ranked) {
    const chunk = `[${r.source}]\n${r.content}\n\n`;
    if (out.length + chunk.length > maxChars) break;
    out += chunk;
  }
  return out.trim();
}

/**
 * searchSiteContext - Find relevant site context for a query.
 *
 * Attempts semantic similarity search over embedded chunks; if that fails or
 * returns nothing, falls back to the most recent raw site context.
 *
 * @param query - User or agent query to match against indexed content.
 * @param topK - Maximum number of chunks to return.
 * @param maxChars - Maximum length of the returned context string.
 * @returns Relevant context text, either semantic or full-text fallback.
 */
export async function searchSiteContext(query: string, topK = 5, maxChars = 4000): Promise<string> {
  // CW-196: con el flag rag_hybrid ON, la búsqueda pasa por el pipeline
  // híbrido (BM25 + vectorial + RRF + re-rank). OFF (default) = comportamiento
  // actual sin tocar (post-CW-192: búsqueda semántica pineada al espacio
  // dominante; los chunks indexados antes de CW-192 sin fingerprint quedan
  // fuera hasta el próximo refresh del contexto). Conviene reindexar con
  // "Actualizar contexto RAG" antes de probar la búsqueda híbrida.
  if (isHybridSearchEnabled()) {
    const hybrid = await hybridSearchSiteContext(query, topK, maxChars);
    if (hybrid) return hybrid;
  }

  const rows = db.prepare('SELECT source, chunk_index, content, embedding, model FROM site_context_chunks').all() as any[];
  // El espacio dominante es el modelo con más chunks indexados. La query se
  // embeddea con ESE provider/modelo exacto para que el coseno compare vectores
  // del mismo espacio (el fallback de LLM puede cambiar provider entre corridas).
  const target = dominantEmbeddingModel(rows.map(r => r.model));
  const embed = target ? await generateEmbeddingPinned(target, query) : await generateEmbedding(query);
  // Si el provider pineado falló, generateEmbeddingPinned degrada a keyword con
  // OTRO fingerprint: se compara solo contra filas cuyo model coincida con el
  // REAL devuelto, nunca contra el target. Los legacy (model NULL) solo entran
  // si el embed no trajo fingerprint, lo que hoy no ocurre: quedan fuera hasta
  // el próximo refresh (reindexado) porque su espacio es desconocido.
  const sameSpace = rows.filter(r => (r.model ?? null) === (embed.model ?? null));
  if (embed.success && sameSpace.length) {
    const scored = sameSpace
      .map(row => ({
        source: row.source,
        content: row.content,
        // Embeddings are stored as JSON arrays in SQLite.
        similarity: cosineSimilarity(embed.embedding, JSON.parse(row.embedding)),
      }))
      // Drop low-similarity noise.
      .filter(r => r.similarity > 0.15)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, topK);

    if (scored.length) {
      let out = '';
      for (const r of scored) {
        const chunk = `[${r.source}]\n${r.content}\n\n`;
        if (out.length + chunk.length > maxChars) break;
        out += chunk;
      }
      return out.trim();
    }
  }

  // Fallback to full-text / recent context when semantic search is empty or unavailable.
  return getSiteContext(maxChars);
}
