/**
 * rag-hybrid.ts - Búsqueda híbrida de contexto del sitio (patrón Clase 2).
 *
 * Combina tres señales de ranking sobre los mismos chunks candidatos:
 *   1. Vectorial: similitud coseno contra el embedding de la query (mismo
 *      contrato de espacio que rag.ts — se compara SOLO contra vectores del
 *      mismo fingerprint de modelo, jamás cruzado).
 *   2. BM25: ranking clásico por términos (tokenización en minúscula).
 *   3. Keyword exacto: solo cuando el espacio efectivo es el fallback
 *      keyword-hash (sin provider real), como tercera señal lexical.
 *
 * Las señales se fusionan con Reciprocal Rank Fusion (RRF), que depende solo
 * de las POSICIONES (no de la escala de los scores), y un re-ranqueo opcional
 * con LLM recorta el top-10 a top-3. El re-rank es fail-open (cualquier falla
 * deja el orden RRF intacto); el resto del pipeline es fail-closed (sin
 * candidatos comparables no se devuelve nada y el caller cae a su fallback).
 *
 * Todo queda detrás del feature flag `rag_hybrid` (default OFF, opt-in
 * estricto: solo un override explicito enabled=1 lo prende).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { db, getFeatureOverride } from './db';
import { generateEmbedding, generateEmbeddingPinned, dominantEmbeddingModel } from './embeddings';
import { KEYWORD_FALLBACK_MODEL } from './embedding-core';
import { generateContent } from './llm';
import { logger } from './logger';

/**
 * HybridCandidate - A site context chunk scored by the hybrid pipeline.
 */
export interface HybridCandidate {
  /** Stable id shared across rankings: `${source}#${chunkIndex}`. */
  key: string;
  source: string;
  chunkIndex: number;
  content: string;
  /** Cosine similarity of the query embedding (0 when not applicable). */
  similarity: number;
  /** RRF fused score (set by hybridRetrieve). */
  rrfScore?: number;
}

/**
 * RankingEntry - One ranked item: array POSITION is the rank (0 = best).
 * `score` is informational; RRF only uses positions.
 */
export interface RankingEntry {
  key: string;
  score: number;
}

/** chunkKey - Stable candidate id shared by every ranking signal. */
function chunkKey(source: string, chunkIndex: number): string {
  return `${source}#${chunkIndex}`;
}

// Tokenización Unicode (letras/números de cualquier idioma, minúscula).
const TOKEN_RE = /[^\p{L}\p{N}]+/u;

/**
 * tokenize - Split text into lowercase word tokens (Unicode-aware).
 */
export function tokenize(text: string): string[] {
  return text.toLowerCase().split(TOKEN_RE).filter(Boolean);
}

/**
 * cosineSimilarity - Cosine between two vectors (0 on dim mismatch / zero).
 */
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
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * bm25Search - Classic BM25 ranking over candidate chunks.
 *
 * @param query - Query text (tokenized in lowercase).
 * @param chunks - Candidate chunks (only `key` and `content` are used).
 * @param opts - BM25 saturation (k1) and length normalization (b) params.
 * @returns Entries with score > 0, sorted best-first. Array position = rank.
 */
export function bm25Search(
  query: string,
  chunks: Array<{ key: string; content: string }>,
  { k1 = 1.2, b = 0.75 }: { k1?: number; b?: number } = {}
): RankingEntry[] {
  const queryTerms = [...new Set(tokenize(query))];
  if (!queryTerms.length || !chunks.length) return [];

  const docs = chunks.map(c => tokenize(c.content));
  const docLen = docs.map(tokens => tokens.length);
  const avgLen = docLen.reduce((sum, n) => sum + n, 0) / docs.length || 1;

  // Document frequency: in how many chunks does each term appear.
  const df = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const tokens of docs) {
      if (tokens.includes(term)) count++;
    }
    df.set(term, count);
  }

  const n = docs.length;
  const out: RankingEntry[] = [];
  for (let i = 0; i < n; i++) {
    const freq = new Map<string, number>();
    for (const token of docs[i]) {
      if (queryTerms.includes(token)) freq.set(token, (freq.get(token) ?? 0) + 1);
    }
    let score = 0;
    for (const term of queryTerms) {
      const f = freq.get(term) ?? 0;
      if (f === 0) continue;
      const dfi = df.get(term) ?? 0;
      // BM25+ idf: always positive, stable with small corpora.
      const idf = Math.log(1 + (n - dfi + 0.5) / (dfi + 0.5));
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * (docLen[i] / avgLen)));
    }
    if (score > 0) out.push({ key: chunks[i].key, score });
  }
  return out.sort((a, b2) => b2.score - a.score);
}

