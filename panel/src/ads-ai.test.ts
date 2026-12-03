/**
 * ads-ai.test.ts - Tests for AI-powered ads helpers and A/B testing logic.
 *
 * Validates LLM-based campaign input suggestions, audience segment
 * suggestions, ad variant generation, and the local A/B test lifecycle
 * including winner selection.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';

/**
 * beforeAll - Ensure encryption and session secrets are set for tests.
 *
 * Database helpers used by A/B tests rely on encryption utilities that need a
 * key of at least 16 bytes; this guard avoids runtime failures.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import {
  db,
  createAdAccount,
  createAdCampaign,
  createAdSet,
  createAdCreative,
  createAd,
  createAdMetric,
  createAdAbTest,
  getAdAbTestResults,
  pickAdAbTestWinner,
  getAdById,
  getAdAbTestById,
  assignAdsToAbTest,
  type AdCreative,
} from './db';
import {
  suggestAdsCampaignInputs,
  suggestAudienceSegment,
  generateAdVariants,
  __setGenerateContent,
  __resetGenerateContent,
} from './ads-ai';

/**
 * Ads AI suggestions - Tests for the LLM-driven suggestion helpers.
 *
 * Covers campaign input suggestions, audience segment suggestions, ad variant
 * generation, and graceful fallback when the LLM returns an error.
 */
describe('Ads AI suggestions', () => {
  beforeEach(() => {
    // Reset the LLM stub to the default behavior before every test.
    __resetGenerateContent();
  });

  /**
   * mockLlmResponse - Install a deterministic LLM response for a single test.
   * @param text - Raw text returned by the mocked generateContent call.
   */
  function mockLlmResponse(text: string) {
    __setGenerateContent(async () => ({
      success: true,
      text,
      provider: 'mock',
      model: 'mock',
    }));
  }

  it('suggestAdsCampaignInputs devuelve objetivo, presupuesto, audiencia y ángulos', async () => {
    mockLlmResponse(JSON.stringify({
      objective: 'leads',
      budget: 2500,
      audience: { age_min: 25, age_max: 55, interests: ['marketing'] },
      creativeAngles: ['Beneficio claro', 'Caso de éxito', 'Demo gratis'],
    }));

    const result = await suggestAdsCampaignInputs('tecnología', 'generar leads', ['Campaña orgánica #1']);
    expect(result.objective).toBe('leads');
    expect(result.budget).toBe(2500);
    expect(result.audience.interests).toContain('marketing');
    expect(result.creativeAngles).toHaveLength(3);
  });

  it('suggestAudienceSegment devuelve targeting JSON', async () => {
    mockLlmResponse(JSON.stringify({
      targeting: { age_min: 30, age_max: 60, locations: ['Argentina'] },
      estimatedReach: '5.000 - 25.000',
      reasoning: 'Segmento B2B',
    }));

    const result = await suggestAudienceSegment('ventas', 'software', 'meta_ads');
    expect(result.targeting.locations).toContain('Argentina');
    expect(result.estimatedReach).toContain('5.000');
  });

  it('generateAdVariants devuelve variantes a partir de un creativo', async () => {
    mockLlmResponse(JSON.stringify([
      { name: 'V1', title: 'Título A', body: 'Body A', callToAction: 'Ver más', angle: 'Urgencia' },
      { name: 'V2', title: 'Título B', body: 'Body B', callToAction: 'Saber más', angle: 'Social proof' },
    ]));

    const creative: AdCreative = {
      id: 1,
      ad_account_id: 1,
      name: 'Creativo base',
      network: 'meta_ads',
      creative_type: 'image',
      asset_ids_json: '[]',
      title: 'Base',
      body: 'Body base',
      call_to_action: 'Ver más',
      url: 'https://example.com',
      metadata: '{}',
      external_creative_id: null,
      status: 'active',
      created_by: null,
      created_at: '',
      updated_at: '',
    };

    const variants = await generateAdVariants(creative, 2);
    expect(variants).toHaveLength(2);
    expect(variants[0].angle).toBe('Urgencia');
    expect(variants[1].title).toBe('Título B');
  });

  it('los sugeridores usan fallback si el LLM falla', async () => {
    // Simulate an LLM timeout to verify that suggestAdsCampaignInputs falls back
    // to safe default values instead of propagating the error.
    __setGenerateContent(async () => ({
      success: false,
      text: '',
      provider: 'mock',
      model: 'mock',
      error: 'timeout',
    }));

    const result = await suggestAdsCampaignInputs('retail', 'ventas', []);
    expect(result.objective).toBe('awareness');
    expect(result.budget).toBeGreaterThan(0);
    expect(result.creativeAngles.length).toBeGreaterThan(0);
  });
});

