import {
  db,
  getAdAccountById,
  getAdAccounts,
  getAdById,
  getAdCampaignById,
  getAdCreativeById,
  getAdSetById,
  listAdCampaigns,
  listAdSets,
  listAds,
  updateAd,
  updateAdCampaign,
  updateAdCreative,
  updateAdSet,
  upsertAdMetric,
} from './db';
import { logger } from './logger';
import { getAdsConnector } from './ads-connectors';
import type { AdsPlatform } from './ads-rate-limiter';
import type { AdAccount, AdCampaign, AdSet, Ad } from './db';

export type AdsJobType = 'sync_metrics' | 'create_campaign' | 'create_adset' | 'create_ad' | 'create_creative' | 'sync_campaigns' | 'boost_push';
export type AdsJobStatus = 'pending' | 'running' | 'done' | 'failed';

export interface AdsJob {
  id: number;
  type: AdsJobType;
  platform: string | null;
  payload_json: string;
  status: AdsJobStatus;
  retries: number;
  error: string | null;
  run_after: string | null;
  tenant_id: string;
  created_at: string;
  updated_at: string;
}

export interface AdsJobPayload {
  [key: string]: unknown;
}

type JobHandlerResult = { ok: boolean; message?: string; error?: string };
type JobHandler = (job: AdsJob) => Promise<JobHandlerResult>;

function ensureTable() {
  // CW-169 A2: bases creadas antes del scoping multi-tenant no tienen tenant_id;
  // agregarla antes de crear el índice para no romper el arranque.
  const adsJobsTableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ads_jobs'")
    .get();
  if (adsJobsTableExists) {
    try {
      db.exec("ALTER TABLE ads_jobs ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';");
    } catch (e: any) {
      if (!e.message?.includes('duplicate column')) {
        logger.warn('[ads-jobs] No se pudo agregar tenant_id a ads_jobs:', e.message);
      }
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS ads_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      platform TEXT,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'done', 'failed')),
      retries INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      run_after TEXT,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ads_jobs_status ON ads_jobs(status);
    CREATE INDEX IF NOT EXISTS idx_ads_jobs_type ON ads_jobs(type);
    CREATE INDEX IF NOT EXISTS idx_ads_jobs_platform ON ads_jobs(platform);
    CREATE INDEX IF NOT EXISTS idx_ads_jobs_run_after ON ads_jobs(run_after);
    CREATE INDEX IF NOT EXISTS idx_ads_jobs_created_at ON ads_jobs(created_at);
    CREATE INDEX IF NOT EXISTS idx_ads_jobs_tenant_id ON ads_jobs(tenant_id);
  `);
}
ensureTable();

function rowToJob(row: Record<string, unknown>): AdsJob {
  return {
    id: Number(row.id),
    type: String(row.type) as AdsJobType,
    platform: row.platform ? String(row.platform) : null,
    payload_json: String(row.payload_json || '{}'),
    status: String(row.status) as AdsJobStatus,
    retries: Number(row.retries) || 0,
    error: row.error ? String(row.error) : null,
    run_after: row.run_after ? String(row.run_after) : null,
    tenant_id: row.tenant_id ? String(row.tenant_id) : 'default',
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function formatDateYMD(d: Date): string {
  return d.toISOString().split('T')[0];
}

function safeJsonParse<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

// --------------------------------------------------------------------------
// Public DB helpers
// --------------------------------------------------------------------------

/**
 * Inserts a new pending ads job into the queue.
 * @param type - Job type (sync_metrics, create_campaign, etc.).
 * @param payload - Arbitrary JSON-serializable payload for the handler.
 * @param platform - Optional platform/channel the job belongs to.
 * @returns The created ads job record.
 */
export function enqueueAdsJob(
  type: AdsJobType,
  payload: AdsJobPayload,
  platform?: AdsPlatform | string | null,
  tenantId?: string
): AdsJob {
  const result = db
    .prepare(
      `INSERT INTO ads_jobs (type, platform, payload_json, status, retries, run_after, tenant_id, created_at, updated_at)
       VALUES (?, ?, ?, 'pending', 0, NULL, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    )
    .run(type, platform ?? null, JSON.stringify(payload), tenantId ?? 'default');
  return getAdsJobById(Number(result.lastInsertRowid))!;
}

/**
 * Fetches a single ads job by its database id.
 * @param id - Job id.
 * @returns The job record or undefined if not found.
 */
