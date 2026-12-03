/**
 * embedding-space.test.ts - Contrato del espacio de embeddings (fallback-safe).
 *
 * Cuando el LLM hace fallback (Ollama caído -> OpenRouter -> keyword), el
 * provider efectivo puede cambiar entre el indexado y la consulta. El sistema
 * defiende comparando SOLO vectores del mismo fingerprint ("espacio"):
 *
 *  - generateEmbedding (embeddings.ts) devuelve `model` (fingerprint) en TODO
 *    resultado; quien persiste DEBE guardarlo y quien consulta DEBE pinchar
 *    la query al mismo espacio con generateEmbeddingPinned.
 *  - generateEmbeddingPinned(modelKey, text) usa EXACTAMENTE ese espacio y,
 *    si no puede, degrada a keyword-fallback:v1 avisando con el `model`
 *    devuelto (el caller filtra por `model`, no por el target pedido).
 *  - dominantEmbeddingModel elige el espacio de una colección de fingerprints.
 *  - normalizeVector es norma 1 (L1): suma de |componentes| = 1.
 *
 * Estos tests ejercitan el núcleo real (embedding-core.ts), sin red y sin
 * mocks: el módulo no tiene dependencias a db/config, así que es inmune a
 * los mock.module process-globales que usan otros archivos de la suite.
 */
import { describe, expect, test } from 'bun:test';
import {
  KEYWORD_FALLBACK_MODEL,
  dominantEmbeddingModel,
  keywordHashEmbedding,
  normalizeVector,
} from './embedding-core';

function l1(vec: number[]): number {
  return vec.reduce((sum, v) => sum + Math.abs(v), 0);
}

describe('dominantEmbeddingModel', () => {
  test('devuelve la moda no-null', () => {
    expect(dominantEmbeddingModel(['ollama:bge-m3', 'ollama:bge-m3', 'openrouter:text-embedding-3-small'])).toBe('ollama:bge-m3');
  });

  test('ignora nulls/undefined (legacy) y sigue encontrando espacio', () => {
    expect(dominantEmbeddingModel([null, undefined, 'openrouter:text-embedding-3-small'])).toBe('openrouter:text-embedding-3-small');
  });

  test('devuelve null si todo es legacy (sin fingerprints)', () => {
    expect(dominantEmbeddingModel([null, undefined, null])).toBeNull();
    expect(dominantEmbeddingModel([])).toBeNull();
  });

  test('empate: gana el primero alcanzado con el máximo', () => {
    expect(dominantEmbeddingModel(['a:x', 'b:y'])).toBe('a:x');
  });
});

describe('normalizeVector (norma 1)', () => {
  test('suma de |componentes| = 1', () => {
    const v = normalizeVector([3, 4, 0, 5]);
    expect(Math.abs(l1(v) - 1)).toBeLessThan(1e-9);
  });

  test('vector cero no se rompe (devuelve el mismo)', () => {
    expect(normalizeVector([0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe('keywordHashEmbedding (fallback local)', () => {
  test('devuelve el fingerprint KEYWORD_FALLBACK_MODEL', () => {
    const r = keywordHashEmbedding('internet fibra optica simetrica empresarial');
    expect(r.success).toBe(true);
    expect(r.model).toBe(KEYWORD_FALLBACK_MODEL);
  });

  test('vectores normalizados en norma 1 (L1): suma de |v| = 1', () => {
    const r = keywordHashEmbedding('redes corporativas vpn enlace dedicado soporte');
    expect(Math.abs(l1(r.embedding) - 1)).toBeLessThan(1e-9);
  });

  test('determinista: mismo texto -> mismo vector', () => {
    const a = keywordHashEmbedding('telefonia ip central virtual pbx cloud');
    const b = keywordHashEmbedding('telefonia ip central virtual pbx cloud');
    expect(a.embedding).toEqual(b.embedding);
  });

  test('textos distintos dan vectores distintos', () => {
    const a = keywordHashEmbedding('camaras seguridad videovigilancia ip');
    const b = keywordHashEmbedding('fibra optica simetrica gigabit');
    expect(a.embedding).not.toEqual(b.embedding);
  });
});
