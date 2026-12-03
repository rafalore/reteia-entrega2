/**
 * research.test.ts - Unit tests for the research module
 *
 * Validates query dispatch across multiple search providers (DuckDuckGo Lite,
 * SearxNG, Tavily, SerpAPI, Firecrawl), provider fallback, citation storage,
 * research query persistence, encrypted settings, and APA/MLA citation formatting.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import { db, createManualDraft } from './db';
import {
  researchTopic,
  generateCitedDraft,
  saveCitation,
  getCitationById,
  getCitationsByDraft,
  deleteCitation,
  saveResearchQuery,
  getResearchQueriesByDraft,
  getResearchSettings,
  setResearchSettings,
  formatCitation,
} from './research';

/**
 * Ensures the encryption key used by settings storage is set before any tests run.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
});

/**
 * Research module - Tests for search provider integration and citation management.
 */
describe('Research module', () => {
  /** Reference to the original global fetch implementation. */
  let originalFetch: typeof fetch;

  /**
   * Creates a minimal manual draft for research tests.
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
   * Resets research-related tables and settings before each test.
   */
  beforeEach(() => {
    originalFetch = globalThis.fetch;
    db.prepare('DELETE FROM citations').run();
    db.prepare('DELETE FROM research_queries').run();
    setResearchSettings({
      default_provider: 'duckduckgo',
      searxng_url: '',
      tavily_api_key: '',
      serpapi_api_key: '',
      firecrawl_api_key: '',
      firecrawl_endpoint: 'https://api.firecrawl.dev/v1',
    });
  });

  /**
   * Restores the original global fetch implementation after each test.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /**
   * Verifies that researchTopic parses DuckDuckGo Lite HTML search results.
   */
  it('researchTopic con DuckDuckGo Lite parsea resultados', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('lite.duckduckgo.com')) {
        return new Response(`
          <html><body><table>
            <tr><td><a href="https://example.com/ddg">DuckDuckGo Result</a></td></tr>
            <tr><td>Resumen de DuckDuckGo para la consulta.</td></tr>
          </table></body></html>
        `, { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const sources = await researchTopic('consulta de prueba', { provider: 'duckduckgo', limit: 3 });
    expect(sources.length).toBeGreaterThan(0);
    expect(sources[0].provider).toBe('duckduckgo');
    expect(sources[0].url).toBe('https://example.com/ddg');
  });

  /**
   * Verifies that researchTopic parses SearxNG JSON search results.
   */
  it('researchTopic con SearxNG parsea JSON', async () => {
    setResearchSettings({ searxng_url: 'https://searx.example.com' });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('searx.example.com/search')) {
        return new Response(JSON.stringify({
          results: [
            { title: 'Searx', url: 'https://searx.test/1', content: 'resultado searx' },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const sources = await researchTopic('searx', { provider: 'searxng' });
    expect(sources[0].provider).toBe('searxng');
    expect(sources[0].url).toBe('https://searx.test/1');
  });

  /**
   * Verifies that researchTopic sends the Tavily API key in the request body.
   */
  it('researchTopic con Tavily envía api_key', async () => {
    setResearchSettings({ tavily_api_key: 'tvly-test' });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('api.tavily.com/search')) {
        const body = JSON.parse(String(init?.body));
        expect(body.api_key).toBe('tvly-test');
        return new Response(JSON.stringify({
          results: [{ title: 'Tavily', url: 'https://tavily.test/1', content: 'tavily result' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const sources = await researchTopic('tavily query', { provider: 'tavily' });
    expect(sources[0].provider).toBe('tavily');
  });

  /**
   * Verifies that researchTopic parses SerpAPI organic_results entries.
   */
  it('researchTopic con SerpAPI parsea organic_results', async () => {
    setResearchSettings({ serpapi_api_key: 'serp-test' });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('serpapi.com/search')) {
        return new Response(JSON.stringify({
          organic_results: [{ title: 'Serp', link: 'https://serp.test/1', snippet: 'serp result' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const sources = await researchTopic('serp query', { provider: 'serpapi' });
    expect(sources[0].provider).toBe('serpapi');
    expect(sources[0].url).toBe('https://serp.test/1');
  });

  /**
   * Verifies that researchTopic parses Firecrawl data/results and sends the API key.
   */
  it('researchTopic con Firecrawl parsea data/results', async () => {
    setResearchSettings({ firecrawl_api_key: 'fc-test' });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('api.firecrawl.dev/v1/search')) {
        expect((init?.headers as any)?.Authorization).toBe('Bearer fc-test');
        return new Response(JSON.stringify({
          data: [{ title: 'Firecrawl', url: 'https://firecrawl.test/1', markdown: 'firecrawl markdown' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const sources = await researchTopic('firecrawl query', { provider: 'firecrawl' });
    expect(sources[0].provider).toBe('firecrawl');
  });

  /**
   * Verifies that researchTopic falls back to the next provider when the default fails.
   */
  it('hace fallback al siguiente provider si el primero falla', async () => {
    const draft = createTestDraft();
    setResearchSettings({ default_provider: 'searxng' });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('searx.example.com')) {
        return new Response('error', { status: 500 });
      }
      if (url.includes('lite.duckduckgo.com')) {
        return new Response(`
          <html><body><table>
            <tr><td><a href="https://fallback.test">Fallback</a></td></tr>
          </table></body></html>
        `, { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const sources = await researchTopic('fallback', { draftId: draft.id });
    expect(sources.length).toBeGreaterThan(0);
  });

  /**
   * Verifies that generateCitedDraft produces text with [citation:N] markers.
   */
  it('generateCitedDraft genera texto con marcadores [citation:N]', async () => {
    const sources = [
      { title: 'Fuente 1', url: 'https://f1.test', snippet: 'Snippet uno', provider: 'test' },
      { title: 'Fuente 2', url: 'https://f2.test', snippet: 'Snippet dos', provider: 'test' },
    ];
    const draft = await generateCitedDraft('Tema de prueba', sources, { format: 'article' });
    expect(draft.text).toContain('[citation:1]');
    expect(draft.text).toContain('[citation:2]');
    expect(draft.sources).toHaveLength(2);
  });

  /**
   * Verifies the save/list/delete lifecycle for citations.
   */
  it('guarda, lista y elimina citas', () => {
    const draft = createTestDraft();
    const source = { title: 'Cita', url: 'https://cita.test', snippet: 'texto', provider: 'test' };
    const saved = saveCitation(draft.id, source, 'APA');
    expect(saved.id).toBeGreaterThan(0);
    expect(getCitationById(saved.id)?.format).toBe('APA');
    expect(getCitationsByDraft(draft.id)).toHaveLength(1);
    deleteCitation(saved.id);
    expect(getCitationsByDraft(draft.id)).toHaveLength(0);
  });

  /**
   * Verifies that saveResearchQuery persists queries and results for a draft.
   */
  it('guarda y recupera consultas de investigación', () => {
    const draft = createTestDraft();
    const sources = [{ title: 'Q', url: 'https://q.test', snippet: 's', provider: 'test' }];
    saveResearchQuery(draft.id, 'query test', 'duckduckgo', sources);
    const queries = getResearchQueriesByDraft(draft.id);
    expect(queries).toHaveLength(1);
    expect(queries[0].query).toBe('query test');
    expect(queries[0].results).toHaveLength(1);
  });

  /**
   * Verifies that research settings encrypt and decrypt provider API keys.
   */
  it('settings cifran y descifran API keys', () => {
    setResearchSettings({ tavily_api_key: 'tvly-secret', serpapi_api_key: 'serp-secret' });
    const settings = getResearchSettings();
    expect(settings.tavily_api_key).toBe('tvly-secret');
    expect(settings.serpapi_api_key).toBe('serp-secret');
  });

  /**
   * Verifies that formatCitation produces APA and MLA formatted strings.
   */
  it('formatCitation genera APA y MLA', () => {
    const source = { title: 'Título', url: 'https://t.test', snippet: 's', provider: 'test' };
    const apa = formatCitation(source, 'APA');
    const mla = formatCitation(source, 'MLA');
    expect(apa).toContain('Título');
    expect(apa).toContain('https://t.test');
    expect(mla).toContain('Título');
    expect(mla).toContain('Web.');
  });
});
