/**
 * ads.test.ts - Tests for the ads module CRUD layer and platform connectors.
 *
 * Validates database operations for ad accounts, campaigns, ad sets, audiences,
 * creatives, ads, and metrics, plus the Meta, LinkedIn, X, TikTok, and
 * Pinterest connector implementations against mocked HTTP responses.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'bun:test';

/**
 * beforeAll - Ensure encryption and session secrets are set for tests.
 *
 * Connector and CRUD helpers rely on encryption utilities that require a key
 * of at least 16 bytes; this guard avoids runtime failures during tests.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from './db';
import {
  createAdAccount,
  deleteAdAccount,
  createAdCampaign,
  getAdCampaignById,
  listAdCampaigns,
  updateAdCampaign,
  deleteAdCampaign,
  createAdSet,
  getAdSetById,
  listAdSets,
  updateAdSet,
  deleteAdSet,
  createAudienceSegment,
  getAudienceSegmentById,
  listAudienceSegments,
  updateAudienceSegment,
  deleteAudienceSegment,
  createAdCreative,
  getAdCreativeById,
  listAdCreatives,
  updateAdCreative,
  deleteAdCreative,
  createAd,
  getAdById,
  listAds,
  updateAd,
  deleteAd,
  createAdMetric,
  getAdMetrics,
  upsertAdMetric,
  type AdAccount,
} from './db';
import { getAdsConnector, MetaAdsConnector, LinkedInAdsConnector, XAdsConnector, TikTokAdsConnector, PinterestAdsConnector, validateAdsScopes } from './ads-connectors';

/**
 * Ads module CRUD - Tests for the local database ads entities.
 *
 * Covers create/read/update/delete operations and upserts for campaigns,
 * ad sets, audience segments, creatives, ads, and metrics.
 */
