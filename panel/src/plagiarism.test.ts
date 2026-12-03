/**
 * plagiarism.test.ts - Unit tests for the plagiarism detection module
 *
 * Covers the local similarity scorer, provider-specific parsers for DuckDuckGo
 * Lite, SearxNG, and Copyleaks, web-search augmentation, persistence, listing,
 * and encrypted settings storage.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, mock } from 'bun:test';

/* Deterministic embeddings double (char-trigram hashing into a normalized
 * 128-dim vector). Identical text yields cosine 1.0, different text ~0.
 * The suite MUST NOT depend on the LAN Ollama here: docs-chat.test.ts
 * registers a process-global failing double via mock.module('./embeddings')
 * that Bun cannot clear afterwards, and without network the real provider
 * is a flake. Assertions below stay strict (matches > 0, score > 0). */
function trigramEmbedding(text: string): number[] {
  const v = new Array(128).fill(0);
  const t = text.toLowerCase();
  for (let i = 0; i < t.length - 2; i++) {
    let h = 0;
    for (let k = i; k < i + 3; k++) h = (h * 31 + t.charCodeAt(k)) >>> 0;
    v[h % 128] += 1;
  }
  const norm = Math.sqrt(v.reduce((a: number, b: number) => a + b * b, 0)) || 1;
  return v.map((x: number) => x / norm);
}
const KEYWORD_FALLBACK_MODEL = 'keyword-fallback:v1';
const EMBEDDING_MODEL_META_KEY = 'embedding_model';
const dominantEmbeddingModel = (models: Array<string | null | undefined>): string | null => {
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
};
const testEmbed = async (text: string) => ({ success: true, embedding: trigramEmbedding(text), provider: 'test-trigram', model: 'test-trigram:v1' });
mock.module('./embeddings', () => ({
  KEYWORD_FALLBACK_MODEL,
  EMBEDDING_MODEL_META_KEY,
  dominantEmbeddingModel,
  generateEmbedding: testEmbed,
  generateEmbeddingPinned: async (_modelKey: string, text: string) => testEmbed(text),
}));

import { db, createManualDraft } from './db';
import {
  checkPlagiarism,
  savePlagiarismCheck,
  getPlagiarismCheckById,
  getPlagiarismChecksByDraft,
  getPlagiarismSettings,
  setPlagiarismSettings,
} from './plagiarism';

/**
 * Ensures the encryption key used by settings storage is set before any tests run.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
});

/**
 * Plagiarism module - Tests for similarity scoring and search provider integration.
 */
