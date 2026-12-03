/**
 * @file embeddings.ts
 * @brief Text embeddings for the RAG pipeline.
 *
 * @description
 * Configurable embedding provider: Ollama (`/api/embed`) as the default
 * local option, OpenAI-compatible `/embeddings` as the alternative for API
 * providers that expose embeddings. Vectors are L2-normalized for cosine
 * similarity. When everything fails a deterministic keyword-hash fallback
 * keeps retrieval operational (same degraded-mode pattern as the panel).
 *
 * Related files:
 *   - `config.ts`: `ASSISTANT_EMBED_*` settings.
 *   - `indexer.ts`: embeds chunks at indexing time and the query at search time.
 */

import { config } from './config';

export interface EmbeddingResult {
  success: boolean;
  embedding: number[];
  provider: string;
  degraded?: boolean;
  error?: string;
}

function normalizeVector(vec: number[]): number[] {
  // L2-normalize so cosine similarity is bounded to [-1, 1].
  const magnitude = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  if (magnitude === 0) return vec;
  return vec.map((v) => v / magnitude);
}

async function embedWithOllamaOnce(text: string): Promise<EmbeddingResult> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.embedApiKey) headers['Authorization'] = `Bearer ${config.embedApiKey}`;
    // Model cold-load on the ollama router takes 5-6s; never time out below that.
    const response = await fetch(`${config.embedEndpoint}/api/embed`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: config.embedModel, input: text }),
      signal: AbortSignal.timeout(Math.max(config.embedTimeoutMs, 20000)),
    });
    if (!response.ok) {
      const err = await response.text();
      return { success: false, embedding: [], provider: 'ollama', error: `Ollama embed HTTP ${response.status}: ${err.slice(0, 200)}` };
    }
    const data: any = await response.json();
    const embedding = Array.isArray(data.embeddings) && data.embeddings.length > 0 ? data.embeddings[0] : data.embedding;
    if (!Array.isArray(embedding) || embedding.length === 0) {
      return { success: false, embedding: [], provider: 'ollama', error: 'Ollama devolvió embedding vacío' };
    }
    return { success: true, embedding: normalizeVector(embedding), provider: 'ollama' };
  } catch (err: any) {
    return { success: false, embedding: [], provider: 'ollama', error: err.message };
  }
}

function isRateLimited(result: EmbeddingResult): boolean {
  return !result.success && /HTTP 429|429 Too Many/.test(result.error || '');
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function embedWithOllama(text: string): Promise<EmbeddingResult> {
  // Shared router rate limits are consumed by live chat traffic too, so 429s
  // are expected under load: back off generously instead of giving up fast.
  const backoffMs = [0, 5000, 15000, 30000, 60000];
  let last: EmbeddingResult | null = null;
  for (const wait of backoffMs) {
    if (wait > 0) await sleep(wait);
    const attempt = await embedWithOllamaOnce(text);
    if (attempt.success) return attempt;
    last = attempt;
    if (!isRateLimited(attempt)) break; // hard error: one more loop won't fix it
  }
  return last!;
}

async function embedWithOpenAiCompatible(text: string): Promise<EmbeddingResult> {
  if (!config.embedApiKey) return { success: false, embedding: [], provider: 'openai_compatible', error: 'API key no configurada' };
  try {
    const response = await fetch(`${config.embedEndpoint}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.embedApiKey}`,
      },
      body: JSON.stringify({ model: config.embedModel, input: text }),
      signal: AbortSignal.timeout(Math.max(config.embedTimeoutMs, 20000)),
    });
    if (!response.ok) {
      const err = await response.text();
      return { success: false, embedding: [], provider: 'openai_compatible', error: `HTTP ${response.status}: ${err.slice(0, 200)}` };
    }
    const data: any = await response.json();
    const embedding = data.data?.[0]?.embedding;
    if (!Array.isArray(embedding) || embedding.length === 0) {
      return { success: false, embedding: [], provider: 'openai_compatible', error: 'Embedding vacío' };
    }
    return { success: true, embedding: normalizeVector(embedding), provider: 'openai_compatible' };
  } catch (err: any) {
    return { success: false, embedding: [], provider: 'openai_compatible', error: err.message };
  }
}

/** Deterministic sparse fallback so RAG stays functional when providers are down. */
function keywordHashEmbedding(text: string): EmbeddingResult {
  const dim = 384;
  const vec = new Array(dim).fill(0);
  const words = text.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  for (const word of words) {
    let hash = 0;
    for (let i = 0; i < word.length; i++) {
      hash = ((hash << 5) - hash) + word.charCodeAt(i);
      hash |= 0;
    }
    const idx = Math.abs(hash) % dim;
    vec[idx] += 1;
  }
  return { success: true, embedding: normalizeVector(vec), provider: 'keyword-fallback', degraded: true };
}

type EmbedFn = (text: string) => Promise<EmbeddingResult>;

const defaultEmbed: EmbedFn = async (text) => {
  const primary = config.embedProvider === 'ollama' ? await embedWithOllama(text) : await embedWithOpenAiCompatible(text);
  if (primary.success) return primary;
  // Cross-fallback between provider families before the hash fallback.
  const secondary = config.embedProvider === 'ollama' ? await embedWithOpenAiCompatible(text) : await embedWithOllama(text);
  if (secondary.success) return secondary;
  const fallback = keywordHashEmbedding(text);
  return { ...fallback, error: `primary(${primary.provider}): ${primary.error}; secondary(${secondary.provider}): ${secondary.error}` };
};

let embedFn: EmbedFn = defaultEmbed;

/**
 * __setEmbedFnForTest - Swap the embedding function (tests only).
 * @param fn - Function to inject, or omit to restore the default.
 */
export function __setEmbedFnForTest(fn?: EmbedFn): void {
  embedFn = fn || defaultEmbed;
}

/**
 * embedText - Produce a normalized embedding vector for a text string.
 * Never rejects: degrades to the keyword-hash fallback.
 */
export async function embedText(text: string): Promise<EmbeddingResult> {
  try {
    return await embedFn(text);
  } catch {
    return keywordHashEmbedding(text);
  }
}
