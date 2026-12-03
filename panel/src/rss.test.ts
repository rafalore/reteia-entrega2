/**
 * rss.test.ts - Test suite for RSS feed ingestion and draft generation.
 *
 * Covers RSS XML parsing, feed fetching, keyword filtering, LLM-based draft
 * generation, batch feed processing, deduplication by GUID, and persistence
 * of new items even when LLM generation fails.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll, afterEach, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };

/**
 * beforeAll - Ensures required secrets are present before any tests run.
 *
 * The database and session middleware require sufficiently long encryption
 * keys; this guard avoids runtime failures when tests are executed without
 * a populated environment.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

/* Replace the LLM module with a deterministic mock so draft generation is fast and predictable. */
mock.module('./llm', () => ({
  generateContent: mock(() => Promise.resolve({
    success: true,
    text: JSON.stringify({
      title: 'Resumen de noticia',
      content: 'Este es el contenido adaptado al tono de marca.',
    }),
    provider: 'mock',
    model: 'mock',
  })),
}));

/**
 * afterAll - Restores the real LLM module once the test suite finishes.
 *
 * This prevents the mock from leaking into other test files that may run
 * in the same process afterwards.
 */
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

import { db } from './db';
import {
  createRssFeed,
  deleteRssFeed,
  listRssFeeds,
  listRssItems,
  getRssItemByGuid,
} from './db';
import {
  parseRssXml,
  fetchRssFeed,
  articleMatchesKeywords,
  generateDraftFromRssItem,
  processRssFeeds,
  processRssFeedById,
  type RssArticle,
} from './rss';

const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Test Feed</title>
    <item>
      <guid>https://example.com/1</guid>
      <title><![CDATA[Noticia de IA en Argentina]]></title>
      <link>https://example.com/1</link>
      <description><![CDATA[Una empresa argentina lanza un nuevo modelo de IA.]]></description>
      <pubDate>Mon, 04 Aug 2026 12:00:00 GMT</pubDate>
    </item>
    <item>
      <guid>https://example.com/2</guid>
      <title>Actualización del mercado</title>
      <link>https://example.com/2</link>
      <description>Resumen semanal.</description>
      <pubDate>Mon, 03 Aug 2026 12:00:00 GMT</pubDate>
    </item>
  </channel>
