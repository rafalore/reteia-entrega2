/**
 * embedding-core.ts - Núcleo puro del espacio de embeddings.
 *
 * Funciones determinísticas y libres de I/O del pipeline de embeddings:
 * fingerprint del espacio, elección del espacio dominante, normalización
 * (norma 1) y el fallback keyword-hash. Viven en su propio módulo (sin
 * dependencias a db/config) para que los tests los ejerciten contra la
 * implementación real sin pelearse con los mock.module process-globales de la
 * suite (docs-chat.test.ts, memory-security.test.ts, etc.).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/**
 * EmbeddingResult - Outcome of a single embedding request.
 *
 * `model` is a fingerprint of the embedding space ("ollama:bge-m3",
 * "openrouter:text-embedding-3-small", "keyword-fallback:v1"). Vectors from
 * DIFFERENT fingerprints are NOT comparable (different spaces and/or dims):
 * cosine across spaces is garbage. Consumers must store the fingerprint
 * alongside every persisted vector and pin query embeddings to the same
 * space (see generateEmbeddingPinned / dominantEmbeddingModel in embeddings.ts).
 */
export interface EmbeddingResult {
  success: boolean;
  embedding: number[];
  error?: string;
  provider: string;
  model: string;
}

/**
 * EMBEDDING_MODEL_META_KEY - Metadata key used to persist the embedding space
 * fingerprint next to stored vectors (memory_vectors.metadata JSON).
 */
export const EMBEDDING_MODEL_META_KEY = 'embedding_model';

/** KEYWORD_FALLBACK_MODEL - Fingerprint of the deterministic local fallback. */
export const KEYWORD_FALLBACK_MODEL = 'keyword-fallback:v1';

/**
 * dominantEmbeddingModel - Pick the embedding space a query should use.
 *
 * Given the fingerprints stored alongside persisted vectors, returns the most
 * frequent non-null one (the "dominant space"), or null when nothing is
 * fingerprinted (all-legacy corpus). Callers then pin the query embedding to
 * that space so write-time and query-time never mix providers.
 */
export function dominantEmbeddingModel(models: Array<string | null | undefined>): string | null {
  const counts = new Map<string, number>();
  for (const m of models) {
    if (!m) continue;
    counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [model, count] of counts) {
    if (count > bestCount) { best = model; bestCount = count; }
  }
  return best;
}

export function normalizeVector(vec: number[]): number[] {
  // Norma 1 (L1): el vector queda con suma de |componentes| = 1. La similaridad
  // coseno es invariante al escalado positivo de cada vector, asi que L1 vs L2
  // no cambia el ranking; se usa L1 por convencion del proyecto (pedido
  // explicito de normalizacion norma-1 para todos los embeddings).
  const l1 = vec.reduce((sum, v) => sum + Math.abs(v), 0);
  if (l1 === 0) return vec;
  return vec.map(v => v / l1);
}

/**
 * keywordHashEmbedding - Deterministic local fallback embedding.
 *
 * Sparse 384-dimensional word-hash vector; no network, no provider. It is the
 * LAST resort space: every consumer can always embed, and the fingerprint
 * KEYWORD_FALLBACK_MODEL marks vectors that must never be compared against
 * provider embeddings.
 */
export function keywordHashEmbedding(text: string): EmbeddingResult {
  const dim = 384;
  const vec = new Array(dim).fill(0);
  const words = text.toLowerCase().split(/\W+/).filter(w => w.length > 3);
  for (const word of words) {
    let hash = 0;
    for (let i = 0; i < word.length; i++) {
      hash = ((hash << 5) - hash) + word.charCodeAt(i);
      hash |= 0;
    }
    const idx = Math.abs(hash) % dim;
    vec[idx] += 1;
  }
  return { success: true, embedding: normalizeVector(vec), provider: 'keyword-fallback', model: KEYWORD_FALLBACK_MODEL };
}
