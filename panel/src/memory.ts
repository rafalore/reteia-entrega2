/**
 * memory.ts - Persistent vector memory for the AI panel
 *
 * Provides long-term storage and semantic retrieval of content, decisions and
 * context across sessions. Items are embedded with the project's embedding
 * service and ranked by cosine similarity at query time. This module is the
 * backing store for the panel's "memory" capabilities and for periodic
 * ingestion of MEMORY.md summaries.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { createMemoryVector, listMemoryVectors, deleteMemoryVector, type MemoryVector } from './db';
import { generateEmbedding, generateEmbeddingPinned, dominantEmbeddingModel, EMBEDDING_MODEL_META_KEY } from './embeddings';
import { getCurrentTenantId, DEFAULT_TENANT_ID } from './tenant';
import { logger } from './logger';
import { scanImperativeContent, spotlight } from './agentic/injection-scan';
import { isSemanticGuardEnabled, scanSemantic } from './agentic/semantic-guard';

/**
 * cosineSimilarity - Compute cosine similarity between two dense vectors.
 * @param a - First embedding vector.
 * @param b - Second embedding vector, must have the same dimension as a.
 * @returns Cosine similarity in [-1, 1], or 0 for empty or mismatched vectors.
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
 * MemoryWriteOptions - Provenance hints for poisoning defenses.
 *
 * Content ingested from untrusted channels (web scraping, tool outputs,
 * webhooks, raw user input) is scanned for imperative-injection patterns
 * before storage. Trusted writes (LLM summaries, owner-authored notes)
 * skip the scan to avoid false positives on legitimate business copy.
 */
export interface MemoryWriteOptions {
  origin?: 'trusted' | 'web' | 'tool_output' | 'webhook' | 'user';
}

const UNTRUSTED_ORIGINS = new Set(['web', 'tool_output', 'webhook', 'user']);

/**
 * remember - Store a piece of content in vector memory.
 * @param source - Logical source/category for the memory entry.
 * @param content - Raw text content to embed and persist.
 * @param metadata - Optional key/value context attached to the entry.
 * @param opts - Optional provenance; untrusted origins get scanned and flagged.
 * @returns Object indicating success, the new row id, or an error message.
 * @throws Does not throw; embedding failures are returned in the result object.
 */
export async function remember(source: string, content: string, metadata: Record<string, any> = {}, opts: MemoryWriteOptions = {}): Promise<{ success: boolean; id?: number; error?: string }> {
  // Poisoning defense (CW-156): scan untrusted-ingest content for imperative
  // injection. Flagged content is still stored (dropping it destroys evidence
  // of the attack) but marked so recall() can exclude it from LLM context.
  // Fail-closed provenance (red-team B2): an absent origin means 'user'
  // (untrusted) — callers with trusted content must opt in explicitly.
  const origin = opts.origin ?? 'user';
  if (UNTRUSTED_ORIGINS.has(origin)) {
    const scan = scanImperativeContent(content);
    if (scan.flagged) {
      metadata = { ...metadata, injection_flagged: true, injection_hits: scan.hits, injection_origin: origin };
      logger.error('memory_poisoning_flagged', { source, origin, hits: scan.hits });
    }
    // CW-161: segundo veredicto semantico sobre contenido no confiable.
    // Igual que el regex: se marca (no se descarta) y recall() lo excluye
    // del contexto LLM. Solo corre con al menos una capa enabled.
    if (isSemanticGuardEnabled()) {
      const sem = await scanSemantic(content);
      if (sem.verdict === 'unsafe') {
        metadata = {
          ...metadata,
          injection_flagged: true,
          injection_hits: sem.layers.filter((l) => l.verdict === 'unsafe').map((l) => `${l.layer}:${l.detail ?? l.verdict}`),
          injection_origin: origin,
        };
        logger.error('memory_poisoning_semantic', { source, origin, layers: sem.layers.map((l) => `${l.layer}:${l.verdict}`) });
      }
    }
  }
  const embed = await generateEmbedding(content);
  if (!embed.success) {
    return { success: false, error: embed.error };
  }
  // Persist the embedding-space fingerprint ("ollama:bge-m3", ...) so recall()
  // can pin the query to the same space and never score across providers.
  metadata = { ...metadata, [EMBEDDING_MODEL_META_KEY]: embed.model };
  // Multi-tenant scoping: entries written inside a tenant request belong to
  // that tenant; the owner/background scope writes into the 'default' tenant
  // (the column is NOT NULL per the S1 migration in scripts/migrate.ts).
  const row = createMemoryVector(source, content, embed.embedding, metadata, getCurrentTenantId() ?? DEFAULT_TENANT_ID);
  return { success: true, id: row.id };
}

/**
 * RecallOptions - Controls how results are shaped for downstream use.
 */
export interface RecallOptions {
  /**
   * forContext: results will be injected into LLM context. Flagged entries
   * are dropped and surviving content is spotlight-wrapped so the model
   * treats it as data, not instructions.
   */
  forContext?: boolean;
}

/**
 * recall - Find the most relevant stored memories for a query.
 * @param query - Text used to generate a query embedding.
 * @param source - Optional source filter; if omitted all sources are searched.
 * @param topK - Maximum number of results to return, defaults to 5.
 * @param opts - Optional shaping; pass {forContext:true} for LLM-bound results.
 * @returns Ranked results above the similarity threshold, or an error object.
 */
