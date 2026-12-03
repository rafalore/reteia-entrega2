/*
 * llm-cache.ts - Cache semantica de respuestas LLM por tenant (slice S8c).
 *
 * Evita repetir llamadas LLM identicas (o semanticamente equivalentes)
 * dentro del MISMO tenant: el prompt se embebe con bge-m3 (Ollama, ya
 * desplegado) y se busca por similitud coseno contra respuestas previas del
 * tenant. En HIT se sirve la respuesta cacheada SIN consumir cuota
 * 'llm_calls' (S8a); en MISS el flujo normal genera y almacena.
 *
 * DESVIACION DELIBERADA respecto al texto del brainstorm
 * (docs/project/BRAINSTORM-cloud-multitenant-mcp.md §2.5, "para no repetir
 * llamadas LLM identicas entre tenants"): la ley de seguridad del proyecto
 * (fail-closed, src/tenant.ts) prohibe reusar contenido generado entre
 * tenants — seria un vector de fuga de datos (el texto generado puede
 * contener datos del tenant: tono de marca, fuentes, memoria de campana).
 * Por eso el cache es STRICTAMENTE por tenant: lookup y store exigen
 * tenant_id y los candidatos se filtran por el. Decision del orquestador.
 *
 * Politica de fallo: FAIL-OPEN (como quotas.ts, distinto del fail-closed de
 * seguridad). El cache es una optimizacion, no una barrera: sin embedding,
 * sin tabla o con cualquier error de lectura/escritura la generacion sigue
 * normal por el LLM (el error se loguea y se traga). Kill switch:
 * SEMANTIC_CACHE=off deshabilita el lookup. Umbral de similitud por env
 * SEMANTIC_CACHE_THRESHOLD (default 0.95; 1.0 exige prompt identico).
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: quotas.ts (cuota
 * 'llm_calls' que el hit no consume), config.ts (seccion ollama),
 * scripts/migrate.ts (tabla semantic_cache), embeddings.ts (embeddings para
 * RAG; este modulo tiene su propio getEmbedding acotado al cache para poder
 * inyectar el fetcher en tests y fallar a null sin fallback keyword-hash).
 * License: see the LICENSE file at the project root.
 */
import type { Database } from 'bun:sqlite';
import { config } from './config';
import { logger } from './logger';

/** Umbral de similitud coseno por defecto: "muy parecido" sin ser identico. */
const DEFAULT_THRESHOLD = 0.95;

/**
 * Timeout del fetch de embedding: si Ollama no responde a tiempo, se aborta
 * y se genera sin cache (fail-open). Evita que /admin/generate se cuelgue
 * esperando el embedding cuando el modelo esta frio o la red lenta.
 */
const EMBED_TIMEOUT_MS = 4000;

/** Candidatos evaluados por lookup (los mas recientes del tenant). */
const DEFAULT_CANDIDATE_LIMIT = 50;

/** Header HTTP con el que la ruta marca respuestas servidas desde el cache. */
export const SEMANTIC_CACHE_HEADER = 'X-Semantic-Cache';

/**
 * @summary Entrada de la cache semantica (fila de semantic_cache).
 */
export interface SemanticCacheEntry {
  id: string;
  tenantId: string;
  promptText: string;
  embedding: number[];
  responseText: string;
  model: string | null;
  createdAt: number | null;
  lastHitAt: number | null;
  hits: number;
}

/**
 * @summary Payload serializado en response_text de una generacion cacheada.
 */
export interface CachedGenerationPayload {
  v: 1;
  post: string;
  article: string;
}

/**
 * @summary Opciones de getEmbedding (inyectables para tests).
 */
export interface EmbeddingOptions {
  fetcher?: typeof fetch;
}

/**
 * @summary Kill switch: SEMANTIC_CACHE=off deshabilita el lookup.
 */
function cacheEnabled(): boolean {
  return (process.env.SEMANTIC_CACHE || '').trim().toLowerCase() !== 'off';
}