/**
 * keywordOverlapRanking - Exact-term overlap ranking (keyword signal).
 *
 * Used as the third fused ranking when the effective embedding space is the
 * deterministic keyword-hash fallback (no real provider): the cosine signal
 * is already lexical, and exact-match emphasis adds a second lexical view.
 * Score = number of DISTINCT query terms present in the chunk.
 */
export function keywordOverlapRanking(
  query: string,
  chunks: Array<{ key: string; content: string }>
): RankingEntry[] {
  const queryTerms = new Set(tokenize(query));
  if (!queryTerms.size) return [];
  const out: RankingEntry[] = [];
  for (const chunk of chunks) {
    const tokens = new Set(tokenize(chunk.content));
    let hits = 0;
    for (const term of queryTerms) {
      if (tokens.has(term)) hits++;
    }
    if (hits > 0) out.push({ key: chunk.key, score: hits });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * rrfFuse - Reciprocal Rank Fusion of multiple rankings.
 *
 * RRF(id) = sum over rankings of 1/(k + rank_position). Depends only on
 * ranks, never on the score scale of each source, so a BM25 score of 42 and
 * a cosine of 0.9 pesan igual en su posición.
 *
 * @param rankings - Rankings (arrays where position 0 is the best entry).
 * @param k - RRF damping constant (60 is the literature default).
 * @returns Fused entries sorted by RRF score desc. Array position = rank.
 */
export function rrfFuse(rankings: RankingEntry[][], k = 60): RankingEntry[] {
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    if (!ranking) continue;
    for (let rank = 0; rank < ranking.length; rank++) {
      const entry = ranking[rank];
      if (!entry) continue;
      scores.set(entry.key, (scores.get(entry.key) ?? 0) + 1 / (k + rank + 1));
    }
  }
  return [...scores.entries()]
    .map(([key, score]) => ({ key, score }))
    .sort((a, b) => b.score - a.score);
}

/**
 * isHybridSearchEnabled - Feature flag `rag_hybrid` (default OFF).
 *
 * Opt-in estricto con la misma semántica que `agentic_runtime`: solo un
 * override local explicito `enabled = 1` prende la búsqueda híbrida; sin
 * fila o con enabled=0 queda apagada (fail-closed).
 */
export function isHybridSearchEnabled(): boolean {
  return getFeatureOverride('rag_hybrid') === true;
}

/**
 * hybridRetrieve - Retrieve the topK most relevant site context chunks.
 *
 * Candidate pool: top N = max(topK*5, topK) chunks by vectorial similarity
 * (same 0.15 floor and same-space contract as the classic search). BM25 runs
 * over that SAME pool, both rankings fuse with RRF, and the keyword exact
 * ranking joins as a third signal when the effective space is the
 * keyword-hash fallback. Returns [] when nothing comparable exists
 * (fail-closed; callers fall back to their legacy path).
 *
 * @param query - User or agent query.
 * @param topK - Maximum number of chunks to return.
 * @returns TopK candidates ordered by fused RRF score.
 */
export async function hybridRetrieve(query: string, topK = 5): Promise<HybridCandidate[]> {
  const rows = db.prepare('SELECT source, chunk_index, content, embedding, model FROM site_context_chunks').all() as any[];
  if (!rows.length) return [];

  // Same pinned-space contract as rag.ts: the query embeds in the DOMINANT
  // stored space and is compared ONLY against rows of the RETURNED
  // fingerprint, never across spaces.
  const target = dominantEmbeddingModel(rows.map(r => r.model));
  const embed = target ? await generateEmbeddingPinned(target, query) : await generateEmbedding(query);
  if (!embed.success) return [];
  const sameSpace = rows.filter(r => (r.model ?? null) === (embed.model ?? null));
  if (!sameSpace.length) return [];

  let scored: HybridCandidate[];
  try {
    scored = sameSpace.map(row => ({
      key: chunkKey(row.source, row.chunk_index),
      source: row.source,
      chunkIndex: row.chunk_index,
      content: row.content,
      similarity: cosineSimilarity(embed.embedding, JSON.parse(row.embedding)),
    }));
  } catch {
    // Malformed stored embedding: fail-closed, no partial ranking.
    return [];
  }

  const vectorial = scored.filter(r => r.similarity > 0.15).sort((a, b) => b.similarity - a.similarity);
  const poolSize = Math.max(topK * 5, topK);
  const pool = vectorial.slice(0, poolSize);
  if (!pool.length) return [];

  const rankings: RankingEntry[][] = [
    pool.map(c => ({ key: c.key, score: c.similarity })),
    bm25Search(query, pool),
  ];
  if (embed.model === KEYWORD_FALLBACK_MODEL) {
    rankings.push(keywordOverlapRanking(query, pool));
  }

  const fused = rrfFuse(rankings);
  const byKey = new Map(pool.map(c => [c.key, c]));
  const out: HybridCandidate[] = [];
  for (const entry of fused) {
    const candidate = byKey.get(entry.key);
    if (!candidate) continue;
    out.push({ ...candidate, rrfScore: entry.score });
    if (out.length >= topK) break;
  }
  return out;
}

/**
 * rerankWithLLM - Optional LLM re-ranking of the RRF top-10 down to top-3.
 *
 * Sends the query plus the numbered candidates to the configured LLM and
 * parses the chosen indices. FAIL-OPEN by design: any error, missing
 * provider, empty or unparsable answer returns the input order untouched.
 *
 * @param query - Original query.
 * @param candidates - RRF-ordered candidates (only the first 10 are considered).
 * @param opts - Pool size considered (default 10) and cut size (default 3).
 * @returns Reordered top-N (LLM answer) or the input array unchanged on failure.
 */
export async function rerankWithLLM(
  query: string,
  candidates: HybridCandidate[],
  { pool = 10, take = 3 }: { pool?: number; take?: number } = {}
): Promise<HybridCandidate[]> {
  const top = candidates.slice(0, pool);
  if (!top.length) return candidates;
  try {
    const numbered = top
      .map((c, i) => `${i + 1}. [${c.source}] ${c.content.slice(0, 300)}`)
      .join('\n\n');
    const res = await generateContent({
      system: 'Sos un re-ranqueador de resultados de búsqueda. Respondés únicamente con números separados por comas, sin ninguna otra palabra.',
      prompt: [
        `Query del usuario: "${query}"`,
        '',
        'Candidatos (numerados):',
        numbered,
        '',
        `Elegí los ${take} candidatos más relevantes para la query, del más relevante al menos relevante.`,
        'Respondé SOLO con los números separados por comas. Ejemplo de formato: 2,5,1',
      ].join('\n'),
      temperature: 0,
      maxTokens: 64,
    });
    if (!res.success || !res.text) return candidates;
    const picked: number[] = [];
    for (const match of res.text.matchAll(/\d+/g)) {
      const idx = parseInt(match[0], 10);
      if (idx >= 1 && idx <= top.length && !picked.includes(idx)) picked.push(idx);
      if (picked.length >= take) break;
    }
    if (!picked.length) return candidates;
    return picked.map(i => top[i - 1]);
  } catch (err: any) {
    logger.warn(`[rag-hybrid] re-rank falló, se mantiene el orden RRF: ${err?.message || err}`);
    return candidates;
  }
}
