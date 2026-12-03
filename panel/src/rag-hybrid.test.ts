/**
 * rag-hybrid.test.ts - Tests for the hybrid RAG search pipeline (CW-196).
 *
 * Covers:
 *   - bm25Search: exact terms rank above synonyms (absent from the ranking).
 *   - rrfFuse: fusion depends only on ranks, never on score scale.
 *   - hybridRetrieve: mixes sources — a BM25-only chunk and a vector-only
 *     chunk both make the fused topK; the keyword-fallback branch adds the
 *     third (exact-term) signal to the fusion.
 *   - Feature flag rag_hybrid: OFF keeps the legacy path (hybridRetrieve not
 *     called), ON routes through the hybrid pipeline.
 *   - rerankWithLLM: LLM failure leaves the RRF order untouched (fail-open);
 *     out-of-range/duplicate/invalid indices are dropped; empty input
 *     returns [] without calling the LLM.
 *
 * The embeddings module is doubled so the pinned query embedding is
 * controlled by the test (2-D vectors make cosine scores exact); rag-hybrid
 * is wrapped by a call-recording spy that delegates to the real
 * implementation, so searchSiteContext exercises the true pipeline either
 * way. Same pattern as embed.test.ts.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, mock, spyOn } from 'bun:test';
import { execFileSync } from 'child_process';
import { resolve } from 'path';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import * as actualEmbeddings from './embeddings';
const __realEmbeddings = { ...actualEmbeddings };
import * as hybridModule from './rag-hybrid';

/* Deterministic LLM double: re-rank responses are scripted per test. */
let llmShouldFail = false;
let llmNextResponse = '1,2,3';
let llmCalls: Array<{ prompt?: string; system?: string }> = [];
mock.module('./llm', () => ({
  generateContent: async (opts: { prompt: string; system?: string }) => {
    llmCalls.push({ prompt: opts.prompt, system: opts.system });
    if (llmShouldFail) return { success: false, text: '', error: 'sin provider en tests', provider: 'test', model: 'test' };
    return { success: true, text: llmNextResponse, provider: 'test', model: 'test' };
  },
}));

/* The pinned query embedding is controlled by the test; everything else in
 * the embeddings module (dominant space, keyword fallback) stays real. */
const MOCK_SPACE = 'test:mock-space';
let pinnedQueryEmbedding: number[] = [1, 0];
let pinnedQueryModel: string = MOCK_SPACE;
mock.module('./embeddings', () => ({
  ...actualEmbeddings,
  generateEmbeddingPinned: async (_model: string, _text: string) => ({
    success: true,
    embedding: pinnedQueryEmbedding,
    provider: 'test',
    model: pinnedQueryModel,
  }),
}));

import { bm25Search, rrfFuse, keywordOverlapRanking, hybridRetrieve, rerankWithLLM } from './rag-hybrid';
import { searchSiteContext } from './rag';
import { db, setFeatureOverride, deleteFeatureOverride } from './db';
import { keywordHashEmbedding, KEYWORD_FALLBACK_MODEL } from './embedding-core';

/** Spy on hybridRetrieve (wraps the real implementation, same pattern as
 * extension-api.test.ts) so the flag tests can assert which path
 * searchSiteContext took without replacing the module registry. */
let hybridRetrieveSpy: ReturnType<typeof spyOn>;

function insertChunk(source: string, chunkIndex: number, content: string, embedding: number[], model = MOCK_SPACE) {
  db.prepare('INSERT INTO site_context_chunks (source, chunk_index, content, embedding, model) VALUES (?, ?, ?, ?, ?)')
    .run(source, chunkIndex, content, JSON.stringify(embedding), model);
}

function clearChunks() {
  db.prepare('DELETE FROM site_context_chunks').run();
}

/** Unit vector [cos, sin] with the given cosine against [1, 0]. */
function vec(cos: number): number[] {
  return [cos, Math.sqrt(Math.max(0, 1 - cos * cos))];
}