/**
 * @summary Umbral de similitud coseno (env SEMANTIC_CACHE_THRESHOLD, 0..1).
 */
function resolveThreshold(override?: number): number {
  if (override !== undefined && Number.isFinite(override)) return clamp01(override);
  const raw = Number(process.env.SEMANTIC_CACHE_THRESHOLD || 0);
  return Number.isFinite(raw) && raw > 0 ? clamp01(raw) : DEFAULT_THRESHOLD;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function normalizeVector(vec: number[]): number[] {
  // L2-normaliza para que la similitud coseno quede acotada en [-1, 1].
  const magnitude = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  if (magnitude === 0) return vec;
  return vec.map((v) => v / magnitude);
}

/**
 * @summary Embedding de un texto via Ollama (/api/embed, modelo bge-m3).
 *
 * Usa config.ollama (url, embedModel, apiKey); agrega el header Authorization
 * Bearer solo si hay apiKey. Politica fail-open: cualquier fallo (red, HTTP
 * no-2xx, payload invalido) devuelve null — sin embedding no hay cache y la
 * generacion sigue normal por el LLM.
 *
 * @param text - Texto a embeber (el prompt de cache construido por la ruta).
 * @param opts - fetcher inyectable para tests (default fetch global).
 * @returns Vector normalizado (number[]) o null si fallo.
 */
export async function getEmbedding(text: string, opts: EmbeddingOptions = {}): Promise<number[] | null> {
  const doFetch = opts.fetcher ?? fetch;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.ollama.apiKey) headers['Authorization'] = `Bearer ${config.ollama.apiKey}`;
    const response = await doFetch(`${config.ollama.url.replace(/\/$/, '')}/api/embed`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: config.ollama.embedModel, input: text }),
      // Timeout fail-open: si Ollama tarda (modelo frio, red lenta), el request
      // de generacion NO debe colgarse esperando el embedding — se aborta y se
      // genera sin cache (politica fail-open).
      signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
    });
    if (!response.ok) {
      logger.warn(`[llm-cache] /api/embed respondio ${response.status}; se genera sin cache.`);
      return null;
    }
    const data = (await response.json().catch(() => null)) as any;
    // Ollama puede devolver `embeddings` (array de arrays) o `embedding`.
    const embedding = Array.isArray(data?.embeddings) && data.embeddings.length > 0 ? data.embeddings[0] : data?.embedding;
    if (!Array.isArray(embedding) || embedding.length === 0 || embedding.some((v: unknown) => typeof v !== 'number')) {
      logger.warn('[llm-cache] /api/embed devolvio un embedding invalido; se genera sin cache.');
      return null;
    }
    return normalizeVector(embedding as number[]);
  } catch (err: any) {
    logger.warn('[llm-cache] Fallo el embedding; se genera sin cache.', err?.message || err);
    return null;
  }
}

/**
 * @summary Similitud coseno entre dos vectores.
 *
 * @returns 1 para vectores identicos (direccion), 0 para ortogonales.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

/**
 * @summary Busca una respuesta cacheada equivalente para el tenant.
 *
 * STRICTAMENTE por tenant: solo evalua candidatos del tenant dado (los
 * `limit` mas recientes, ORDER BY created_at DESC). Devuelve la entrada de
 * mayor similitud coseno si supera el umbral (default 0.95, env
 * SEMANTIC_CACHE_THRESHOLD) y actualiza sus contadores (hits, last_hit_at).
 * Kill switch SEMANTIC_CACHE=off -> null. Errores de lectura -> null
 * (fail-open, logueado). NUNCA evalua entradas de otro tenant.
 *
 * @param database - Conexion SQLite (la de la app).
 * @param tenantId - Tenant propietario de la cache (tenantIdForInsert).
 * @param embedding - Embedding normalizado del prompt actual.
 * @param opts - threshold / limit / now (parametros de test).
 * @returns La mejor entrada en umbral, o null (miss / deshabilitado / error).
 */
