import { assertAgentEnabled } from './agent-killswitch';
/**
 * embeddings.ts - Text embedding generation for vector memory.
 *
 * Wraps Ollama and OpenAI-compatible embedding endpoints, normalizes vectors,
 * and provides a deterministic keyword-hash fallback when no provider is
 * available. Used by the RAG search pipeline to score chunk relevance.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { config } from './config';
import { getActiveLlmConfigs } from './db';
import {
  EMBEDDING_MODEL_META_KEY,
  KEYWORD_FALLBACK_MODEL,
  dominantEmbeddingModel,
  keywordHashEmbedding,
  normalizeVector,
  type EmbeddingResult,
} from './embedding-core';

export {
  EMBEDDING_MODEL_META_KEY,
  KEYWORD_FALLBACK_MODEL,
  dominantEmbeddingModel,
  keywordHashEmbedding,
};
export type { EmbeddingResult };

async function embedWithOllama(text: string, model: string, url: string, apiKey?: string): Promise<EmbeddingResult> {
  const fp = `ollama:${model}`;
  try {
    // Normalize the base URL and add an Authorization header when an API key is present.
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    // AbortSignal.timeout: un Ollama lento o caído no debe colgar la ruta
    // (bug CW-95 H2); al abortar, se cae al catch y se prueba el siguiente
    // provider o el fallback keyword-hash. 3000ms (no 8000): el budget del
    // test E2E es 5000ms y el fallback keyword-hash debe alcanzar a correr.
    const response = await fetch(`${url.replace(/\/$/, '')}/api/embed`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, input: text }),
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      const err = await response.text();
      return { success: false, embedding: [], error: `Ollama embed HTTP ${response.status}: ${err}`, provider: 'ollama', model: fp };
    }
    const data = await response.json();
    // Ollama may return either an `embeddings` array or a single `embedding` field.
    const embedding = Array.isArray(data.embeddings) && data.embeddings.length > 0 ? data.embeddings[0] : data.embedding;
    if (!Array.isArray(embedding) || embedding.length === 0) {
      return { success: false, embedding: [], error: 'Ollama devolvió embedding vacío', provider: 'ollama', model: fp };
    }
    return { success: true, embedding: normalizeVector(embedding), provider: 'ollama', model: fp };
  } catch (err: any) {
    return { success: false, embedding: [], error: err.message, provider: 'ollama', model: fp };
  }
}

async function embedWithOpenAiCompatible(text: string, endpoint: string, apiKey: string, model: string, providerLabel: string): Promise<EmbeddingResult> {
  const fp = `${providerLabel}:${model}`;
  try {
    const response = await fetch(`${endpoint.replace(/\/$/, '')}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, input: text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      const err = await response.text();
      return { success: false, embedding: [], error: `${providerLabel} embed HTTP ${response.status}: ${err}`, provider: providerLabel, model: fp };
    }
    const data = await response.json();
    const embedding = data.data?.[0]?.embedding;
    if (!Array.isArray(embedding) || embedding.length === 0) {
      return { success: false, embedding: [], error: `${providerLabel} devolvió embedding vacío`, provider: providerLabel, model: fp };
    }
    return { success: true, embedding: normalizeVector(embedding), provider: providerLabel, model: fp };
  } catch (err: any) {
    return { success: false, embedding: [], error: err.message, provider: providerLabel, model: fp };
  }
}

/**
 * generateEmbedding - Produce a normalized embedding vector for a text string.
 *
 * Iterates over active LLM configurations: Ollama first, then OpenAI-compatible
 * providers. If every provider fails, falls back to a keyword-hash embedding so
 * downstream search can still return results.
 *
 * IMPORTANTE: el provider elegido puede variar entre llamadas segun
 * disponibilidad (fallback). Por eso el resultado trae `model` (fingerprint
 * del espacio): quien persista el vector DEBE guardarlo, y quien consulte
 * DEBE pinchar la query al mismo espacio con generateEmbeddingPinned.
 *
 * @param text - Input text to embed.
 * @returns Promise resolving to the first successful embedding result.
 */
export async function generateEmbedding(text: string): Promise<EmbeddingResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/generation while the agent is off (jobs included)
  const configs = getActiveLlmConfigs();

  // 1. Try Ollama first if an active config exists.
  const ollamaConfig = configs.find(c => c.provider === 'ollama');
  if (ollamaConfig) {
    const embedModel = config.ollama.embedModel || 'nomic-embed-text';
    const result = await embedWithOllama(text, embedModel, ollamaConfig.endpoint || config.ollama.url, ollamaConfig.api_key || config.ollama.apiKey);
    if (result.success) return result;
  }

  // 2. Try OpenAI-compatible providers in order.
  for (const cfg of configs.filter(c => ['openrouter', 'openai', 'openai_compatible', 'generic'].includes(c.provider))) {
    const endpoint = cfg.endpoint || (cfg.provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : '');
    if (!endpoint || !cfg.api_key) continue;
    // Prefer an explicitly named embedding model; otherwise use a sensible default.
    const embedModel = cfg.model.includes('embed') ? cfg.model : 'text-embedding-3-small';
    const result = await embedWithOpenAiCompatible(text, endpoint, cfg.api_key, embedModel, cfg.provider);
    if (result.success) return result;
  }

  // 3. Fallback to keyword hashing so RAG remains functional offline.
  return keywordHashEmbedding(text);
}

/**
 * generateEmbeddingPinned - Embed text in an EXACT embedding space.
 *
 * Inverse of generateEmbedding's dynamic fallback: given a fingerprint
 * ("ollama:bge-m3", "openrouter:text-embedding-3-small", "keyword-fallback:v1")
 * it uses exactly that provider/model so query vectors are always comparable
 * with stored vectors from the same space. If the pinned provider is not
 * configured or fails, it degrades to the deterministic keyword fallback
 * (fingerprint KEYWORD_FALLBACK_MODEL) — the caller detects the mismatch via
 * the returned `model` and restricts comparison accordingly, instead of
 * scoring across incompatible spaces.
 */
export async function generateEmbeddingPinned(modelKey: string, text: string): Promise<EmbeddingResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/generation while the agent is off (jobs included)
  const [provider, ...rest] = modelKey.split(':');
  const modelName = rest.join(':');

  if (modelKey === KEYWORD_FALLBACK_MODEL || provider === 'keyword-fallback') {
    return keywordHashEmbedding(text);
  }

  const configs = getActiveLlmConfigs();

  if (provider === 'ollama') {
    const ollamaConfig = configs.find(c => c.provider === 'ollama');
    const embedModel = modelName || config.ollama.embedModel || 'nomic-embed-text';
    const url = ollamaConfig?.endpoint || config.ollama.url;
    const apiKey = ollamaConfig?.api_key || config.ollama.apiKey;
    if (url) {
      const result = await embedWithOllama(text, embedModel, url, apiKey);
      if (result.success) return result;
    }
    return keywordHashEmbedding(text);
  }

  // OpenAI-compatible fingerprint ("openrouter:...", "openai:...", etc.).
  const cfg = configs.find(c => c.provider === provider);
  if (cfg) {
    const endpoint = cfg.endpoint || (cfg.provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : '');
    if (endpoint && cfg.api_key) {
      const result = await embedWithOpenAiCompatible(text, endpoint, cfg.api_key, modelName || 'text-embedding-3-small', cfg.provider);
      if (result.success) return result;
    }
  }
  return keywordHashEmbedding(text);
}