beforeAll(() => {
  execFileSync('bun', ['run', 'scripts/migrate.ts'], { cwd: resolve(import.meta.dir, '..'), env: { ...process.env, NODE_ENV: 'test', SESSION_SECRET: process.env.SESSION_SECRET || 'test-session-secret-32chars-long!!', PANEL_ENCRYPTION_KEY: process.env.PANEL_ENCRYPTION_KEY || 'test-encryption-key-32chars-long!!' } });
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

beforeEach(() => {
  clearChunks();
  llmCalls = [];
  llmShouldFail = false;
  llmNextResponse = '1,2,3';
  pinnedQueryEmbedding = [1, 0];
  pinnedQueryModel = MOCK_SPACE;
  deleteFeatureOverride('rag_hybrid');
  hybridRetrieveSpy = spyOn(hybridModule, 'hybridRetrieve');
});

afterEach(() => {
  hybridRetrieveSpy.mockRestore();
});

afterAll(() => {
  clearChunks();
  deleteFeatureOverride('rag_hybrid');
  mock.module('./llm', () => __realLlm);
  mock.module('./embeddings', () => __realEmbeddings);
});

describe('bm25Search', () => {
  it('rankea un término exacto mejor que un sinónimo (ausente del ranking)', () => {
    const chunks = [
      { key: 'exacto', content: 'Instalamos fibra óptica dedicada. La fibra llega hasta el edificio del cliente.' },
      { key: 'sinonimo', content: 'Internet de alta velocidad con soporte técnico permanente y enlace dedicado.' },
    ];
    const ranking = bm25Search('fibra optica', chunks);
    expect(ranking.length).toBe(1);
    expect(ranking[0].key).toBe('exacto');
    expect(ranking[0].score).toBeGreaterThan(0);
  });

  it('documento vacío o sin términos no rankea (score 0 fuera del resultado)', () => {
    const ranking = bm25Search('fibra', [
      { key: 'vacio', content: '' },
      { key: 'otro', content: 'contenido sin relación alguna' },
    ]);
    expect(ranking).toEqual([]);
  });
});

describe('rrfFuse', () => {
  const vectorial = [
    { key: 'v', score: 0.95 },
    { key: 'f1', score: 0.8 },
  ];
  const bm25 = [
    { key: 'b', score: 42 },
    { key: 'v', score: 3 },
  ];

  it('fusiona dos rankings: lo rankeado en ambos gana, el exclusivo supera al cola', () => {
    const fused = rrfFuse([vectorial, bm25]);
    // v: 1/61 + 1/62 (rank 1 y 2) > b: 1/61 (rank 1 BM25) > f1: 1/62.
    expect(fused.map(e => e.key)).toEqual(['v', 'b', 'f1']);
  });

  it('no depende de la escala de los scores', () => {
    const scaledUp = rrfFuse([
      vectorial.map(e => ({ ...e, score: e.score * 1e6 })),
      bm25.map(e => ({ ...e, score: e.score * 1e6 })),
    ]);
    const scaledDown = rrfFuse([
      vectorial.map(e => ({ ...e, score: e.score * 1e-6 })),
      bm25.map(e => ({ ...e, score: e.score * 1e-6 })),
    ]);
    expect(scaledUp.map(e => e.key)).toEqual(['v', 'b', 'f1']);
    expect(scaledDown.map(e => e.key)).toEqual(['v', 'b', 'f1']);
    expect(scaledUp.map(e => e.score)).toEqual(scaledDown.map(e => e.score));
  });

  it('el damping k cambia el peso relativo pero no el orden del ejemplo', () => {
    const fused = rrfFuse([vectorial, bm25], 10);
    expect(fused.map(e => e.key)).toEqual(['v', 'b', 'f1']);
  });
});

describe('keywordOverlapRanking', () => {
  it('cuenta términos distintos de la query presentes en el chunk', () => {
    const ranking = keywordOverlapRanking('fibra optica empresarial', [
      { key: 'tres', content: 'fibra óptica empresarial dedicada' },
      { key: 'uno', content: 'fibra para hogares' },
      { key: 'cero', content: 'servicios generales' },
    ]);
    expect(ranking.map(e => e.key)).toEqual(['tres', 'uno']);
    expect(ranking[0].score).toBe(2); // 'optica' sin acento no matchea 'óptica'.
  });
});

describe('hybridRetrieve', () => {
  it('mezcla fuentes: un chunk solo-BM25 y uno solo-vectorial entran ambos', async () => {
    pinnedQueryEmbedding = [1, 0];
    // Solo-vectorial: máxima similitud, cero términos de la query.
    insertChunk('https://vector-only.example/', 0, 'consultoría general de procesos', vec(0.99));
    // Solo-BM25: términos exactos de la query, similitud apenas sobre el piso.
    insertChunk('https://bm25-only.example/', 0, 'fibra optica empresarial simetrica', vec(0.2));
    // Relleno vectorial entre medio para fijar el ranking coseno.
    const sims = [0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.25, 0.22];
    sims.forEach((s, i) => { insertChunk('https://filler.example/', i, `contenido de relleno número ${i}`, vec(s)); });

    const results = await hybridRetrieve('fibra optica empresarial', 3);

    const keys = results.map(r => r.key);
    expect(results.length).toBe(3);
    // El chunk solo-BM25 estaría FUERA de un top-3 puramente vectorial
    // (su coseno es el peor del pool); la fusión RRF lo mete.
    expect(keys).toContain('https://bm25-only.example/#0');
    expect(keys).toContain('https://vector-only.example/#0');
    // RRF determinista del escenario: BM25-only (rank 1 BM25 + rank 10 vec)
    // supera al solo-vectorial (rank 1 vec).
    expect(keys[0]).toBe('https://bm25-only.example/#0');
    expect(results[0].rrfScore!).toBeGreaterThan(results[1].rrfScore!);
  });

  it('devuelve [] sin candidatos (fail-closed: la tabla vacía)', async () => {
    expect(await hybridRetrieve('cualquier cosa', 3)).toEqual([]);
  });

  it('rama keyword-fallback: la tercera señal (keyword exacto) entra a la fusión', async () => {
    // Query y chunks en el espacio determinista keyword-fallback:v1: los
    // vectores SON los keyword-hash reales (sin provider). El escenario
    // arma rankings vectorial/BM25/overlap distintos entre sí, y el
    // rrfScore devuelto solo se explica si las TRES señales se sumaron.
    const query = 'fibra optica';
    pinnedQueryModel = KEYWORD_FALLBACK_MODEL;
    pinnedQueryEmbedding = keywordHashEmbedding(query).embedding;

    const contents: Array<[string, string]> = [
      ['https://kw.example/a', 'fibra fibra optica alpha gamma'],
      ['https://kw.example/b', 'optica optica optica bravo delta'],
      ['https://kw.example/m', 'optica optica juliett kilo'],
      ['https://kw.example/f1', 'fibra lima mike november'],
      ['https://kw.example/f2', 'fibra papa quebec romeo'],
      ['https://kw.example/f3', 'fibra sierra tango uniform'],
      ['https://kw.example/f4', 'fibra victor whisky xray'],
    ];
    contents.forEach(([source, content]) => {
      insertChunk(source, 0, content, keywordHashEmbedding(content).embedding, KEYWORD_FALLBACK_MODEL);
    });

    // Replico la fusión esperada con las funciones reales sobre los vectores
    // reales: cada rrfScore debe ser la suma de las TRES contribuciones.
    const cos = (a: number[], b: number[]) => {
      let dot = 0, na = 0, nb = 0;
      for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
      return dot / (Math.sqrt(na) * Math.sqrt(nb));
    };
    const pool = contents.map(([source, content]) => ({
      key: `${source}#0`,
      content,
      similarity: cos(pinnedQueryEmbedding, keywordHashEmbedding(content).embedding),
    }));
    // Todos sobre el piso 0.15 para que entren al pool (garantizado por
    // construcción: cada chunk contiene al menos un término de la query).
    for (const p of pool) expect(p.similarity).toBeGreaterThan(0.15);

    const vectorial = [...pool].sort((x, y) => y.similarity - x.similarity)
      .map(p => ({ key: p.key, score: p.similarity }));
    const bm25 = bm25Search(query, pool);
    const overlap = keywordOverlapRanking(query, pool);
    const expected = new Map<string, number>();
    const K = 60;
    [vectorial, bm25, overlap].forEach((ranking) => {
      ranking.forEach((entry, rank) => {
        expected.set(entry.key, (expected.get(entry.key) ?? 0) + 1 / (K + rank + 1));
      });
    });
    const expectedOrder = [...expected.entries()].sort((x, y) => y[1] - x[1]).map(([key]) => key);

    const results = await hybridRetrieve(query, 3);
    expect(results.map(r => r.key)).toEqual(expectedOrder.slice(0, 3));
    for (const r of results) {
      expect(r.rrfScore!).toBeCloseTo(expected.get(r.key)!, 10);
    }
    // Control de sanidad: la señal de overlap rankea primero al chunk 'a'
    // (2 términos distintos de la query); sin la tercera señal su score
    // sería estrictamente menor.
    const aOverlapRank = overlap.findIndex(e => e.key === 'https://kw.example/a#0');
    expect(aOverlapRank).toBe(0);
  });
});

describe('searchSiteContext con el flag rag_hybrid', () => {
  it('flag OFF: no toca hybridRetrieve y responde el camino actual', async () => {
    insertChunk('https://flag-off.example/', 0, 'fibra optica empresarial', vec(0.99));
    const out = await searchSiteContext('fibra optica', 2);
    expect(hybridRetrieveSpy).not.toHaveBeenCalled();
    expect(llmCalls.length).toBe(0);
    expect(out).toContain('[https://flag-off.example/]');
  });

  it('flag ON: pasa por hybridRetrieve y aplica el re-rank con LLM', async () => {
    insertChunk('https://flag-on.example/', 0, 'fibra optica empresarial', vec(0.99));
    setFeatureOverride('rag_hybrid', true);
    const out = await searchSiteContext('fibra optica', 2);
    expect(hybridRetrieveSpy).toHaveBeenCalledTimes(1);
    expect(hybridRetrieveSpy.mock.calls[0]).toEqual(['fibra optica', 2]);
    expect(llmCalls.length).toBe(1);
    expect(llmCalls[0].prompt).toContain('fibra optica');
    expect(out).toContain('[https://flag-on.example/]');
  });

  it('flag ON sin chunks: cae al fallback histórico sin romper', async () => {
    setFeatureOverride('rag_hybrid', true);
    const out = await searchSiteContext('cualquier cosa', 2);
    expect(hybridRetrieveSpy).toHaveBeenCalledTimes(1);
    expect(out).toBe(''); // mismo fallback de siempre: sin contexto, string vacío.
  });
});

describe('rerankWithLLM', () => {
  const candidates = [
    { key: 'a', source: 'https://a.example/', chunkIndex: 0, content: 'alpha', similarity: 0.9 },
    { key: 'b', source: 'https://b.example/', chunkIndex: 0, content: 'beta', similarity: 0.8 },
    { key: 'c', source: 'https://c.example/', chunkIndex: 0, content: 'gamma', similarity: 0.7 },
  ];

  it('si el LLM falla, el orden RRF queda intacto (fail-open)', async () => {
    llmShouldFail = true;
    const out = await rerankWithLLM('consulta', candidates);
    expect(out.map(c => c.key)).toEqual(['a', 'b', 'c']);
  });

  it('si el LLM responde índices, reordena top-10 a top-3', async () => {
    llmNextResponse = '3,1';
    const out = await rerankWithLLM('consulta', candidates);
    expect(out.map(c => c.key)).toEqual(['c', 'a']);
  });

  it('respuesta sin índices parseables deja el orden intacto', async () => {
    llmNextResponse = 'no tengo idea';
    const out = await rerankWithLLM('consulta', candidates);
    expect(out.map(c => c.key)).toEqual(['a', 'b', 'c']);
  });

  it('índices fuera de rango se descartan y queda el orden válido', async () => {
    llmNextResponse = '99,1';
    const out = await rerankWithLLM('consulta', candidates);
    expect(out.map(c => c.key)).toEqual(['a']);
  });

  it('índices duplicados no se repiten en el resultado', async () => {
    llmNextResponse = '2,2,2';
    const out = await rerankWithLLM('consulta', candidates);
    expect(out.map(c => c.key)).toEqual(['b']);
  });

  it('índice 0 (inválido, base 1) y fuera de rango dejan el orden intacto', async () => {
    llmNextResponse = '0,5';
    const out = await rerankWithLLM('consulta', candidates);
    expect(out.map(c => c.key)).toEqual(['a', 'b', 'c']);
  });

  it('lista vacía de candidatos devuelve [] sin llamar al LLM', async () => {
    const out = await rerankWithLLM('consulta', []);
    expect(out).toEqual([]);
    expect(llmCalls.length).toBe(0);
  });
});