</rss>`;

const originalFetch = globalThis.fetch;

/**
 * describe - Groups tests for the RSS ingestion and draft-generation module.
 *
 * Exercises parsing, fetching, keyword filtering, LLM-driven draft creation,
 * batch and per-feed processing, deduplication, and failure handling.
 */
describe('rss module', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * beforeEach - Resets database state and installs a deterministic fetch mock.
   *
   * Removes any rss_items and rss_feeds rows left by previous tests, clears the
   * request spy, and overrides globalThis.fetch to return the static sample XML.
   */
  beforeEach(() => {
    db.prepare('DELETE FROM rss_items').run();
    db.prepare('DELETE FROM rss_feeds').run();
    fetchCalls = [];
    (globalThis.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(sampleXml, { status: 200, headers: { 'Content-Type': 'application/rss+xml' } });
    };
  });

  /**
   * afterEach - Restores the original global fetch implementation.
   *
   * This isolates the test suite from other tests that may rely on the real
   * fetch or on a different mock configuration.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /**
   * it - Verifies that parseRssXml extracts articles from a basic RSS 2.0 feed.
   *
   * Checks the parser handles CDATA wrappers, produces the expected article
   * count, and preserves GUID, title, and description fields.
   */
  it('parsea items de un XML RSS básico', () => {
    const articles = parseRssXml(sampleXml);
    expect(articles).toHaveLength(2);
    expect(articles[0].guid).toBe('https://example.com/1');
    expect(articles[0].title).toBe('Noticia de IA en Argentina');
    expect(articles[0].description).toContain('empresa argentina');
  });

  /**
   * it - Confirms fetchRssFeed performs an HTTP request and returns parsed articles.
   *
   * Uses the mocked global fetch to assert the target URL is requested exactly
   * once and the resulting article list has the expected length.
   */
  it('fetchRssFeed realiza el request correcto', async () => {
    const articles = await fetchRssFeed('https://example.com/feed.xml');
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe('https://example.com/feed.xml');
    expect(articles).toHaveLength(2);
  });

  /**
   * it - Validates keyword matching logic against article title and description.
   *
   * Covers matching a single keyword, matching any keyword in a comma-separated
   * list, rejecting non-matching keywords, and treating an empty filter as a
   * pass-through.
   */
  it('filtra artículos por keywords', () => {
    const article: RssArticle = {
      guid: 'a',
      title: 'IA en telecomunicaciones',
      link: 'https://a.test',
      description: 'Novedades del sector',
      pubDate: '',
    };
    expect(articleMatchesKeywords(article, 'IA')).toBe(true);
    expect(articleMatchesKeywords(article, 'telecomunicaciones, nube')).toBe(true);
    expect(articleMatchesKeywords(article, 'cripto')).toBe(false);
    expect(articleMatchesKeywords(article, '')).toBe(true);
  });

  /**
   * it - Verifies generateDraftFromRssItem produces a content draft via the LLM.
   *
   * Creates an RSS feed and article, invokes draft generation, and asserts the
   * returned draft contains the mocked LLM title, adapted content, and the
   * article content type.
   */
  it('genera un borrador desde un artículo usando el LLM', async () => {
    const feed = createRssFeed({ name: 'Test', url: 'https://a.test', defaultChannel: 'blog', defaultTone: 'professional' });
    const article: RssArticle = {
      guid: 'g1',
      title: 'Título original',
      link: 'https://a.test/1',
      description: 'Descripción original',
      pubDate: new Date().toISOString(),
    };
    const draft = await generateDraftFromRssItem(article, feed);
    expect(draft.title).toBe('Resumen de noticia');
    expect(draft.content).toContain('contenido adaptado');
    expect(draft.content_type).toBe('article');
  });

  /**
   * it - Confirms processRssFeeds discovers active feeds and creates drafts for matches.
   *
   * One article contains the keyword filter term while the other does not, so
   * the result should contain one processed draft and one ignored item.
   */
  it('procesa un feed activo y crea borradores para items que coinciden', async () => {
    createRssFeed({
      name: 'Tech Feed',
      url: 'https://tech.test/rss',
      keywordsFilter: 'IA',
      checkIntervalMinutes: 60,
      defaultChannel: 'blog',
      defaultTone: 'professional',
    });

    const result = await processRssFeeds();
    expect(result.feedsProcessed).toBe(1);
    expect(result.draftsCreated).toBe(1);

    const items = listRssItems();
    expect(items.length).toBe(2);
    const processed = items.find(i => i.status === 'processed');
    const ignored = items.find(i => i.status === 'ignored');
    expect(processed).toBeTruthy();
    expect(ignored).toBeTruthy();
    expect(processed!.draft_id).toBeGreaterThan(0);
  });

  /**
   * it - Verifies processRssFeedById processes a single feed on demand.
   *
   * With an empty keyword filter, both sample articles should match and become
   * processed drafts regardless of the configured check interval.
   */
  it('procesa un feed específico por ID ignorando el intervalo', async () => {
    const feed = createRssFeed({
      name: 'Marketing Feed',
      url: 'https://mkt.test/rss',
      keywordsFilter: '',
      checkIntervalMinutes: 60,
      defaultChannel: 'linkedin_personal',
      defaultTone: 'ventas',
    });

    const result = await processRssFeedById(feed.id);
    expect(result.articlesFound).toBe(2);
    expect(result.draftsCreated).toBe(2);

    const items = listRssItems({ feedId: feed.id });
    expect(items.length).toBe(2);
    expect(items.every(i => i.status === 'processed')).toBe(true);
  });

  /**
   * it - Ensures the same feed run twice does not insert duplicate RSS items.
   *
   * GUIDs must be unique per feed; reprocessing the same feed should leave the
   * persisted item count unchanged.
   */
  it('no duplica artículos por GUID', async () => {
    const feed = createRssFeed({ name: 'Dup Feed', url: 'https://dup.test/rss', keywordsFilter: 'nada' });
    await processRssFeedById(feed.id);
    await processRssFeedById(feed.id);
    const items = listRssItems({ feedId: feed.id });
    expect(items.length).toBe(2);
  });

  /**
   * it - Confirms RSS items are persisted even when LLM draft generation fails.
   *
   * The article should still be stored with an error status so operators can
   * inspect and retry later instead of losing the item entirely.
   */
  it('persiste el artículo como new aunque falle el LLM', async () => {
    const feed = createRssFeed({ name: 'Fail Feed', url: 'https://fail.test/rss', keywordsFilter: 'IA' });
    (globalThis.fetch as any) = async () => new Response(sampleXml, { status: 200 });

    // Re-mock the LLM module for a single call to simulate a generation failure.
    const { generateContent } = await import('./llm');
    (generateContent as any).mockImplementationOnce(() => Promise.resolve({ success: false, text: '', provider: 'mock', model: 'mock', error: 'timeout' }));

    await processRssFeedById(feed.id);
    const item = getRssItemByGuid(feed.id, 'https://example.com/1');
    expect(item).toBeTruthy();
    expect(item!.status).toBe('error');
  });
});

// SSRF 1013: feed fetch is pinned + redirects re-validated per hop.
describe('fetchRssFeed SSRF redirects (1013)', () => {
  const savedEnv = process.env.NODE_ENV;
  const realFetch = globalThis.fetch;
  afterEach(() => { process.env.NODE_ENV = savedEnv; globalThis.fetch = realFetch; });

  it('follows a public redirect and blocks a redirect to metadata', async () => {
    process.env.NODE_ENV = 'development'; // guard enforced; IP literals need no DNS
    const calls: string[] = [];
    globalThis.fetch = (async (u: string, init: RequestInit) => {
      calls.push(String(u));
      expect(init.redirect).toBe('manual');
      if (String(u) === 'http://8.8.8.8/feed') return new Response(null, { status: 301, headers: { location: 'http://1.1.1.1/rss' } });
      if (String(u) === 'http://1.1.1.1/rss') return new Response(sampleXml, { status: 200 });
      return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
    }) as unknown as typeof fetch;
    expect(await fetchRssFeed('http://8.8.8.8/feed')).toHaveLength(2);
    await expect(fetchRssFeed('http://9.9.9.9/evil')).rejects.toThrow('URL no permitida');
    expect(calls).toEqual(['http://8.8.8.8/feed', 'http://1.1.1.1/rss', 'http://9.9.9.9/evil']);
  });
});
