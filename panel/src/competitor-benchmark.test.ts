/**
 * competitor-benchmark.test.ts - Test suite for competitor benchmarking.
 *
 * Tests competitor CRUD, RSS post fetching, manual post import, hashtag and
 * engagement analytics, LLM-generated insights, and comparative benchmark
 * reports against the user's own published content.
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
 * beforeAll - Bootstrap the test environment with safe secrets.
 *
 * Ensures that encryption and session keys are set to long-enough values
 * before any module loads that depend on them, and silences panel logging
 * so test output stays readable.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
  process.env.PANEL_LOG_SILENT = '1';
});

/**
 * Mock the LLM module so AI insight tests run offline and deterministically.
 */
mock.module('./llm', () => ({
  generateContent: mock(() => Promise.resolve({
    success: true,
    text: 'Insights IA: el competidor prioriza contenido educativo sobre 5G y nube. Recomendación: crear guías comparativas y casos de uso.',
    provider: 'mock',
    model: 'mock',
  })),
  buildSystemPrompt: (content: string) => content || 'Sos un asistente de prueba.',
}));

/**
 * afterAll - Restore the real LLM module implementation after all tests finish.
 */
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

import { db } from './db';
import {
  addCompetitor,
  listCompetitors,
  deleteCompetitor,
  fetchCompetitorPosts,
  analyzeCompetitor,
  generateBenchmarkReport,
  importManualPosts,
  generateAiInsights,
  calculateEngagementScore,
  extractHashtags,
  parseRssXml,
  type Competitor,
} from './competitor-benchmark';
import { createCompetitorPost, getCompetitorPostsByCompetitor } from './db';

/**
 * Sample RSS 2.0 document used to exercise RSS parsing and fetch mocking.
 * Includes both RFC-2822 and ISO-8601 pubDates plus hashtag-bearing titles.
 */
const sampleRssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Competidor Blog</title>
    <item>
      <guid>https://example.com/1</guid>
      <title><![CDATA[5G en telecomunicaciones #5G #telecom]]></title>
      <link>https://example.com/1</link>
      <description><![CDATA[Análisis del impacto del 5G en redes empresariales.]]></description>
      <pubDate>Mon, 03 Aug 2026 12:00:00 GMT</pubDate>
    </item>
    <item>
      <guid>https://example.com/2</guid>
      <title>Nube híbrida para pymes #cloud #pymes</title>
      <link>https://example.com/2</link>
      <description>Guía de adopción de nube híbrida.</description>
      <pubDate>2026-08-02T12:00:00Z</pubDate>
    </item>
  </channel>
</rss>`;

/**
 * Reference to the real global fetch so we can restore it after each test.
 */
const originalFetch = globalThis.fetch;

/**
 * describe('competitor-benchmark') - Main test suite for the competitor benchmark module.
 */
describe('competitor-benchmark', () => {
  /**
   * beforeEach - Reset the in-memory database and restore the real fetch before every test.
   *
   * Removes rows from the competitor tables so each test starts from a known state
   * and undoes any globalThis.fetch mock left by a previous test.
   */
  beforeEach(() => {
    db.exec('DELETE FROM competitor_posts');
    db.exec('DELETE FROM competitors');
    // Own-content side of the report: publications left by other test files would change the counts.
    db.exec('DELETE FROM publications');
    globalThis.fetch = originalFetch;
  });

  /**
   * afterEach - Ensure fetch is restored even when a test throws.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /**
   * it('crea, lista y elimina competidores') - Verify full competitor lifecycle.
   */
  it('crea, lista y elimina competidores', () => {
    const c = addCompetitor({
      name: 'Competidor A',
      website: 'https://a.test',
      rssUrl: 'https://a.test/rss',
      socialHandles: { twitter: '@a', linkedin: 'company/a' },
      keywords: '5G, nube',
      notes: 'Notas',
    });
    expect(c.id).toBeGreaterThan(0);
    expect(c.name).toBe('Competidor A');
    expect(c.is_active).toBe(1);

    const all = listCompetitors();
    expect(all.length).toBe(1);
    expect(all[0].name).toBe('Competidor A');

    deleteCompetitor(c.id);
    expect(listCompetitors().length).toBe(0);
  });

  /**
   * it('extrae hashtags de texto') - Test hashtag extraction helper with and without input.
   */
  it('extrae hashtags de texto', () => {
    expect(extractHashtags('Hola #Mundo #test2026')).toEqual(['mundo', 'test2026']);
    expect(extractHashtags(null)).toEqual([]);
  });

  /**
   * it('calcula engagement score') - Verify engagement scoring across known input shapes.
   */
  it('calcula engagement score', () => {
    expect(calculateEngagementScore({ likeCount: 10, repostCount: 2, replyCount: 4 })).toBeGreaterThan(0);
    expect(calculateEngagementScore({ reactions: 0, shares: 0, comments: 0 })).toBeNull();
    expect(calculateEngagementScore(null)).toBeNull();
  });

  /**
   * it('parsea XML RSS') - Verify RSS XML parsing into normalized article objects.
   */
  it('parsea XML RSS', () => {
    const articles = parseRssXml(sampleRssXml);
    expect(articles).toHaveLength(2);
    expect(articles[0].guid).toBe('https://example.com/1');
    expect(articles[0].title).toContain('5G');
  });

  /**
   * it('fetch competitor posts usando RSS mockeado') - Verify RSS fetch, parse, and persistence flow.
   */
  it('fetch competitor posts usando RSS mockeado', async () => {
    const competitor = addCompetitor({ name: 'Blog Competidor', rssUrl: 'https://example.com/rss' });

    let fetchedUrl = '';
    (globalThis.fetch as any) = async (input: RequestInfo | URL) => {
      fetchedUrl = typeof input === 'string' ? input : input.toString();
      return new Response(sampleRssXml, { status: 200, headers: { 'Content-Type': 'application/rss+xml' } });
    };

    const result = await fetchCompetitorPosts(competitor);
    expect(result.success).toBe(true);
    expect(result.posts.length).toBe(2);
    expect(fetchedUrl).toBe('https://example.com/rss');

    const stored = getCompetitorPostsByCompetitor(competitor.id);
    expect(stored.length).toBe(2);
    expect(stored.some((p) => p.title?.includes('5G'))).toBe(true);
  });

  /**
   * it('devuelve posts manuales si no hay RSS') - Verify fallback to manually imported posts when no RSS URL exists.
   */
  it('devuelve posts manuales si no hay RSS', async () => {
    const competitor = addCompetitor({ name: 'Red Manual' });
    createCompetitorPost({
      competitor_id: competitor.id,
      title: 'Post manual',
      content: 'Contenido manual',
      network: 'linkedin',
    });
    const result = await fetchCompetitorPosts(competitor);
    expect(result.success).toBe(true);
    expect(result.manual).toBe(true);
    expect(result.posts.length).toBe(1);
  });

  /**
   * it('analiza competidor y devuelve métricas') - Verify aggregate competitor analytics.
   */
  it('analiza competidor y devuelve métricas', () => {
    const competitor = addCompetitor({ name: 'Análisis Test' });
    createCompetitorPost({
      competitor_id: competitor.id,
      title: 'Post 5G #5g',
      content: 'Contenido sobre 5G y telecomunicaciones',
      network: 'blog',
      engagement_estimate: 75,
      hashtags: ['5g'],
      published_at: '2026-08-03T12:00:00Z',
    });
    createCompetitorPost({
      competitor_id: competitor.id,
      title: 'Post nube #cloud',
      content: 'Contenido sobre nube híbrida',
      network: 'blog',
      engagement_estimate: 60,
      hashtags: ['cloud'],
      published_at: '2026-08-02T12:00:00Z',
    });

    const analysis = analyzeCompetitor(competitor.id);
    expect(analysis.totalPosts).toBe(2);
    expect(analysis.avgEngagement).toBe(67.5);
    expect(analysis.topHashtags.length).toBeGreaterThanOrEqual(2);
    expect(analysis.topThemes.some((t) => t.theme === 'telecomunicaciones' || t.theme === 'hibrida')).toBe(true);
    expect(analysis.bestPosts[0].engagement_estimate).toBe(75);
    expect(analysis.postingFrequency.postsPerWeek).not.toBeNull();
  });

  /**
   * it('genera insights con LLM mockeado') - Verify rule-based and LLM-generated insights.
   */
  it('genera insights con LLM mockeado', async () => {
    const competitor = addCompetitor({ name: 'Insight Test' });
    createCompetitorPost({
      competitor_id: competitor.id,
      title: 'Post 5G',
      content: '5G y nube',
      network: 'blog',
      engagement_estimate: 80,
    });
    const analysis = analyzeCompetitor(competitor.id, { includeInsights: true });
    expect(analysis.insights).toContain('Volumen');

    const aiInsights = await generateAiInsights(analysis);
    expect(aiInsights).toContain('Insights IA');
  });

  /**
   * it('importa posts manuales') - Verify bulk import of manual competitor posts.
   */
  it('importa posts manuales', () => {
    const competitor = addCompetitor({ name: 'Import Test' });
    const { saved, errors } = importManualPosts(competitor.id, [
      { title: 'Manual 1', content: 'Contenido #ia', network: 'linkedin', engagementEstimate: 45 },
      { title: 'Manual 2', content: 'Otro contenido #5g' },
    ]);
    expect(saved).toBe(2);
    expect(errors.length).toBe(0);
    const posts = getCompetitorPostsByCompetitor(competitor.id);
    expect(posts.length).toBe(2);
    expect(posts.some((p) => JSON.parse(p.hashtags).includes('ia'))).toBe(true);
  });

  /**
   * it('genera reporte comparativo') - Verify the comparative benchmark report against own content.
   */
  it('genera reporte comparativo', async () => {
    const competitor = addCompetitor({ name: 'Report Test' });
    createCompetitorPost({
      competitor_id: competitor.id,
      title: 'Post del competidor',
      content: 'Tema novedoso que no tenemos',
      network: 'blog',
      engagement_estimate: 90,
    });

    // Insert minimal own content so the report can compare competitor posts against publications.
    const draftResult = db.prepare(`INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, 'post', 'published')`).run('Nuestro post', 'Contenido propio');
    db.prepare(`INSERT INTO publications (draft_id, channel, status) VALUES (?, 'blog', 'success')`).run(Number(draftResult.lastInsertRowid));

    const report = await generateBenchmarkReport([competitor.id]);
    expect(report.competitors.length).toBe(1);
    expect(report.comparison.totalCompetitorPosts).toBe(1);
    expect(report.own.totalPublications).toBe(1);
    expect(report.comparison.topicSuggestions.length).toBeGreaterThan(0);
  });
});
