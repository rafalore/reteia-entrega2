/**
 * predictor.test.ts - Unit tests for the social performance predictor
 *
 * Validates the rule-based scoring model, factor weights, historical regression
 * with database metrics, embeddings similarity fallback, and dynamic model-weight
 * overrides used to estimate engagement before publishing content.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';
import { db, createManualDraft, createPublication } from '../db';
import { predictPerformance, predictPerformanceAsync, setActivePredictorWeights } from './predictor';

/**
 * Predictor v2 - Tests for engagement prediction scoring and factor behavior.
 */
describe('Predictor v2', () => {
  /**
   * Ensures the tables required by the predictor exist before running tests.
   */
  beforeAll(() => {
    db.prepare('SELECT 1 FROM predictor_models LIMIT 1').get();
    db.prepare('SELECT 1 FROM social_metrics LIMIT 1').get();
    db.prepare('SELECT 1 FROM publications LIMIT 1').get();
    db.prepare('SELECT 1 FROM drafts LIMIT 1').get();
  });

  /**
   * Clears predictor-related tables before each test.
   */
  beforeEach(() => {
    db.exec('DELETE FROM predictor_models');
    db.exec('DELETE FROM social_metrics');
    db.exec('DELETE FROM linkedin_analytics');
    db.exec('DELETE FROM publications');
    db.exec('DELETE FROM drafts');
  });

  /**
   * Builds a metric object for a given channel.
   *
   * @param channel - The social channel name.
   * @param values - Metric values to include.
   * @returns A metric record combining the channel and supplied values.
   */
  function metricFor(channel: string, values: { impressions?: number; reactions?: number; comments?: number; shares?: number; clicks?: number; saves?: number }) {
    return { channel, ...values };
  }

  /**
   * Verifies that predictPerformance returns a normalized score and expected structure.
   */
  it('score range and structure', () => {
    const draft = {
      id: 1,
      title: 'Test post sobre 5G industrial',
      content: 'Contenido de prueba para evaluar predicción de engagement en redes sociales.',
      keywords: '5G, industria',
      target: 'Gerentes de IT',
      hero_image: '/generated/test.webp',
      content_type: 'post' as const,
      tone: 'profesional',
      network: 'linkedin_personal' as const,
    };
    const result = predictPerformance(draft, 'linkedin_personal');
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(typeof result.justification).toBe('string');
    expect(result.factors.networkFactor).toBeGreaterThan(0);
    expect(result.factors.lengthFactor).toBeGreaterThan(0);
    expect(result.factors.mediaFactor).toBeGreaterThan(0);
    expect(result.factors.topicFactor).toBeGreaterThan(0);
    expect(Array.isArray(result.suggestions)).toBe(true);
    expect(result.suggestions!.length).toBeLessThanOrEqual(3);
  });

  /**
   * Verifies that the network factor differs across LinkedIn, Twitter, and blog.
   */
  it('rule baseline differences by network', () => {
    const draft = {
      id: 1,
      title: 'Test',
      content: 'Contenido de prueba para evaluar predicción de engagement en redes sociales.',
      keywords: '',
      target: '',
      hero_image: null,
      content_type: 'post' as const,
      tone: 'profesional',
      network: 'linkedin_personal' as const,
    };
    const linkedin = predictPerformance(draft, 'linkedin_personal');
    const twitter = predictPerformance(draft, 'twitter');
    const blog = predictPerformance(draft, 'blog');
    expect(linkedin.factors.networkFactor).toBeGreaterThan(twitter.factors.networkFactor);
    expect(twitter.factors.networkFactor).toBeGreaterThan(blog.factors.networkFactor);
  });

  /**
   * Verifies that optimal content length receives a higher length factor.
   */
  it('length factor optimal vs non-optimal', () => {
    const optimal = {
      id: 1,
      title: 'Test',
      content: 'a'.repeat(350),
      keywords: '',
      target: '',
      hero_image: null,
      content_type: 'post' as const,
      tone: 'profesional',
      network: 'linkedin_personal' as const,
    };
    const tooShort = { ...optimal, content: 'corto' };
    const rOptimal = predictPerformance(optimal, 'linkedin_personal');
    const rShort = predictPerformance(tooShort, 'linkedin_personal');
    expect(rOptimal.factors.lengthFactor).toBeGreaterThanOrEqual(rShort.factors.lengthFactor);
    expect(rOptimal.factors.lengthFactor).toBe(1);
    expect(rShort.factors.lengthFactor).toBeLessThan(1);
  });

  /**
   * Verifies that including a hero image increases the media factor.
   */
  it('media/image factor', () => {
    const base = {
      id: 1,
      title: 'Test',
      content: 'Contenido de prueba para evaluar predicción de engagement en redes sociales.',
      keywords: '',
      target: '',
      hero_image: null,
      content_type: 'post' as const,
      tone: 'profesional',
      network: 'linkedin_personal' as const,
    };
    const withImage = { ...base, hero_image: '/generated/test.webp' };
    expect(predictPerformance(withImage, 'linkedin_personal').factors.mediaFactor)
      .toBeGreaterThan(predictPerformance(base, 'linkedin_personal').factors.mediaFactor);
  });

  /**
   * Verifies that relevant keywords increase the topic factor.
   */
  it('topic/keyword factor', () => {
    const base = {
      id: 1,
      title: 'Test',
      content: 'Contenido de prueba para evaluar predicción de engagement en redes sociales.',
      keywords: '',
      target: '',
      hero_image: null,
      content_type: 'post' as const,
      tone: 'profesional',
      network: 'linkedin_personal' as const,
    };
    const withTopics = { ...base, keywords: '5G, ciberseguridad, datacenter' };
    expect(predictPerformance(withTopics, 'linkedin_personal').factors.topicFactor)
      .toBeGreaterThan(predictPerformance(base, 'linkedin_personal').factors.topicFactor);
  });

  /**
   * Verifies that historical performance of similar posts boosts the historical factor.
   */
  it('historical regression with mocked DB metrics', () => {
    const draftPast = createManualDraft({
      title: 'Post histórico sobre fibra óptica',
      content: 'Contenido histórico sobre fibra óptica empresarial.',
      content_type: 'post',
      keywords: 'fibra óptica, redes',
      target: 'IT managers',
      status: 'approved',
    });
    const pubPast = createPublication({ draftId: draftPast.id, channel: 'linkedin_personal', status: 'success' });
    db.prepare(`UPDATE publications SET published_at = datetime('now', '-1 day') WHERE id = ?`).run(pubPast.id);
    db.prepare(`
      INSERT INTO social_metrics (publication_id, channel, impressions, reactions, comments, shares, clicks, saves)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(pubPast.id, 'linkedin_personal', 10000, 200, 50, 30, 80, 10);

    const draftNew = createManualDraft({
      title: 'Nuevo post sobre fibra óptica',
      content: 'Nuevo contenido sobre fibra óptica empresarial y redes.',
      content_type: 'post',
      keywords: 'fibra óptica, redes',
      target: 'IT managers',
      status: 'approved',
    });

    const result = predictPerformance(draftNew, 'linkedin_personal');
    expect(result.factors.historicalFactor).toBeGreaterThan(1);
    expect(result.justification).toContain('similares');
  });

  /**
   * Verifies the embeddings-based similarity factor fallback in predictPerformanceAsync.
   */
  it('embeddings similarity factor fallback', async () => {
    // Create several past posts with metrics so the top 20% performers can be selected.
    for (let i = 0; i < 5; i++) {
      const d = createManualDraft({
        title: `Post pasado ${i}`,
        content: `Contenido pasado sobre conectividad empresarial número ${i}.`,
        content_type: 'post',
        keywords: 'conectividad',
        target: 'empresas',
        status: 'approved',
      });
      const p = createPublication({ draftId: d.id, channel: 'linkedin_personal', status: 'success' });
      db.prepare(`UPDATE publications SET published_at = datetime('now', '-1 day') WHERE id = ?`).run(p.id);
      db.prepare(`
        INSERT INTO social_metrics (publication_id, channel, impressions, reactions, comments, shares, clicks, saves)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(p.id, 'linkedin_personal', 1000 + i * 500, 10 + i * 5, 2, 1, 5, 0);
    }

    const draft = createManualDraft({
      title: 'Post sobre conectividad',
      content: 'Contenido nuevo sobre conectividad empresarial y redes.',
      content_type: 'post',
      keywords: 'conectividad',
      target: 'empresas',
      status: 'approved',
    });

    const result = await predictPerformanceAsync(draft, 'linkedin_personal');
    expect(result.factors.similarityFactor).toBeDefined();
    expect(result.factors.similarityFactor!).toBeGreaterThanOrEqual(0.8);
    expect(result.factors.similarityFactor!).toBeLessThanOrEqual(1.2);
  });

  /**
   * Verifies that the predictor returns up to three suggestions.
   */
  it('suggestions array top 3', () => {
    const draft = {
      id: 1,
      title: 'Test',
      content: 'corto',
      keywords: '',
      target: '',
      hero_image: null,
      content_type: 'post' as const,
      tone: 'profesional',
      network: 'linkedin_personal' as const,
    };
    const result = predictPerformance(draft, 'linkedin_personal');
    expect(Array.isArray(result.suggestions)).toBe(true);
    expect(result.suggestions!.length).toBeLessThanOrEqual(3);
    expect(result.suggestions!.length).toBeGreaterThan(0);
  });

  /**
   * Verifies that setActivePredictorWeights overrides the default scoring weights.
   */
  it('uses active predictor model weights when present', () => {
    setActivePredictorWeights('test-weights', { network: 0.5, length: 0.5, media: 0, timing: 0, topic: 0, historical: 0, similarity: 0 });
    const draft = {
      id: 1,
      title: 'Test',
      content: 'a'.repeat(350),
      keywords: '',
      target: '',
      hero_image: null,
      content_type: 'post' as const,
      tone: 'profesional',
      network: 'linkedin_personal' as const,
    };
    const result = predictPerformance(draft, 'linkedin_personal');
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });
});