/**
 * Ads A/B testing helpers - Tests for the ad A/B test lifecycle.
 *
 * Covers test creation with a control ad, metric aggregation, score
 * calculation, and winner selection.
 */
describe('Ads A/B testing helpers', () => {
  beforeEach(() => {
    // Reset ads-related tables and ad-specific A/B tests before each test.
    db.prepare('DELETE FROM ad_metrics').run();
    db.prepare('DELETE FROM ads').run();
    db.prepare('DELETE FROM ad_creatives').run();
    db.prepare('DELETE FROM ad_sets').run();
    db.prepare('DELETE FROM audience_segments').run();
    db.prepare('DELETE FROM ad_campaigns').run();
    db.prepare('DELETE FROM ad_accounts').run();
    db.prepare("DELETE FROM ab_tests WHERE subject_type = 'ad'").run();
  });

  /**
   * seedAd - Create the minimum ad hierarchy needed for an A/B test.
   * @returns Object with account, campaign, ad set, creative, and control ad.
   */
  function seedAd() {
    const account = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_123', accessToken: 'token', createdBy: null });
    const campaign = createAdCampaign({ adAccountId: account.id, name: 'C', createdBy: null });
    const adset = createAdSet({ campaignId: campaign.id, name: 'AS' });
    const creative = createAdCreative({ adAccountId: account.id, name: 'Cr', createdBy: null });
    const ad = createAd({ adSetId: adset.id, creativeId: creative.id, name: 'Ad control', createdBy: null });
    return { account, campaign, adset, creative, ad };
  }

  it('createAdAbTest vincula el ad original como control', () => {
    const { ad } = seedAd();
    const test = createAdAbTest({ name: 'Test A', metric: 'clicks', adId: ad.id });
    expect(test.subject_type).toBe('ad');
    expect(test.subject_id).toBe(ad.id);
    expect(test.metric).toBe('clicks');
    const updated = getAdById(ad.id)!;
    expect(updated.ab_test_id).toBe(test.id);
    expect(updated.ab_variant).toBe(1);
  });

  it('getAdAbTestResults agrega métricas y calcula score', () => {
    const { campaign, adset, ad, creative } = seedAd();
    const test = createAdAbTest({ name: 'Test B', metric: 'clicks', adId: ad.id });
    const v2 = createAd({ adSetId: adset.id, creativeId: creative.id, name: 'Variante 2', createdBy: null });
    assignAdsToAbTest(test.id, [v2.id]);

    // Metric date must stay inside getAdAbTestResults' default 30-day window:
    // a hardcoded past date ages out over time and silently zeroes the sums.
    const metricDate = new Date().toISOString().split('T')[0];
    createAdMetric({ adId: ad.id, campaignId: campaign.id, adsetId: adset.id, metricDate, clicks: 10, impressions: 100, spend: 5, conversions: 0 });
    createAdMetric({ adId: v2.id, campaignId: campaign.id, adsetId: adset.id, metricDate, clicks: 50, impressions: 100, spend: 5, conversions: 2 });

    const results = getAdAbTestResults(test.id);
    expect(results).toHaveLength(2);
    const winner = results.find((r) => r.adId === v2.id)!;
    expect(winner.clicks).toBe(50);
    expect(winner.score).toBe(50);
  });

  it('pickAdAbTestWinner marca el ganador y completa el test', () => {
    const { campaign, adset, ad, creative } = seedAd();
    const test = createAdAbTest({ name: 'Test C', metric: 'clicks', adId: ad.id });
    const v2 = createAd({ adSetId: adset.id, creativeId: creative.id, name: 'Variante 2', createdBy: null });
    assignAdsToAbTest(test.id, [v2.id]);

    pickAdAbTestWinner(test.id, v2.id);
    const updated = getAdAbTestById(test.id)!;
    expect(updated.winner_ad_id).toBe(v2.id);
    expect(updated.status).toBe('completed');
  });
});