export function getAdsJobById(id: number): AdsJob | undefined {
  const row = db.prepare('SELECT * FROM ads_jobs WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToJob(row) : undefined;
}

/**
 * Lists ads jobs with optional filters ordered by creation date descending.
 * @param filters - Optional status, type, platform and limit filters.
 * @returns Matching ads job records.
 */
export function listAdsJobs(filters?: { status?: AdsJobStatus; type?: AdsJobType; platform?: string; tenantId?: string; limit?: number }): AdsJob[] {
  let sql = 'SELECT * FROM ads_jobs WHERE 1=1';
  const params: any[] = [];
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.type) {
    sql += ' AND type = ?';
    params.push(filters.type);
  }
  if (filters?.platform) {
    sql += ' AND platform = ?';
    params.push(filters.platform);
  }
  if (filters?.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(filters.tenantId);
  }
  sql += ' ORDER BY created_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return (db.prepare(sql).all(...params) as Record<string, unknown>[]).map(rowToJob);
}

/**
 * Returns the number of ads jobs grouped by status, optionally filtered by
 * type and platform.
 * @param filters - Optional type and platform filters.
 * @returns Counts for pending, running, done and failed statuses.
 */
export function countAdsJobsByStatus(filters?: { type?: AdsJobType; platform?: string; tenantId?: string }): Record<AdsJobStatus, number> {
  let sql = "SELECT status, COUNT(*) as c FROM ads_jobs WHERE status IN ('pending','running','done','failed')";
  const params: any[] = [];
  if (filters?.type) {
    sql += ' AND type = ?';
    params.push(filters.type);
  }
  if (filters?.platform) {
    sql += ' AND platform = ?';
    params.push(filters.platform);
  }
  if (filters?.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(filters.tenantId);
  }
  sql += ' GROUP BY status';
  const rows = db.prepare(sql).all(...params) as { status: AdsJobStatus; c: number }[];
  const counts: Record<AdsJobStatus, number> = { pending: 0, running: 0, done: 0, failed: 0 };
  for (const row of rows) {
    counts[row.status] = Number(row.c) || 0;
  }
  return counts;
}

/**
 * Resets a failed ads job back to pending so it can be retried.
 * @param id - Job id to retry.
 * @returns The updated job record, or undefined if not found.
 */
export function retryAdsJob(id: number): AdsJob | undefined {
  const job = getAdsJobById(id);
  if (!job || job.status !== 'failed') return job;
  db.prepare(
    "UPDATE ads_jobs SET status = 'pending', retries = 0, error = NULL, run_after = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(id);
  return getAdsJobById(id);
}

/**
 * Permanently deletes an ads job by id.
 * @param id - Job id to delete.
 */
export function deleteAdsJob(id: number) {
  db.prepare('DELETE FROM ads_jobs WHERE id = ?').run(id);
}

// --------------------------------------------------------------------------
// Metrics sync handler
// --------------------------------------------------------------------------

/**
 * Fetches ad metrics from a platform connector for a date range and persists
 * them locally, mapping external campaign/adset/ad ids to internal records.
 * @param account - Ads account to sync.
 * @param since - Start date in YYYY-MM-DD format.
 * @param until - End date in YYYY-MM-DD format.
 * @returns Result indicating success and how many metric rows were saved.
 */
export async function syncMetricsForAccount(
  account: AdAccount,
  since: string,
  until: string
): Promise<{ ok: boolean; saved: number; error?: string }> {
  const connector = getAdsConnector(account.channel);
  if (!connector) {
    return { ok: false, saved: 0, error: `${account.channel}: sin conector` };
  }

  const result = await connector.getMetrics(account, { since, until });
  if (!result.ok) {
    return { ok: false, saved: 0, error: `${account.channel}: ${result.error}` };
  }

  const accountCampaigns = listAdCampaigns({ adAccountId: account.id });
  const campaignMap = new Map<string, number>();
  for (const campaign of accountCampaigns) {
    if (campaign.external_campaign_id) campaignMap.set(campaign.external_campaign_id, campaign.id);
  }

  const accountAdsetIds = new Set(accountCampaigns.map((c: AdCampaign) => c.id));
  const accountAdSets = listAdSets({}).filter((s: AdSet) => accountAdsetIds.has(s.campaign_id));
  const adsetMap = new Map<string, number>();
  for (const adset of accountAdSets) {
    if (adset.external_adset_id) adsetMap.set(adset.external_adset_id, adset.id);
  }

  const accountAdIds = new Set(accountAdSets.map((s: AdSet) => s.id));
  const accountAds = listAds({}).filter((a: Ad) => accountAdIds.has(a.ad_set_id));
  const adMap = new Map<string, number>();
  for (const ad of accountAds) {
    if (ad.external_ad_id) adMap.set(ad.external_ad_id, ad.id);
  }

  let saved = 0;
  for (const row of result.metrics) {
    const raw = row.raw || {};
    const campaignExternalId = String(raw.campaign_id || raw.campaignId || '');
    const adsetExternalId = String(raw.adset_id || raw.adsetId || '');
    const adExternalId = String(raw.ad_id || raw.adId || '');

    const campaignId = campaignExternalId ? campaignMap.get(campaignExternalId) : undefined;
    const adsetId = adsetExternalId ? adsetMap.get(adsetExternalId) : undefined;
    const adId = adExternalId ? adMap.get(adExternalId) : undefined;

    if (!campaignId || !adsetId || !adId) continue;

    upsertAdMetric({
      adId,
      campaignId,
      adsetId,
      metricDate: row.date,
      network: row.network,
      impressions: row.impressions,
      clicks: row.clicks,
      spend: row.spend,
      conversions: row.conversions,
      ctr: row.ctr,
      cpc: row.cpc,
      cpm: row.cpm,
      reach: row.reach,
      frequency: row.frequency,
      videoViews: row.video_views,
      engagement: row.engagement,
      rawJson: raw,
    });
    saved++;
  }

  return { ok: true, saved };
}

async function handleSyncMetricsJob(job: AdsJob): Promise<JobHandlerResult> {
  const payload = safeJsonParse<Record<string, unknown>>(job.payload_json, {});
  const accountId = Number(payload.accountId);
  if (!accountId || Number.isNaN(accountId)) {
    return { ok: false, error: 'accountId inválido' };
  }
  const account = getAdAccountById(accountId);
  if (!account) {
    return { ok: false, error: `Cuenta de ads ${accountId} no encontrada` };
  }
  const since = String(payload.since || formatDateYMD(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)));
  const until = String(payload.until || formatDateYMD(new Date()));
  const result = await syncMetricsForAccount(account, since, until);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  return { ok: true, message: `${result.saved} métricas guardadas` };
}