describe('Ads module CRUD', () => {
  beforeEach(() => {
    // Wipe all ads-related tables in dependency order before each test.
    db.prepare('DELETE FROM ad_metrics').run();
    db.prepare('DELETE FROM ads').run();
    db.prepare('DELETE FROM ad_creatives').run();
    db.prepare('DELETE FROM ad_sets').run();
    db.prepare('DELETE FROM audience_segments').run();
    db.prepare('DELETE FROM ad_campaigns').run();
    db.prepare('DELETE FROM ad_accounts').run();
  });

  /**
   * seedAccount - Create a minimal ad account for CRUD tests.
   * @param channel - Ad network channel (default meta_ads).
   * @returns The created AdAccount row.
   */
  function seedAccount(channel = 'meta_ads') {
    return createAdAccount({ channel, adAccountId: 'act_123', accessToken: 'token', createdBy: null });
  }

  it('crea, lista, actualiza y elimina campañas', () => {
    const account = seedAccount();
    const campaign = createAdCampaign({
      adAccountId: account.id,
      name: 'Campaña test',
      objective: 'AWARENESS',
      status: 'active',
      budgetAmount: 1000,
      budgetType: 'daily',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      network: 'meta_ads',
      createdBy: null,
    });
    expect(campaign.id).toBeGreaterThan(0);
    expect(getAdCampaignById(campaign.id)?.name).toBe('Campaña test');

    expect(listAdCampaigns({ status: 'active' }).length).toBe(1);

    updateAdCampaign(campaign.id, { name: 'Campaña actualizada', status: 'paused' });
    const updated = getAdCampaignById(campaign.id)!;
    expect(updated.name).toBe('Campaña actualizada');
    expect(updated.status).toBe('paused');

    deleteAdCampaign(campaign.id);
    expect(getAdCampaignById(campaign.id)).toBeNull();
  });

  it('crea ad sets vinculados a una campaña', () => {
    const account = seedAccount();
    const campaign = createAdCampaign({ adAccountId: account.id, name: 'C', createdBy: null });
    const adset = createAdSet({
      campaignId: campaign.id,
      name: 'Ad Set test',
      status: 'active',
      targetingJson: { age: '18-65' },
      budgetAmount: 500,
      bidAmount: 10,
      optimizationGoal: 'REACH',
    });
    expect(adset.campaign_id).toBe(campaign.id);
    expect(listAdSets({ campaignId: campaign.id }).length).toBe(1);

    updateAdSet(adset.id, { name: 'Ad Set actualizado' });
    expect(getAdSetById(adset.id)?.name).toBe('Ad Set actualizado');

    deleteAdSet(adset.id);
    expect(getAdSetById(adset.id)).toBeNull();
  });

  it('crea audiencias, creativos y ads', () => {
    const account = seedAccount();
    const campaign = createAdCampaign({ adAccountId: account.id, name: 'C', createdBy: null });
    const adset = createAdSet({ campaignId: campaign.id, name: 'AS' });

    const audience = createAudienceSegment({
      adAccountId: account.id,
      name: 'Audiencia test',
      network: 'meta_ads',
      audienceType: 'custom',
      sourceJson: { origin: 'web' },
      sizeEstimate: 50000,
      createdBy: null,
    });
    expect(listAudienceSegments({ audienceType: 'custom' }).length).toBe(1);
    updateAudienceSegment(audience.id, { name: 'Audiencia actualizada' });
    expect(getAudienceSegmentById(audience.id)?.name).toBe('Audiencia actualizada');

    const creative = createAdCreative({
      adAccountId: account.id,
      name: 'Creativo test',
      network: 'meta_ads',
      creativeType: 'image',
      assetIdsJson: ['asset1', 'asset2'],
      title: 'Título',
      body: 'Cuerpo',
      callToAction: 'Learn More',
      url: 'https://example.com',
      createdBy: null,
    });
    expect(listAdCreatives({ creativeType: 'image' }).length).toBe(1);
    updateAdCreative(creative.id, { title: 'Nuevo título' });
    expect(getAdCreativeById(creative.id)?.title).toBe('Nuevo título');

    const ad = createAd({
      adSetId: adset.id,
      creativeId: creative.id,
      name: 'Ad test',
      status: 'active',
      trackingUrl: 'https://example.com/?utm_source=meta',
      createdBy: null,
    });
    expect(listAds({ adSetId: adset.id }).length).toBe(1);
    updateAd(ad.id, { name: 'Ad actualizado' });
    expect(getAdById(ad.id)?.name).toBe('Ad actualizado');

    deleteAd(ad.id);
    deleteAdCreative(creative.id);
    deleteAudienceSegment(audience.id);
    expect(getAdById(ad.id)).toBeNull();
  });

  it('crea y hace upsert de métricas', () => {
    const account = seedAccount();
    const campaign = createAdCampaign({ adAccountId: account.id, name: 'C', createdBy: null });
    const adset = createAdSet({ campaignId: campaign.id, name: 'AS' });
    const creative = createAdCreative({ adAccountId: account.id, name: 'Cr', createdBy: null });
    const ad = createAd({ adSetId: adset.id, creativeId: creative.id, name: 'Ad', createdBy: null });

    createAdMetric({
      adId: ad.id,
      campaignId: campaign.id,
      adsetId: adset.id,
      metricDate: '2026-01-01',
      network: 'meta_ads',
      impressions: 1000,
      clicks: 50,
      spend: 25,
    });

    expect(getAdMetrics({ adId: ad.id }).length).toBe(1);

    const metric = upsertAdMetric({
      adId: ad.id,
      campaignId: campaign.id,
      adsetId: adset.id,
      metricDate: '2026-01-01',
      network: 'meta_ads',
      impressions: 2000,
      clicks: 100,
      spend: 50,
    });

    const rows = getAdMetrics({ adId: ad.id });
    expect(rows.length).toBe(1);
    expect(rows[0].impressions).toBe(2000);
    expect(rows[0].id).toBe(metric.id);
  });
});

/**
 * mockAccount - Build a fake AdAccount row for connector tests.
 * @param channel - Ad network channel.
 * @param scopes - Optional comma-separated OAuth scopes stored in metadata.
 * @returns A fake AdAccount with an encrypted-token placeholder.
 */
function mockAccount(channel: string, scopes?: string): AdAccount {
  return {
    id: 1,
    channel,
    ad_account_id: channel === 'linkedin_ads' ? '123' : 'act_123',
    access_token: 'encrypted-token',
    status: 'active',
    metadata: scopes ? JSON.stringify({ scopes }) : '{}',
    last_error: null,
    created_by: 1,
    created_at: '',
    updated_at: '',
    network_account_id: null,
  } as AdAccount;
}