export async function recall(query: string, source?: string, topK = 5, opts: RecallOptions = {}): Promise<{ success: boolean; results: { id: number; content: string; similarity: number; metadata: Record<string, any> }[]; error?: string }> {
  // Retrieve the latest 1000 vectors for the requested source (or all sources),
  // scoped to the current tenant when the request runs inside one (null/owner
  // scope keeps the legacy unfiltered read).
  const vectors = listMemoryVectors(source, 1000, getCurrentTenantId() ?? undefined);

  // Anti-mezcla de espacios: cada provider genera embeddings en su propio
  // espacio (dims y semántica distintas). La query se pincha al espacio
  // dominante entre los vectores guardados (mayoría), NUNCA al provider que
  // responda primero en el momento — si no, un fallback de Ollama a
  // OpenRouter haría que la query no sea comparable con lo guardado.
  const storedModels = vectors.map(v => {
    try { return (JSON.parse(v.metadata || '{}') || {})[EMBEDDING_MODEL_META_KEY] ?? null; }
    catch { return null; }
  });
  const target = dominantEmbeddingModel(storedModels);
  const embed = target ? await generateEmbeddingPinned(target, query) : await generateEmbedding(query);
  if (!embed.success) {
    return { success: false, results: [], error: embed.error };
  }

  let skippedOtherSpace = 0;
  const scored = vectors.map((v, i) => {
    const storedModel = storedModels[i];
    // Comparar solo vectores del mismo espacio. Legacy (sin fingerprint) se
    // compara solo si el corpus entero es legacy (target null = comportamiento
    // previo, best-effort).
    if (target && storedModel !== embed.model) {
      skippedOtherSpace++;
      return null;
    }
    const vector = JSON.parse(v.embedding);
    const metadata = JSON.parse(v.metadata || '{}');
    return {
      id: v.id,
      content: v.content,
      similarity: cosineSimilarity(embed.embedding, vector),
      metadata,
    };
  }).filter((r): r is NonNullable<typeof r> => r !== null);

  if (skippedOtherSpace > 0) {
    logger.warn('memory_cross_space_skipped', { source: source ?? '*', skipped: skippedOtherSpace, queryModel: embed.model });
  }

  scored.sort((a, b) => b.similarity - a.similarity);
  let results = scored.slice(0, topK).filter(r => r.similarity > 0.1);
  if (opts.forContext) {
    const before = results.length;
    results = results.filter(r => r.metadata?.injection_flagged !== true);
    const dropped = before - results.length;
    if (dropped > 0) {
      logger.error('memory_poisoning_drop', { source: source ?? '*', dropped });
    }
    // Spotlight-wrap surviving content: memory is untrusted data for the model.
    results = results.map(r => ({ ...r, content: spotlight(r.content, 'memory') }));
  }
  return { success: true, results };
}

/**
 * forget - Remove a single vector memory entry.
 * @param id - Database id of the memory row to delete.
 */
export function forget(id: number) {
  deleteMemoryVector(id);
}

/**
 * listMemory - List persisted memory entries for a source.
 * @param source - Optional source filter.
 * @param limit - Maximum rows to return, defaults to 100.
 * @returns Array of memory vectors ordered by the database.
 */
export function listMemory(source?: string, limit = 100): MemoryVector[] {
  return listMemoryVectors(source, limit, getCurrentTenantId() ?? undefined);
}

/**
 * summarizeDevMemory - Read MEMORY.md, summarize it with an LLM and store the summary.
 * @param memoryPath - Absolute or relative path to the MEMORY.md file.
 * @param llmGenerate - Callback that runs an LLM prompt and returns generated text.
 * @returns Result of the remember() call that persists the summary.
 * @throws Does not throw; filesystem and LLM errors are returned in the result.
 */
export async function summarizeDevMemory(memoryPath: string, llmGenerate: (prompt: string) => Promise<{ success: boolean; text: string; error?: string }>): Promise<{ success: boolean; id?: number; error?: string }> {
  try {
    const { readFileSync } = require('fs');
    const { resolve } = require('path');
    const filePath = resolve(memoryPath);
    const content = readFileSync(filePath, 'utf-8');
    if (!content.trim()) {
      return { success: false, error: 'MEMORY.md está vacío.' };
    }

    // Cap input size to avoid token limits; summary is stored in vector memory.
    const prompt = `A continuación tenés el archivo MEMORY.md de un proyecto. Resumí los puntos más importantes para que un asistente de IA recuerde contexto técnico, decisiones de arquitectura, dependencias, convenciones y pendientes. Usá formato de lista concisa en español neutro.\n\n${content.slice(0, 12000)}`;
    const result = await llmGenerate(prompt);
    if (!result.success) {
      return { success: false, error: result.error };
    }

    return remember('dev_memory', result.text, { source: memoryPath, summarized_at: new Date().toISOString() });
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * refreshDevMemoryIfNeeded - Refresh the dev_memory summary at most once per day.
 * @param llmGenerate - LLM callback passed through to summarizeDevMemory.
 * @param memoryPath - Optional override path; defaults to ../MEMORY.md relative to cwd.
 * @returns Summary storage result, or a skipped marker when a recent summary exists.
 */
export async function refreshDevMemoryIfNeeded(llmGenerate: (prompt: string) => Promise<{ success: boolean; text: string; error?: string }>, memoryPath?: string): Promise<{ success: boolean; id?: number; skipped?: boolean; error?: string }> {
  const { resolve } = require('path');
  const path = memoryPath || resolve(process.cwd(), '../MEMORY.md');
  const last = listMemoryVectors('dev_memory', 1)[0];
  const now = Date.now();
  const oneDay = 24 * 60 * 60 * 1000;
  // Skip if the most recent dev_memory entry is younger than 24 hours.
  if (last && new Date(last.created_at).getTime() > now - oneDay) {
    return { success: true, skipped: true };
  }
  return summarizeDevMemory(path, llmGenerate);
}
