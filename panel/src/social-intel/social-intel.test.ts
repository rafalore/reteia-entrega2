/**
 * social-intel.test.ts - Unit tests for the social intelligence engine
 *
 * Exercises the statistical helpers, network performance, trend analysis,
 * creative ranking, and performance prediction functions. It also verifies
 * that the backing social_insights and social_content_scores tables are
 * reachable through the database connection.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';
import { db } from '../db';
import {
  getNetworkPerformance,
  detectOutliers,
  calculateGrowthRate,
  generateWeeklySummary,
  rankNetworksByEngagement,
  analyzeTrends,
  getBestPostingTimes,
  getTrendingTopics,
  rankCreatives,
  rankCreativesByStyle,
  rankCreativesByRatio,
  predictPerformance,
} from './index';
import { clamp, avg, percentile, stdDev } from './engine';

/**
 * Social Intel Engine - Validate core statistical utilities.
 *
 * Ensures that the engine helpers clamp non-finite values and compute
 * averages, percentiles, and standard deviations correctly, including
 * empty-array edge cases.
 */
describe('Social Intel Engine', () => {
  it('clamp normaliza valores no finitos', () => {
    expect(clamp(5)).toBe(5);
    expect(clamp(NaN)).toBe(0);
    expect(clamp(Infinity)).toBe(0);
  });

  it('avg calcula promedios correctamente', () => {
    expect(avg([1, 2, 3, 4])).toBe(2.5);
    expect(avg([])).toBe(0);
  });

  it('percentile devuelve valor correcto', () => {
    expect(percentile([1, 2, 3, 4, 5], 90)).toBe(5);
    expect(percentile([], 90)).toBe(0);
  });

  it('stdDev calcula desviación estándar', () => {
    expect(stdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2, 0);
    expect(stdDev([1])).toBe(0);
  });
});

/**
 * Social Intel Network Performance - Validate network ranking and metrics.
 *
 * Checks that network performance, engagement ranking, outlier detection,
 * growth-rate calculation, and weekly summary generation return sane
 * values and correct types.
 */
describe('Social Intel Network Performance', () => {
  it('getNetworkPerformance retorna array', () => {
    const result = getNetworkPerformance(30);
    expect(Array.isArray(result)).toBe(true);
  });

  it('rankNetworksByEngagement ordena por engagement', () => {
    const result = rankNetworksByEngagement(30);
    for (let i = 1; i < result.length; i++) {
      expect(result[i].engagement_rate).toBeLessThanOrEqual(result[i - 1].engagement_rate);
    }
  });

  it('detectOutliers retorna array', () => {
    const result = detectOutliers(30);
    expect(Array.isArray(result)).toBe(true);
  });

  it('calculateGrowthRate retorna número', () => {
    const rate = calculateGrowthRate('linkedin_personal', 30);
    expect(typeof rate).toBe('number');
    expect(Number.isFinite(rate)).toBe(true);
  });

  it('generateWeeklySummary retorna string', () => {
    const summary = generateWeeklySummary();
    expect(typeof summary).toBe('string');
  });
});

/**
 * Social Intel Trends - Validate trend analysis helpers.
 *
 * Verifies that trend clustering, posting-time recommendations, and
 * trending topic extraction all return arrays of results.
 */
describe('Social Intel Trends', () => {
  it('analyzeTrends retorna array de clusters', () => {
    const result = analyzeTrends(30);
    expect(Array.isArray(result)).toBe(true);
  });

  it('getBestPostingTimes retorna array de slots', () => {
    const result = getBestPostingTimes();
    expect(Array.isArray(result)).toBe(true);
  });

  it('getTrendingTopics retorna array de topics', () => {
    const result = getTrendingTopics(30);
    expect(Array.isArray(result)).toBe(true);
  });
});

/**
 * Social Intel Creative Ranking - Validate creative ranking helpers.
 *
 * Ensures that the ranking functions for creatives, styles, and aspect
 * ratios return arrays when evaluated over a look-back window.
 */
describe('Social Intel Creative Ranking', () => {
  it('rankCreatives retorna array', () => {
    const result = rankCreatives(90);
    expect(Array.isArray(result)).toBe(true);
  });

  it('rankCreativesByStyle retorna array', () => {
    const result = rankCreativesByStyle(90);
    expect(Array.isArray(result)).toBe(true);
  });

  it('rankCreativesByRatio retorna array', () => {
    const result = rankCreativesByRatio(90);
    expect(Array.isArray(result)).toBe(true);
  });
});

/**
 * Social Intel Predictor - Validate performance prediction.
 *
 * Builds a sample content draft and asserts that the predictor returns a
 * score between 0 and 100 together with a textual justification and a
 * positive network factor.
 */
describe('Social Intel Predictor', () => {
  it('predictPerformance retorna score 0-100 y justificación', () => {
    const draft = {
      id: 1,
      title: 'Test post sobre 5G industrial',
      content: 'Contenido de prueba para evaluar predicción de engagement en redes sociales.',
      keywords: '5G, industria, IoT',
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
  });
});

/**
 * Social Intel DB integration - Validate backing tables exist.
 *
 * Confirms that the social_insights and social_content_scores tables are
 * reachable so that functions that query them can run safely.
 */
describe('Social Intel DB integration', () => {
  /**
   * beforeAll - Ensure required social intelligence tables exist.
   *
   * Runs lightweight SELECT statements against social_insights and
   * social_content_scores so that subsequent db-dependent functions do
   * not fail because of missing tables.
   */
  beforeAll(() => {
    // Ensure the tables exist so functions that query the db do not fail.
    db.prepare('SELECT 1 FROM social_insights LIMIT 1').get();
    db.prepare('SELECT 1 FROM social_content_scores LIMIT 1').get();
  });

  it('puede consultar tablas de social intelligence', () => {
    const insight = db.prepare('SELECT COUNT(*) as c FROM social_insights').get() as { c: number };
    expect(typeof insight.c).toBe('number');
  });
});