export function lookupSemanticCache(
  database: Database,
  tenantId: string,
  embedding: number[],
  opts: { threshold?: number; limit?: number; now?: number } = {}
): SemanticCacheEntry | null {
  if (!cacheEnabled()) return null;
  const threshold = resolveThreshold(opts.threshold);
  const limit = Number.isFinite(opts.limit as number) && (opts.limit as number) > 0 ? (opts.limit as number) : DEFAULT_CANDIDATE_LIMIT;
  const now = opts.now ?? Date.now();

  let rows: any[];
  try {
    rows = database
      .prepare('SELECT * FROM semantic_cache WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(tenantId, limit) as any[];
  } catch (err: any) {
    logger.warn(`[llm-cache] No se pudo leer la cache del tenant ${tenantId}; se genera sin cache.`, err?.message || err);
    return null;
  }

  let best: SemanticCacheEntry | null = null;
  let bestScore = threshold;
  for (const row of rows) {
    let candidateEmbedding: number[];
    try {
      candidateEmbedding = JSON.parse(row.embedding);
    } catch {
      continue; // Fila corrupta: se ignora (fail-open por entrada).
    }
    if (!Array.isArray(candidateEmbedding)) continue;
    const score = cosineSimilarity(embedding, candidateEmbedding);
    if (score >= bestScore) {
      bestScore = score;
      best = {
        id: row.id,
        tenantId: row.tenant_id,
        promptText: row.prompt_text,
        embedding: candidateEmbedding,
        responseText: row.response_text,
        model: row.model ?? null,
        createdAt: row.created_at ?? null,
        lastHitAt: row.last_hit_at ?? null,
        hits: row.hits ?? 0,
      };
    }
  }

  if (best) {
    try {
      database
        .prepare('UPDATE semantic_cache SET hits = hits + 1, last_hit_at = ? WHERE id = ? AND tenant_id = ?')
        .run(now, best.id, tenantId);
      best.hits += 1;
      best.lastHitAt = now;
    } catch (err: any) {
      // El hit ya se sirve aunque falle el contador (fail-open).
      logger.warn(`[llm-cache] No se pudo actualizar el contador de hits (${best.id}).`, err?.message || err);
    }
  }
  return best;
}

/**
 * @summary Persiste una respuesta generada en la cache del tenant.
 *
 * Errores de escritura se tragan (fail-open, logueado): el MISS ya fue
 * servido por el LLM; si el store falla solo se pierde la optimizacion.
 *
 * @param database - Conexion SQLite.
 * @param tenantId - Tenant propietario de la entrada (tenantIdForInsert).
 * @param entry - Prompt, embedding, respuesta y modelo que la genero.
 * @param now - Epoch ms (parametro de test; default Date.now()).
 */
export function storeSemanticCache(
  database: Database,
  tenantId: string,
  entry: { promptText: string; embedding: number[]; responseText: string; model?: string },
  now: number = Date.now()
): void {
  try {
    database
      .prepare(
        `INSERT INTO semantic_cache (id, tenant_id, prompt_text, embedding, response_text, model, created_at, last_hit_at, hits)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0)`
      )
      .run(
        `sc_${now.toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
        tenantId,
        entry.promptText,
        JSON.stringify(normalizeVector(entry.embedding)),
        entry.responseText,
        entry.model ?? null,
        now
      );
  } catch (err: any) {
    logger.warn(`[llm-cache] No se pudo guardar la respuesta en cache del tenant ${tenantId}.`, err?.message || err);
  }
}

/**
 * @summary Serializa el resultado de una generacion para la cache.
 */
export function serializeCachedGeneration(post: string, article: string): string {
  const payload: CachedGenerationPayload = { v: 1, post, article };
  return JSON.stringify(payload);
}

/**
 * @summary Parsea un response_text cacheado; null si el formato no reconoce.
 */
export function parseCachedGeneration(responseText: string): CachedGenerationPayload | null {
  try {
    const data = JSON.parse(responseText) as CachedGenerationPayload;
    if (data && data.v === 1 && typeof data.post === 'string' && typeof data.article === 'string') {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}
