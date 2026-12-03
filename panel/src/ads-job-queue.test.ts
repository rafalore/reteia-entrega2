/**
 * ads-job-queue.test.ts - Tests for the asynchronous ads job queue.
 *
 * Validates enqueueing, processing, retry logic, idempotent scheduling,
 * concurrent worker protection, and the sync_metrics job flow that pulls
 * metrics from platform connectors into the local database.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';

/**
 * beforeAll - Ensure encryption and session secrets are set for tests.
 *
 * The job queue and connector helpers rely on encryption utilities that need
 * a key of at least 16 bytes; this guard avoids runtime failures.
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
  deleteAdCampaign,
  createAdSet,
  deleteAdSet,
  createAd,
  deleteAd,
  getAdMetrics,
} from './db';
import { getAdsConnector } from './ads-connectors';
import {
  enqueueAdsJob,
  listAdsJobs,
  getAdsJobById,
  processAdsJobs,
  retryAdsJob,
  deleteAdsJob,
  enqueueSyncMetricsJobs,
} from './ads-job-queue';

/**
 * Ads job queue - Tests for the ads background job processor.
 *
 * Covers pending job creation, sync_metrics processing, failure and retry,
 * job deletion, idempotent scheduling, and worker concurrency guards.
 */
describe('Ads job queue', () => {
  beforeEach(() => {
    // Reset all tables touched by the job queue tests.
    db.prepare('DELETE FROM ad_metrics').run();
    db.prepare('DELETE FROM ads').run();
    db.prepare('DELETE FROM ad_sets').run();
    db.prepare('DELETE FROM ad_campaigns').run();
    db.prepare('DELETE FROM ad_accounts').run();
    db.prepare('DELETE FROM ads_jobs').run();
  });

  /**
   * seedAccount - Create a minimal Meta Ads account for job queue tests.
   * @returns The created AdAccount row.
   */
  function seedAccount() {
    return createAdAccount({ channel: 'meta_ads', adAccountId: 'act_123', accessToken: 'token', createdBy: null });
  }

  /**
   * seedCampaignAdAdSet - Create a linked campaign, ad set, and ad row.
   * @param accountId - Parent ad account id.
   * @returns Object containing the created campaign, ad set, and ad rows.
   */
  function seedCampaignAdAdSet(accountId: number) {
    const campaign = createAdCampaign({
      adAccountId: accountId,
      name: 'C test',
      network: 'meta_ads',
      externalCampaignId: 'c-1',
      createdBy: null,
    });
    const adset = createAdSet({
      campaignId: campaign.id,
      name: 'S test',
      externalAdsetId: 's-1',
    });
    const ad = createAd({
      adSetId: adset.id,
      name: 'A test',
      externalAdId: 'a-1',
    });
    return { campaign, adset, ad };
  }

  it('encola un job y lo lista como pending', () => {
    const job = enqueueAdsJob('sync_metrics', { accountId: 1, since: '2026-01-01', until: '2026-01-07' }, 'meta_ads');
    expect(job.status).toBe('pending');
    expect(getAdsJobById(job.id)?.type).toBe('sync_metrics');
    expect(listAdsJobs({ status: 'pending' }).length).toBe(1);
  });

  it('procesa un job sync_metrics y guarda metricas', async () => {
    const account = seedAccount();
    const { campaign, adset, ad } = seedCampaignAdAdSet(account.id);

    const connector = getAdsConnector('meta_ads') as any;
    const originalGetMetrics = connector.getMetrics.bind(connector);
    // Stub the connector's metrics fetcher to return deterministic data without
    // hitting the live Meta Ads API.
    connector.getMetrics = async () => ({
      ok: true,
      metrics: [
        {
          date: '2026-01-01',
          network: 'meta_ads',
          impressions: 100,
          clicks: 10,
          spend: 5.5,
          conversions: 1,
          ctr: 0.1,
          cpc: 0.55,
          cpm: 55,
          reach: 80,
          frequency: 1.2,
          video_views: 0,
          engagement: 0,
          raw: { campaign_id: 'c-1', adset_id: 's-1', ad_id: 'a-1' },
        },
      ],
    });

    try {
      enqueueAdsJob('sync_metrics', { accountId: account.id, since: '2026-01-01', until: '2026-01-07' }, 'meta_ads');
      const result = await processAdsJobs();
      expect(result.processed).toBe(1);

      const jobs = listAdsJobs({ status: 'done' });
      expect(jobs.length).toBe(1);

      const metrics = getAdMetrics({ campaignId: campaign.id, adsetId: adset.id, adId: ad.id });
      expect(metrics.length).toBe(1);
      expect(metrics[0].impressions).toBe(100);
      expect(metrics[0].spend).toBe(5.5);
    } finally {
      connector.getMetrics = originalGetMetrics;
    }
  });

  it('marca job como failed y permite reintentar', async () => {
    const account = seedAccount();
    const connector = getAdsConnector('meta_ads') as any;
    const originalGetMetrics = connector.getMetrics.bind(connector);
    // Stub the connector's metrics fetcher to simulate a permanent API failure.
    connector.getMetrics = async () => ({ ok: false, metrics: [], error: 'API error' });

    try {
      const job = enqueueAdsJob('sync_metrics', { accountId: account.id, since: '2026-01-01', until: '2026-01-07' }, 'meta_ads');
      await processAdsJobs();
      const afterFirst = getAdsJobById(job.id)!;
      // With retry backoff, the first failure keeps the job pending for retry.
      expect(afterFirst.status).toBe('pending');
      expect(afterFirst.retries).toBe(1);
      expect(afterFirst.error).toContain('API error');

      // Force immediate retries until the maximum number of attempts is exhausted.
      for (let i = 0; i < 4; i++) {
        db.prepare("UPDATE ads_jobs SET run_after = NULL WHERE id = ?").run(job.id);
        await processAdsJobs();
      }
      const failed = getAdsJobById(job.id)!;
      expect(failed.status).toBe('failed');
      expect(failed.retries).toBeGreaterThanOrEqual(3);

      retryAdsJob(job.id);
      const retried = getAdsJobById(job.id)!;
      expect(retried.status).toBe('pending');
      expect(retried.retries).toBe(0);
      expect(retried.error).toBeNull();
    } finally {
      connector.getMetrics = originalGetMetrics;
    }
  });

  it('elimina un job', () => {
    const job = enqueueAdsJob('sync_metrics', { accountId: 1 }, 'meta_ads');
    deleteAdsJob(job.id);
    expect(getAdsJobById(job.id)).toBeUndefined();
  });

  it('encola sync_metrics para cuentas activas sin duplicados', () => {
    const account = seedAccount();
    const first = enqueueSyncMetricsJobs();
    expect(first.enqueued).toBe(1);
    const second = enqueueSyncMetricsJobs();
    expect(second.enqueued).toBe(0);
    expect(second.skipped).toBe(1);
  });

  it('no procesa jobs si ya hay worker en ejecucion', async () => {
    const account = seedAccount();
    const connector = getAdsConnector('meta_ads') as any;
    const originalGetMetrics = connector.getMetrics.bind(connector);
    // Slow down the connector so a concurrent processAdsJobs call overlaps.
    connector.getMetrics = async () => {
      await new Promise((r) => setTimeout(r, 100));
      return { ok: true, metrics: [] };
    };

    try {
      enqueueAdsJob('sync_metrics', { accountId: account.id, since: '2026-01-01', until: '2026-01-07' }, 'meta_ads');
      const promise = processAdsJobs();
      const concurrent = processAdsJobs();
      const [r1, r2] = await Promise.all([promise, concurrent]);
      // Only one of the two concurrent workers should process the single job.
      expect(r1.processed + r2.processed).toBe(1);
    } finally {
      connector.getMetrics = originalGetMetrics;
    }
  });
});