const jobHandlers: Record<AdsJobType, JobHandler> = {
  sync_metrics: handleSyncMetricsJob,
  create_campaign: async () => ({ ok: false, error: 'Handler no implementado' }),
  create_adset: async () => ({ ok: false, error: 'Handler no implementado' }),
  create_ad: async () => ({ ok: false, error: 'Handler no implementado' }),
  create_creative: async () => ({ ok: false, error: 'Handler no implementado' }),
  sync_campaigns: async () => ({ ok: false, error: 'Handler no implementado' }),
  boost_push: handleBoostPushJob,
};

// --------------------------------------------------------------------------
// Boost push handler
// --------------------------------------------------------------------------

/**
 * Parse a JSON column tolerating malformed values.
 */
function safeColumnJson(text: string | null | undefined): Record<string, unknown> {
  try {
    const parsed = JSON.parse(text || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Pushes a locally-created boost hierarchy (campaign → ad set → creative → ad)
 * to the ad network. Each external id is persisted as soon as its stage
 * succeeds, so re-running the job after a failure only retries the missing
 * stages (idempotent retry). Errors are reported with the failing stage.
 */
async function handleBoostPushJob(job: AdsJob): Promise<JobHandlerResult> {
  const payload = safeJsonParse<Record<string, unknown>>(job.payload_json, {});
  const adId = Number(payload.adId);
  if (!adId || Number.isNaN(adId)) {
    return { ok: false, error: 'adId inválido' };
  }
  const tenantId = payload.tenantId ? String(payload.tenantId) : undefined;

  const ad = getAdById(adId, tenantId);
  if (!ad) return { ok: false, error: `Ad ${adId} no encontrado` };
  const adset = getAdSetById(ad.ad_set_id, tenantId);
  if (!adset) return { ok: false, error: `Ad set del ad ${adId} no encontrado` };
  const campaign = getAdCampaignById(adset.campaign_id, tenantId);
  if (!campaign) return { ok: false, error: `Campaña del ad set ${adset.id} no encontrada` };
  const account = getAdAccountById(campaign.ad_account_id, tenantId);
  if (!account) return { ok: false, error: `Cuenta de Ads ${campaign.ad_account_id} no encontrada` };

  const connector = getAdsConnector(account.channel);
  if (!connector) return { ok: false, error: `Sin conector para el canal ${account.channel}` };

  const creative = ad.creative_id ? getAdCreativeById(ad.creative_id, tenantId) : undefined;

  // Stage 1: campaign. Meta budgets are expressed in cents.
  if (!campaign.external_campaign_id) {
    const result = await connector.createCampaign(account, {
      name: campaign.name,
      objective: campaign.objective || 'awareness',
      status: 'PAUSED',
      daily_budget: campaign.budget_amount ? Math.round(campaign.budget_amount * 100) : undefined,
    });
    if (!result.ok || !result.externalId) {
      return { ok: false, error: `Etapa 'campaña': ${result.error || result.message}` };
    }
    updateAdCampaign(campaign.id, { external_campaign_id: result.externalId, status: 'active' });
    campaign.external_campaign_id = result.externalId;
  }

  // Stage 2: ad set, honoring stored placements (e.g. Instagram-only).
  if (!adset.external_adset_id) {
    const placement = safeColumnJson(adset.placement_json);
    // The boost form stores free-text audience notes under `description`,
    // which Meta rejects; strip it and default to broad targeting.
    const targeting = safeColumnJson(adset.targeting_json);
    delete targeting.description;
    const result = await connector.createAdSet(account, campaign.external_campaign_id, {
      name: adset.name,
      status: 'PAUSED',
      daily_budget: adset.budget_amount ? Math.round(adset.budget_amount * 100) : undefined,
      targeting,
      publisher_platforms: placement.publisher_platforms,
      facebook_positions: placement.facebook_positions,
      instagram_positions: placement.instagram_positions,
      messenger_positions: placement.messenger_positions,
      audience_network_positions: placement.audience_network_positions,
      device_platforms: placement.device_platforms,
    });
    if (!result.ok || !result.externalId) {
      return { ok: false, error: `Etapa 'ad set': ${result.error || result.message}` };
    }
    updateAdSet(adset.id, { external_adset_id: result.externalId, status: 'active' });
    adset.external_adset_id = result.externalId;
  }

  // Stage 3: creative. Existing Instagram posts are promoted via object_story_id.
  let creativeExternalId = creative?.external_creative_id || null;
  if (!creativeExternalId) {
    if (!creative) return { ok: false, error: "Etapa 'creativo': el ad no tiene creativo asignado" };
    const metadata = safeColumnJson(creative.metadata);
    const pageId = metadata.page_id ? String(metadata.page_id) : '';
    const igMediaId = metadata.ig_media_id ? String(metadata.ig_media_id) : '';
    const result = metadata.boost_mode === 'existing_post' && pageId && igMediaId
      ? await connector.createCreative(account, {
          name: creative.name,
          object_story_id: `${pageId}_${igMediaId}`,
        })
      : await connector.createCreative(account, {
          name: creative.name,
          object_story_spec: {
            page_id: account.network_account_id || undefined,
            link_data: {
              message: creative.body || '',
              link: creative.url || 'https://example.com',
              caption: creative.title || '',
              call_to_action: { type: creative.call_to_action || 'LEARN_MORE' },
            },
          },
        });
    if (!result.ok || !result.externalId) {
      return { ok: false, error: `Etapa 'creativo': ${result.error || result.message}` };
    }
    updateAdCreative(creative.id, { external_creative_id: result.externalId, status: 'active' });
    creativeExternalId = result.externalId;
  }

  // Stage 4: ad.
  if (!ad.external_ad_id) {
    const result = await connector.createAd(account, adset.external_adset_id, creativeExternalId, {
      name: ad.name,
      status: 'PAUSED',
    });
    if (!result.ok || !result.externalId) {
      return { ok: false, error: `Etapa 'ad': ${result.error || result.message}` };
    }
    updateAd(ad.id, { external_ad_id: result.externalId, status: 'active' });
    ad.external_ad_id = result.externalId;
  }

  return { ok: true, message: `Boost publicado (campaña ${campaign.external_campaign_id})` };
}

// --------------------------------------------------------------------------
// Worker
// --------------------------------------------------------------------------

let isProcessing = false;

function listPendingAdsJobs(limit = 100): AdsJob[] {
  return (
    db
      .prepare(
        "SELECT * FROM ads_jobs WHERE status = 'pending' AND (run_after IS NULL OR run_after <= datetime('now')) ORDER BY created_at ASC LIMIT ?"
      )
      .all(limit) as Record<string, unknown>[]
  ).map(rowToJob);
}

function lockJob(id: number) {
  db.prepare("UPDATE ads_jobs SET status = 'running', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
}

function markJobDone(id: number) {
  db.prepare("UPDATE ads_jobs SET status = 'done', error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
}

function markJobFailed(id: number, retries: number, error: string) {
  const maxRetries = 3;
  if (retries >= maxRetries) {
    db.prepare(
      "UPDATE ads_jobs SET status = 'failed', retries = ?, error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
    ).run(retries, error, id);
    return;
  }
  const backoffSeconds = 60 * Math.pow(2, retries);
  db.prepare(
    "UPDATE ads_jobs SET status = 'pending', retries = ?, error = ?, run_after = datetime('now', ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(retries, error, `+${backoffSeconds} seconds`, id);
}

async function runSingleJob(job: AdsJob): Promise<void> {
  const handler = jobHandlers[job.type];
  if (!handler) {
    markJobFailed(job.id, job.retries + 1, `Handler no encontrado para ${job.type}`);
    return;
  }

  lockJob(job.id);
  logger.info(`[AdsJobQueue] Ejecutando job ${job.id} (${job.type}${job.platform ? ` / ${job.platform}` : ''})`);
  try {
    const result = await handler(job);
    if (result.ok) {
      markJobDone(job.id);
      logger.info(`[AdsJobQueue] Job ${job.id} completado: ${result.message || 'OK'}`);
    } else {
      markJobFailed(job.id, job.retries + 1, result.error || 'Error desconocido');
      logger.warn(`[AdsJobQueue] Job ${job.id} falló: ${result.error}`);
    }
  } catch (err: any) {
    const msg = err?.message || String(err);
    markJobFailed(job.id, job.retries + 1, msg);
    logger.error(`[AdsJobQueue] Job ${job.id} error inesperado:`, msg);
  }
}

async function runPlatformJobs(platform: string, jobs: AdsJob[]): Promise<void> {
  for (const job of jobs) {
    await runSingleJob(job);
  }
}

/**
 * Processes pending ads jobs sequentially per platform.
 * Jobs from different platforms may run in parallel.
 * @returns Total processed count and a breakdown per platform.
 */
export async function processAdsJobs(): Promise<{ processed: number; byPlatform: Record<string, number> }> {
  if (isProcessing) return { processed: 0, byPlatform: {} };
  isProcessing = true;
  try {
    const jobs = listPendingAdsJobs(100);
    if (!jobs.length) return { processed: 0, byPlatform: {} };

    const byPlatform = new Map<string, AdsJob[]>();
    for (const job of jobs) {
      const platform = job.platform || '__default__';
      if (!byPlatform.has(platform)) byPlatform.set(platform, []);
      byPlatform.get(platform)!.push(job);
    }

    const summary: Record<string, number> = {};
    for (const [platform, platformJobs] of byPlatform) {
      summary[platform] = platformJobs.length;
    }

    await Promise.all(
      Array.from(byPlatform.entries()).map(([platform, platformJobs]) => runPlatformJobs(platform, platformJobs))
    );

    logger.info(`[AdsJobQueue] Procesados ${jobs.length} jobs`, summary);
    return { processed: jobs.length, byPlatform: summary };
  } finally {
    isProcessing = false;
  }
}

// --------------------------------------------------------------------------
// Cron helpers
// --------------------------------------------------------------------------

function hasPendingOrRunningSyncMetrics(accountId: number): boolean {
  const row = db
    .prepare(
      "SELECT COUNT(*) as c FROM ads_jobs WHERE type = 'sync_metrics' AND status IN ('pending','running') AND payload_json LIKE ?"
    )
    .get(`%"accountId":${accountId}%`) as { c: number } | undefined;
  return (row?.c ?? 0) > 0;
}

/**
 * Enqueues a sync_metrics job for every active ads account.
 * Skips accounts that already have a pending or running sync_metrics job.
 * @param daysBack - Number of days of historical metrics to sync (default 7).
 * @returns Number of jobs enqueued and skipped.
 */
export function enqueueSyncMetricsJobs(daysBack = 7): { enqueued: number; skipped: number } {
  const since = formatDateYMD(new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000));
  const until = formatDateYMD(new Date());
  const accounts = getAdAccounts({ status: 'active' });
  let enqueued = 0;
  let skipped = 0;

  for (const account of accounts) {
    if (hasPendingOrRunningSyncMetrics(account.id)) {
      skipped++;
      continue;
    }
    enqueueAdsJob('sync_metrics', { accountId: account.id, since, until }, account.channel);
    enqueued++;
  }

  logger.info(`[AdsJobQueue] Encolados ${enqueued} jobs sync_metrics (skipped ${skipped})`);
  return { enqueued, skipped };
}