/**
 * mockXAccount - Build a fake X Ads account including OAuth 1.0a credentials.
 * @param scopes - Optional comma-separated OAuth scopes.
 * @returns A fake AdAccount with X-specific metadata.
 */
function mockXAccount(scopes?: string): AdAccount {
  const meta = scopes ? { scopes } : {};
  return {
    ...mockAccount('x_ads', scopes),
    metadata: JSON.stringify({ ...meta, consumer_key: 'ck', consumer_secret: 'cs', access_token_secret: 'ats' }),
  };
}

/** originalFetch - Reference to the unmocked global fetch for restoration. */
const originalFetch = global.fetch;

/**
 * Ads connectors - Tests for the network-specific ad API connectors.
 *
 * Mocks global.fetch to return predictable IDs for Meta, LinkedIn, X, TikTok,
 * and Pinterest endpoints, then verifies create/update/list behavior and
 * scope validation.
 */
describe('Ads connectors', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  /**
   * beforeEach - Replace global.fetch with a deterministic mock dispatcher.
   *
   * Records every request in fetchCalls and returns synthetic success responses
   * for Meta, LinkedIn, X, TikTok, and Pinterest endpoints used in this suite.
   */
  beforeEach(() => {
    fetchCalls = [];
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });

      // Meta endpoints
      if (url.includes('graph.facebook.com') && url.includes('/act_123/campaigns') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'meta_campaign_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('graph.facebook.com') && url.includes('/act_123/adsets') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'meta_adset_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('graph.facebook.com') && url.includes('/act_123/ads') && init?.method === 'POST' && !url.includes('adcreatives')) {
        return new Response(JSON.stringify({ id: 'meta_ad_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('graph.facebook.com') && url.includes('/act_123/adcreatives') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'meta_creative_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('graph.facebook.com') && url.includes('/act_123/customaudiences') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'meta_audience_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (/\/\d+$/.test(url) && url.includes('graph.facebook.com') && init?.method === 'POST') {
        return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      // LinkedIn endpoints
      if (url.includes('/adAccounts/') && url.includes('/campaignGroups') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'urn:li:sponsoredCampaignGroup:100' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/adAccounts/') && url.includes('/campaigns') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'urn:li:sponsoredCampaign:200' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/adAccounts/') && url.includes('/creatives') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'urn:li:sponsoredCreative:300' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/dmpSegments') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'urn:li:dmpSegment:400' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/campaigns/') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'urn:li:sponsoredCampaign:200' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/creatives/') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'urn:li:sponsoredCreative:300' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/matchedAudiences') && (!init || !init.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ elements: [{ id: 'urn:li:matchedAudience:1', name: 'Audience 1' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      // X endpoints
      if (url.includes('ads-api.twitter.com') && url.includes('/campaigns') && init?.method === 'POST' && !url.includes('/campaigns/')) {
        return new Response(JSON.stringify({ data: { id: 'x_campaign_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('ads-api.twitter.com') && url.includes('/campaigns/') && init?.method === 'PUT') {
        return new Response(JSON.stringify({ data: { id: 'x_campaign_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('ads-api.twitter.com') && url.includes('/line_items') && init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { id: 'x_line_item_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('ads-api.twitter.com') && url.includes('/cards') && init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { id: 'x_card_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('ads-api.twitter.com') && url.includes('/promoted_tweets') && init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { id: 'x_promoted_tweet_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('ads-api.twitter.com') && url.includes('/tailored_audiences') && (!init || !init.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ data: [{ id: 'x_audience_1', name: 'X Audience' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      // TikTok endpoints
      if (url.includes('business-api.tiktok.com') && url.includes('/campaign/create/') && init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { campaign_id: 'tt_campaign_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('business-api.tiktok.com') && url.includes('/campaign/update/') && init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { success: true } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('business-api.tiktok.com') && url.includes('/adgroup/create/') && init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { adgroup_id: 'tt_adgroup_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('business-api.tiktok.com') && url.includes('/adgroup/update/') && init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { success: true } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('business-api.tiktok.com') && url.includes('/creative/create/') && init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { creative_id: 'tt_creative_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('business-api.tiktok.com') && url.includes('/ad/create/') && init?.method === 'POST') {
        return new Response(JSON.stringify({ data: { ad_id: 'tt_ad_1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('business-api.tiktok.com') && url.includes('/dmp/custom_audience/list') && (!init || !init.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ data: { list: [{ audience_id: 'tt_audience_1', name: 'TikTok Audience' }] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      // Pinterest endpoints
      if (url.includes('api.pinterest.com') && url.includes('/campaigns') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'pin_campaign_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.pinterest.com') && url.includes('/campaigns/') && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'pin_campaign_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.pinterest.com') && url.includes('/ad_groups') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'pin_adgroup_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.pinterest.com') && url.includes('/ad_groups/') && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'pin_adgroup_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.pinterest.com') && url.includes('/pins') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'pin_creative_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.pinterest.com') && url.includes('/pins/') && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'pin_creative_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.pinterest.com') && url.includes('/ads') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'pin_ad_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.pinterest.com') && url.includes('/ads/') && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'pin_ad_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.pinterest.com') && url.includes('/audiences') && (!init || !init.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ items: [{ id: 'pin_audience_1', name: 'Pinterest Audience' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      return new Response(JSON.stringify({ id: 'default_123' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  });

  afterEach(() => {
    // Restore the original fetch so later tests are not affected by the mock.
    global.fetch = originalFetch;
  });

  it('getAdsConnector devuelve instancias por red', () => {
    expect(getAdsConnector('meta_ads')).toBeInstanceOf(MetaAdsConnector);
    expect(getAdsConnector('linkedin_ads')).toBeInstanceOf(LinkedInAdsConnector);
    expect(getAdsConnector('x_ads')).toBeInstanceOf(XAdsConnector);
    expect(getAdsConnector('tiktok_ads')).toBeInstanceOf(TikTokAdsConnector);
    expect(getAdsConnector('pinterest_ads')).toBeInstanceOf(PinterestAdsConnector);
    expect(getAdsConnector('meta')).toBeInstanceOf(MetaAdsConnector);
    expect(getAdsConnector('desconocida')).toBeUndefined();
  });

  it('validateAdsScopes permite cuando no hay scopes configurados', () => {
    const account = mockAccount('meta_ads');
    expect(validateAdsScopes(account, ['ads_management'])).toEqual({ ok: true });
  });

  it('validateAdsScopes rechaza scopes faltantes', () => {
    const account = mockAccount('meta_ads', 'ads_read');
    const result = validateAdsScopes(account, ['ads_management', 'ads_read']);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('ads_management');
  });

  /**
   * MetaAdsConnector - Tests for the Meta / Facebook Ads connector.
   *
   * Covers campaign, ad set, ad, creative, and audience creation, status
   * updates, objective mapping, and rate-limit retry backoff.
   */
  describe('MetaAdsConnector', () => {
    it('createCampaign publica en Graph API', async () => {
      const connector = getAdsConnector('meta_ads') as MetaAdsConnector;
      const account = mockAccount('meta_ads', 'ads_management,ads_read');
      const result = await connector.createCampaign(account, { name: 'Test Campaign', objective: 'AWARENESS', status: 'ACTIVE' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('meta_campaign_1');
      expect(fetchCalls.some((c) => c.url.includes('/act_123/campaigns'))).toBe(true);
    });

    it('createAdSet publica en Graph API', async () => {
      const connector = getAdsConnector('meta_ads') as MetaAdsConnector;
      const account = mockAccount('meta_ads', 'ads_management,ads_read');
      const result = await connector.createAdSet(account, 'meta_campaign_1', { name: 'Test AdSet', status: 'ACTIVE' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('meta_adset_1');
    });

    it('createAd publica en Graph API', async () => {
      const connector = getAdsConnector('meta_ads') as MetaAdsConnector;
      const account = mockAccount('meta_ads', 'ads_management,ads_read');
      const result = await connector.createAd(account, 'meta_adset_1', 'meta_creative_1', { name: 'Test Ad', status: 'ACTIVE' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('meta_ad_1');
    });

    it('createCreative publica en Graph API', async () => {
      const connector = getAdsConnector('meta_ads') as MetaAdsConnector;
      const account = mockAccount('meta_ads', 'ads_management,ads_read');
      const result = await connector.createCreative(account, { name: 'Test Creative' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('meta_creative_1');
    });

    it('updateCampaignStatus actualiza estado', async () => {
      const connector = getAdsConnector('meta_ads') as MetaAdsConnector;
      const account = mockAccount('meta_ads', 'ads_management');
      const result = await connector.updateCampaignStatus(account, 'meta_campaign_1', 'PAUSED');
      expect(result.ok).toBe(true);
      expect(result.message).toContain('PAUSED');
    });

    it('createAudienceSegment crea custom audience', async () => {
      const connector = getAdsConnector('meta_ads') as MetaAdsConnector;
      const account = mockAccount('meta_ads', 'ads_management');
      const result = await connector.createAudienceSegment(account, { name: 'Test Audience', subtype: 'CUSTOM' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('meta_audience_1');
    });

    it('mapea objetivos comunes a valores de Meta', async () => {
      const connector = getAdsConnector('meta_ads') as MetaAdsConnector;
      const account = mockAccount('meta_ads', 'ads_management,ads_read');
      const objectives = ['AWARENESS', 'TRAFFIC', 'ENGAGEMENT', 'LEADS', 'SALES', 'APP_INSTALLS'];
      for (const obj of objectives) {
        const result = await connector.createCampaign(account, { name: `Campaign ${obj}`, objective: obj });
        expect(result.ok).toBe(true);
      }
      const campaignCalls = fetchCalls.filter((c) => c.url.includes('/act_123/campaigns') && c.init?.method === 'POST');
      expect(campaignCalls.some((c) => (c.init?.body as any).toString().includes('BRAND_AWARENESS'))).toBe(true);
      expect(campaignCalls.some((c) => (c.init?.body as any).toString().includes('LINK_CLICKS'))).toBe(true);
      expect(campaignCalls.some((c) => (c.init?.body as any).toString().includes('POST_ENGAGEMENT'))).toBe(true);
    });

    it('reintenta con backoff ante 429', async () => {
      let calls = 0;
      (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        fetchCalls.push({ url, init });
        calls++;
        if (calls <= 2) {
          return new Response(
            JSON.stringify({ error: { message: 'Rate limit', code: 4 } }),
            { status: 429, headers: { 'Content-Type': 'application/json', 'x-business-use-case-usage': JSON.stringify({ act_123: [{ estimated_time_to_regain_access: 0 }] }) } }
          );
        }
        return new Response(JSON.stringify({ id: 'meta_campaign_retry' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
      const connector = getAdsConnector('meta_ads') as MetaAdsConnector;
      const account = mockAccount('meta_ads', 'ads_management,ads_read');
      const result = await connector.createCampaign(account, { name: 'Retry Campaign' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('meta_campaign_retry');
      expect(fetchCalls.length).toBeGreaterThanOrEqual(3);
    });
  });

  /**
   * LinkedInAdsConnector - Tests for the LinkedIn Ads connector.
   *
   * Covers campaign group and campaign creation, ad-set abstraction,
   * creative/ad handling, status updates, audience listing, DMP segment
   * creation, and objective mapping.
   */
  describe('LinkedInAdsConnector', () => {
    it('createCampaign crea campaign group y campaña', async () => {
      const connector = getAdsConnector('linkedin_ads') as LinkedInAdsConnector;
      const account = mockAccount('linkedin_ads', 'rw_ads,r_ads');
      const result = await connector.createCampaign(account, { name: 'Test LinkedIn Campaign', objective: 'CONVERSION' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('urn:li:sponsoredCampaign:200');
      expect(fetchCalls.some((c) => c.url.includes('/campaignGroups'))).toBe(true);
      expect(fetchCalls.some((c) => c.url.includes('/campaigns'))).toBe(true);
    });

    it('createAdSet devuelve mensaje informativo', async () => {
      const connector = getAdsConnector('linkedin_ads') as LinkedInAdsConnector;
      const account = mockAccount('linkedin_ads', 'rw_ads');
      const result = await connector.createAdSet(account, 'camp_1', { name: 'Test AdSet' });
      expect(result.ok).toBe(false);
      expect(result.message).toContain('no utiliza ad sets');
    });

    it('createCreative publica en LinkedIn', async () => {
      const connector = getAdsConnector('linkedin_ads') as LinkedInAdsConnector;
      const account = mockAccount('linkedin_ads', 'rw_ads,r_ads');
      const result = await connector.createCreative(account, { name: 'Test Creative', campaign_id: 'urn:li:sponsoredCampaign:200' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('urn:li:sponsoredCreative:300');
    });

    it('createAd crea un creative', async () => {
      const connector = getAdsConnector('linkedin_ads') as LinkedInAdsConnector;
      const account = mockAccount('linkedin_ads', 'rw_ads,r_ads');
      const result = await connector.createAd(account, undefined, undefined, { name: 'Test Ad', campaign_id: 'urn:li:sponsoredCampaign:200' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('urn:li:sponsoredCreative:300');
    });

    it('updateCampaignStatus actualiza estado', async () => {
      const connector = getAdsConnector('linkedin_ads') as LinkedInAdsConnector;
      const account = mockAccount('linkedin_ads', 'rw_ads');
      const result = await connector.updateCampaignStatus(account, 'urn:li:sponsoredCampaign:200', 'PAUSED');
      expect(result.ok).toBe(true);
      expect(result.message).toContain('PAUSED');
    });

    it('listAudiences devuelve elementos', async () => {
      const connector = getAdsConnector('linkedin_ads') as LinkedInAdsConnector;
      const account = mockAccount('linkedin_ads', 'r_ads');
      const result = await connector.listAudiences(account);
      expect(result.ok).toBe(true);
      expect(result.items.length).toBe(1);
    });

    it('createAudienceSegment crea DMP segment', async () => {
      const connector = getAdsConnector('linkedin_ads') as LinkedInAdsConnector;
      const account = mockAccount('linkedin_ads', 'rw_ads');
      const result = await connector.createAudienceSegment(account, { name: 'Test Audience' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('urn:li:dmpSegment:400');
    });

    it('mapea objetivos comunes a valores de LinkedIn', async () => {
      const connector = getAdsConnector('linkedin_ads') as LinkedInAdsConnector;
      const account = mockAccount('linkedin_ads', 'rw_ads,r_ads');
      const objectives = ['AWARENESS', 'CONSIDERATION', 'CONVERSION'];
      for (const obj of objectives) {
        const result = await connector.createCampaign(account, { name: `Campaign ${obj}`, objective: obj });
        expect(result.ok).toBe(true);
      }
      const campaignCalls = fetchCalls.filter((c) => c.url.includes('/campaigns') && c.init?.method === 'POST');
      expect(campaignCalls.some((c) => (c.init?.body as string).includes('BRAND_AWARENESS'))).toBe(true);
      expect(campaignCalls.some((c) => (c.init?.body as string).includes('WEBSITE_VISIT'))).toBe(true);
      expect(campaignCalls.some((c) => (c.init?.body as string).includes('WEBSITE_CONVERSION'))).toBe(true);
    });
  });

  /**
   * XAdsConnector - Tests for the X (Twitter) Ads connector.
   *
   * Covers campaign creation, status updates, line-item (ad set) creation,
   * card (creative) creation, and tailored audience listing.
   */
  describe('XAdsConnector', () => {
    it('createCampaign publica en X Ads', async () => {
      const connector = getAdsConnector('x_ads') as XAdsConnector;
      const account = mockXAccount();
      const result = await connector.createCampaign(account, { name: 'Test X Campaign', objective: 'AWARENESS' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('x_campaign_1');
      expect(fetchCalls.some((c) => c.url.includes('ads-api.twitter.com') && c.url.includes('/campaigns') && c.init?.method === 'POST')).toBe(true);
    });

    it('updateCampaignStatus actualiza estado', async () => {
      const connector = getAdsConnector('x_ads') as XAdsConnector;
      const account = mockXAccount();
      const result = await connector.updateCampaignStatus(account, 'x_campaign_1', 'PAUSED');
      expect(result.ok).toBe(true);
      expect(fetchCalls.some((c) => c.url.includes('/campaigns/x_campaign_1') && c.init?.method === 'PUT')).toBe(true);
    });

    it('createAdSet publica line item', async () => {
      const connector = getAdsConnector('x_ads') as XAdsConnector;
      const account = mockXAccount();
      const result = await connector.createAdSet(account, 'x_campaign_1', { name: 'Test Line Item' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('x_line_item_1');
    });

    it('createCreative publica card', async () => {
      const connector = getAdsConnector('x_ads') as XAdsConnector;
      const account = mockXAccount();
      const result = await connector.createCreative(account, { name: 'Test Card', title: 'T', url: 'https://example.com' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('x_card_1');
    });

    it('listAudiences devuelve elementos', async () => {
      const connector = getAdsConnector('x_ads') as XAdsConnector;
      const account = mockXAccount();
      const result = await connector.listAudiences(account);
      expect(result.ok).toBe(true);
      expect(result.items.length).toBe(1);
    });
  });

  /**
   * TikTokAdsConnector - Tests for the TikTok Ads connector.
   *
   * Covers campaign, ad group, creative, and ad creation, campaign status
   * updates, and custom audience listing.
   */
  describe('TikTokAdsConnector', () => {
    it('createCampaign publica en TikTok', async () => {
      const connector = getAdsConnector('tiktok_ads') as TikTokAdsConnector;
      const account = mockAccount('tiktok_ads');
      const result = await connector.createCampaign(account, { name: 'Test TikTok Campaign', objective: 'AWARENESS' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('tt_campaign_1');
    });

    it('updateCampaignStatus actualiza estado', async () => {
      const connector = getAdsConnector('tiktok_ads') as TikTokAdsConnector;
      const account = mockAccount('tiktok_ads');
      const result = await connector.updateCampaignStatus(account, 'tt_campaign_1', 'PAUSED');
      expect(result.ok).toBe(true);
      expect(fetchCalls.some((c) => c.url.includes('/campaign/update/') && c.init?.method === 'POST')).toBe(true);
    });

    it('createAdSet publica ad group', async () => {
      const connector = getAdsConnector('tiktok_ads') as TikTokAdsConnector;
      const account = mockAccount('tiktok_ads');
      const result = await connector.createAdSet(account, 'tt_campaign_1', { name: 'Test Ad Group' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('tt_adgroup_1');
    });

    it('createCreative publica creativo', async () => {
      const connector = getAdsConnector('tiktok_ads') as TikTokAdsConnector;
      const account = mockAccount('tiktok_ads');
      const result = await connector.createCreative(account, { name: 'Test Creative', title: 'T', body: 'B' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('tt_creative_1');
    });

    it('listAudiences devuelve elementos', async () => {
      const connector = getAdsConnector('tiktok_ads') as TikTokAdsConnector;
      const account = mockAccount('tiktok_ads');
      const result = await connector.listAudiences(account);
      expect(result.ok).toBe(true);
      expect(result.items.length).toBe(1);
    });
  });

  /**
   * PinterestAdsConnector - Tests for the Pinterest Ads connector.
   *
   * Covers campaign, ad group, pin (creative), and ad creation, status
   * updates, and audience listing.
   */
  describe('PinterestAdsConnector', () => {
    it('createCampaign publica en Pinterest', async () => {
      const connector = getAdsConnector('pinterest_ads') as PinterestAdsConnector;
      const account = mockAccount('pinterest_ads');
      const result = await connector.createCampaign(account, { name: 'Test Pinterest Campaign', objective: 'AWARENESS' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('pin_campaign_1');
    });

    it('updateCampaignStatus actualiza estado', async () => {
      const connector = getAdsConnector('pinterest_ads') as PinterestAdsConnector;
      const account = mockAccount('pinterest_ads');
      const result = await connector.updateCampaignStatus(account, 'pin_campaign_1', 'PAUSED');
      expect(result.ok).toBe(true);
      expect(fetchCalls.some((c) => c.url.includes('/campaigns/pin_campaign_1') && c.init?.method === 'PATCH')).toBe(true);
    });

    it('createAdSet publica ad group', async () => {
      const connector = getAdsConnector('pinterest_ads') as PinterestAdsConnector;
      const account = mockAccount('pinterest_ads');
      const result = await connector.createAdSet(account, 'pin_campaign_1', { name: 'Test Ad Group' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('pin_adgroup_1');
    });

    it('createCreative publica pin', async () => {
      const connector = getAdsConnector('pinterest_ads') as PinterestAdsConnector;
      const account = mockAccount('pinterest_ads');
      const result = await connector.createCreative(account, { name: 'Test Pin', title: 'T', url: 'https://example.com' });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe('pin_creative_1');
    });

    it('listAudiences devuelve elementos', async () => {
      const connector = getAdsConnector('pinterest_ads') as PinterestAdsConnector;
      const account = mockAccount('pinterest_ads');
      const result = await connector.listAudiences(account);
      expect(result.ok).toBe(true);
      expect(result.items.length).toBe(1);
    });
  });
});