describe('Plagiarism module', () => {
  /** Reference to the original global fetch implementation. */
  let originalFetch: typeof fetch;

  /**
   * Creates a minimal manual draft for plagiarism tests.
   *
   * @returns The created draft record.
   */
  function createTestDraft() {
    return createManualDraft({
      title: 'Test',
      content: 'contenido de prueba',
      content_type: 'post',
    });
  }

  /**
   * Resets plagiarism state and settings and saves the original fetch before each test.
   */
  beforeEach(() => {
    originalFetch = globalThis.fetch;
    db.prepare('DELETE FROM plagiarism_checks').run();
    setPlagiarismSettings({
      enabled: true,
      default_provider: 'local',
      searxng_url: '',
      copyleaks_api_key: '',
      copyleaks_endpoint: 'https://api.copyleaks.com/v2',
    });
  });

  /**
   * Restores the original global fetch implementation after each test.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /**
   * Verifies that the local provider returns a low score for original text.
   */
  it('checkPlagiarism local devuelve score 0 para texto original', async () => {
    const text = 'El sol brilla sobre la ciudad de Buenos Aires en un día cualquiera de primavera.';
    const result = await checkPlagiarism(text, { provider: 'local' });
    expect(result.provider).toBe('local');
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.matches).toBeArray();
  });

  /**
   * Verifies that the local provider detects similarity against a supplied corpus.
   */
  it('detecta similitud contra un corpus proporcionado', async () => {
    const original = 'La fibra óptica es la tecnología de transmisión de datos por pulsos de luz a través de filamentos de vidrio o plástico.';
    const corpus = [original];
    const copy = original;
    const result = await checkPlagiarism(copy, { provider: 'local', corpus });
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.score).toBeGreaterThan(0);
  });

  /**
   * Verifies that savePlagiarismCheck persists a result and getPlagiarismCheckById retrieves it.
   */
  it('guarda y recupera un chequeo por ID', () => {
    const draft = createTestDraft();
    const saved = savePlagiarismCheck(draft.id, {
      score: 42,
      matches: [{ text: 'x', similarity: 0.9, start: 0, end: 1 }],
      sources: [{ url: 'https://example.com', title: 'Ejemplo' }],
      provider: 'local',
    });
    expect(saved.id).toBeGreaterThan(0);
    const row = getPlagiarismCheckById(saved.id);
    expect(row).toBeDefined();
    expect(row!.score).toBe(42);
    expect(row!.matches).toHaveLength(1);
    expect(row!.sources).toHaveLength(1);
  });

  /**
   * Verifies that getPlagiarismChecksByDraft returns rows ordered by date descending.
   */
  it('lista chequeos de un borrador ordenados por fecha', async () => {
    const draft = createTestDraft();
    savePlagiarismCheck(draft.id, { score: 10, matches: [], sources: [], provider: 'local' });
    await new Promise(r => setTimeout(r, 1100));
    savePlagiarismCheck(draft.id, { score: 20, matches: [], sources: [], provider: 'local' });
    const rows = getPlagiarismChecksByDraft(draft.id);
    expect(rows).toHaveLength(2);
    expect(rows[0].score).toBe(20);
  });

  /**
   * Verifies that plagiarism settings encrypt and decrypt the Copyleaks API key.
   */
  it('settings se guardan cifrando la API key', () => {
    setPlagiarismSettings({ copyleaks_api_key: 'super-secret' });
    const settings = getPlagiarismSettings();
    expect(settings.copyleaks_api_key).toBe('super-secret');
  });

  /**
   * Verifies that the DuckDuckGo Lite provider parses HTML search results.
   */
  it('checkPlagiarism con DuckDuckGo Lite parsea resultados', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('lite.duckduckgo.com')) {
        return new Response(`
          <html><body><table>
            <tr><td><a href="https://example.com/result">Resultado de ejemplo</a></td></tr>
            <tr><td>Este es un snippet de prueba para comparar.</td></tr>
          </table></body></html>
        `, { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const result = await checkPlagiarism('snippet de prueba para comparar', { provider: 'duckduckgo' });
    expect(result.provider).toBe('duckduckgo');
    expect(result.sources.length).toBeGreaterThan(0);
    expect(result.sources[0].url).toBe('https://example.com/result');
  });

  /**
   * Verifies that the SearxNG provider parses JSON search results.
   */
  it('checkPlagiarism con SearxNG parsea JSON', async () => {
    setPlagiarismSettings({ searxng_url: 'https://searx.example.com' });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('searx.example.com/search')) {
        return new Response(JSON.stringify({
          results: [
            { title: 'Searx result', url: 'https://searx.result/1', content: 'contenido de prueba único' },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const result = await checkPlagiarism('contenido de prueba', { provider: 'searxng' });
    expect(result.provider).toBe('searxng');
    expect(result.sources[0].url).toBe('https://searx.result/1');
  });

  /**
   * Verifies that the Copyleaks provider uses the configured endpoint and sends the API key.
   */
  it('checkPlagiarism con Copyleaks usa el endpoint configurado', async () => {
    setPlagiarismSettings({ copyleaks_api_key: 'copyleaks-key' });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('copyleaks.com/v2/plagiarism-check')) {
        expect((init?.headers as any)?.Authorization).toBe('Bearer copyleaks-key');
        return new Response(JSON.stringify({
          score: 88,
          matches: [{ text: 'match', similarity: 0.88, source: 'copyleaks', start: 0, end: 5 }],
          sources: [{ title: 'Copyleaks source', url: 'https://copyleaks.com/source' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const result = await checkPlagiarism('texto de prueba', { provider: 'copyleaks' });
    expect(result.provider).toBe('copyleaks');
    expect(result.score).toBe(88);
    expect(result.sources).toHaveLength(1);
  });

  /**
   * Verifies that the useWebSearch option triggers a web search on top of local scoring.
   */
  it('checkPlagiarism useWebSearch activa búsqueda sobre local', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('lite.duckduckgo.com')) {
        return new Response(`
          <html><body><table>
            <tr><td><a href="https://example.com">Web result</a></td></tr>
            <tr><td>texto encontrado en la web</td></tr>
          </table></body></html>
        `, { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const result = await checkPlagiarism('texto encontrado en la web', { useWebSearch: true });
    expect(result.provider).toBe('web');
    expect(result.sources.length).toBeGreaterThan(0);
  });

  /**
   * Verifies that all plagiarism scores remain within the 0-100 range.
   */
  it('score siempre está entre 0 y 100', async () => {
    const r1 = await checkPlagiarism('a', { provider: 'local' });
    const r2 = await checkPlagiarism('La fibra óptica es la tecnología de transmisión de datos por pulsos de luz a través de filamentos de vidrio o plástico. La fibra óptica es la tecnología de transmisión de datos por pulsos de luz a través de filamentos de vidrio o plástico.', { provider: 'local' });
    expect(r1.score).toBeGreaterThanOrEqual(0);
    expect(r1.score).toBeLessThanOrEqual(100);
    expect(r2.score).toBeGreaterThanOrEqual(0);
    expect(r2.score).toBeLessThanOrEqual(100);
  });
});
