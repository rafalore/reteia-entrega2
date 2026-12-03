import { db, getAdAccounts, updateAdStatus, createNotification } from './db';
import { createAuditLog } from './rbac';
import { syncMetricsForAccount } from './ads-job-queue';
import { logger } from './logger';

function formatDateYMD(d: Date): string {
  return d.toISOString().split('T')[0];
}

export async function syncAllAdMetrics(options?: {
  since?: string;
  until?: string;
}): Promise<{ saved: number; errors: number; errorMessages: string[] }> {
  const until = options?.until || formatDateYMD(new Date());
  const since = options?.since || formatDateYMD(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));

  const accounts = getAdAccounts({ status: 'active' });
  let saved = 0;
  let errors = 0;
  const errorMessages: string[] = [];

  for (const account of accounts) {
    const result = await syncMetricsForAccount(account, since, until);
    if (!result.ok) {
      errors++;
      errorMessages.push(`${account.channel}: ${result.error}`);
    } else {
      saved += result.saved;
    }
  }

  logger.info(`[ads-jobs] syncAllAdMetrics: ${saved} métricas guardadas, ${errors} errores`);
  return { saved, errors, errorMessages };
}

export interface AdsOptimizationOptions {
  ctrThreshold?: number;
  spendRatioThreshold?: number;
  minImpressions?: number;
  sinceDays?: number;
}

export async function runAdsOptimization(options: AdsOptimizationOptions = {}): Promise<{ paused: number; actions: string[] }> {
  const ctrThreshold = options.ctrThreshold ?? 0.005;
  const spendRatioThreshold = options.spendRatioThreshold ?? 1.0;
  const minImpressions = options.minImpressions ?? 1000;
  const sinceDays = options.sinceDays ?? 14;

  const since = new Date();
  since.setDate(since.getDate() - sinceDays);
  const sinceStr = since.toISOString().split('T')[0];

  const activeAds = db.prepare(`
    SELECT
      ads.id,
      ads.name,
      ads.ad_set_id,
      COALESCE(ad_sets.budget_amount, ad_campaigns.budget_amount) as budget_amount
    FROM ads
    JOIN ad_sets ON ad_sets.id = ads.ad_set_id
    JOIN ad_campaigns ON ad_campaigns.id = ad_sets.campaign_id
    WHERE ads.status = 'active'
  `).all() as Array<{ id: number; name: string; ad_set_id: number; budget_amount: number | null }>;

  let paused = 0;
  const actions: string[] = [];

  for (const ad of activeAds) {
    const metrics = db.prepare(`
      SELECT
        COALESCE(SUM(impressions), 0) as impressions,
        COALESCE(SUM(clicks), 0) as clicks,
        COALESCE(SUM(spend), 0) as spend,
        COALESCE(SUM(conversions), 0) as conversions
      FROM ad_metrics
      WHERE ad_id = ? AND metric_date >= ?
    `).get(ad.id, sinceStr) as { impressions: number; clicks: number; spend: number; conversions: number };

    const impressions = Number(metrics.impressions) || 0;
    const clicks = Number(metrics.clicks) || 0;
    const spend = Number(metrics.spend) || 0;
    const conversions = Number(metrics.conversions) || 0;
    const ctr = impressions > 0 ? clicks / impressions : 0;

    let reason: string | null = null;

    if (impressions >= minImpressions && ctr < ctrThreshold) {
      reason = `CTR ${(ctr * 100).toFixed(2)}% por debajo del umbral ${(ctrThreshold * 100).toFixed(2)}% (${impressions} impresiones).`;
    } else if (ad.budget_amount && spend > ad.budget_amount * spendRatioThreshold && conversions === 0) {
      reason = `Gasto ${spend.toFixed(2)} supera el presupuesto ${ad.budget_amount.toFixed(2)} sin conversiones.`;
    }

    if (reason) {
      try {
        updateAdStatus(ad.id, 'paused');
        const message = `Ad "${ad.name}" (#${ad.id}) pausado automáticamente: ${reason}`;
        createNotification('warning', 'Optimización automática de Ads', message, `/admin/ads/ads/${ad.id}/edit`);
        createAuditLog({
          user_id: null,
          username: 'system',
          action: 'auto_pause',
          resource: 'ads_ad',
          resource_id: String(ad.id),
          details: message,
          ip_address: null,
        });
        actions.push(message);
        paused++;
      } catch (err: any) {
        logger.error(`[ads-jobs] Error pausando ad ${ad.id}:`, err.message);
      }
    }
  }

  logger.info(`[ads-jobs] runAdsOptimization: ${paused} ads pausados`);
  return { paused, actions };
}
