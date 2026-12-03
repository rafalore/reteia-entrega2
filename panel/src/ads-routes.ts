/**
 * ads-routes.ts - HTTP routes for the Ads module
 *
 * Exposes dashboards, CRUD handlers, synchronization, push/toggle actions,
 * metrics import, A/B testing, and post boosting for advertising campaigns.
 * The router delegates to database models and connector-specific drivers for
 * external ad network communication.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  db,
  createAdCampaign,
  listAdCampaigns,
  getAdCampaignById,
  updateAdCampaign,
  deleteAdCampaign,
  updateAdCampaignStatus,
  updateAdCampaignSyncError,
  createAdSet,
  listAdSets,
  getAdSetById,
  updateAdSet,
  deleteAdSet,
  updateAdSetStatus,
  updateAdSetSyncError,
  createAudienceSegment,
  listAudienceSegments,
  getAudienceSegmentById,
  updateAudienceSegment,
  deleteAudienceSegment,
  
  createAdCreative,
  listAdCreatives,
  getAdCreativeById,
  updateAdCreative,
  deleteAdCreative,
  createAd,
  listAds,
  getAdById,
  updateAd,
  deleteAd,
  updateAdStatus,
  
  getAdMetrics,
  upsertAdMetric,
  
  getAdAccountById,
  getAdAccounts,
  getDraftById,
  getPublicationById,
  getMediaAssetById,
  getAllMediaAssets,
  getAllInstagramAccounts,
  getInstagramAccountById,
  type AdCampaign,
  type AdSet,
  type AudienceSegment,
  type AdCreative,
  type Ad,
  type InstagramAccount,
  
  
  type AdCampaignStatus,
  type AdSetStatus,
  type AdStatus,
  type AdCreativeStatus,
  type Draft,
  type Publication,
  createAdAbTest,
  getAdAbTestResults,
  pickAdAbTestWinner,
  getAdAbTestById,
  assignAdsToAbTest,
  getAbTestAdVariants,
  updateAbTest,
} from './db';
import { getAdsConnector } from './ads-connectors';
import { listAdsJobs, countAdsJobsByStatus, retryAdsJob, deleteAdsJob, processAdsJobs, enqueueAdsJob, type AdsJob } from './ads-job-queue';
import { requirePermission, audit } from './rbac';
import * as views from './views';
import { parseFormBody } from './security';
import { generateAdVariants, getAdsRecommendations } from './ads-ai';
import { requireFeature } from './features';
import { tenantIdForInsert, belongsToOtherTenant, type TenantContext } from './tenant';
import { config } from './config';
import { existsSync } from 'fs';
import { resolve } from 'path';

const adsRoutes = new Hono();

// Guard every ads route behind the 'ads' feature flag.
adsRoutes.use('*', requireFeature('ads'));

/**
 * getUser - Retrieve the authenticated user placed on the context by auth middleware.
 * @param c - Hono request context.
 * @returns User object.
 */
function getUser(c: Context): { id: number; username: string; role: string } {
  return c.get('user');
}

/**
 * getNonce - Return the request nonce when one was set by middleware.
 * @param c - Hono request context.
 * @returns Nonce string or undefined.
 */
function getNonce(c: Context): string | undefined {
  const nonce = c.get('nonce');
  return typeof nonce === 'string' ? nonce : undefined;
}

/**
 * renderHtml - Return an HTML response, casting status for Hono compatibility.
 * @param c - Hono request context.
 * @param html - HTML body.
 * @param status - Optional HTTP status code.
 * @returns HTML response.
 */
function renderHtml(c: Context, html: string, status?: number) {
  return c.html(html, status as any);
}

/**
 * redirectWithMessage - Redirect to a path with an encoded flash message.
 * @param c - Hono request context.
 * @param path - Destination path.
 * @param message - Message to display.
 * @param isError - Whether the message represents an error.
 * @returns Redirect response.
 */
function redirectWithMessage(c: Context, path: string, message: string, isError = false) {
  return c.redirect(`${path}?message=${encodeURIComponent(message)}&error=${isError ? 1 : 0}`);
}

/**
 * parseIdParam - Parse a named route parameter as an integer id.
 * @param c - Hono request context.
 * @param name - Parameter name.
 * @returns Parsed id or undefined when missing/invalid.
 */
function parseIdParam(c: Context, name: string): number | undefined {
  const raw = c.req.param(name);
  const id = raw ? parseInt(raw, 10) : NaN;
  return Number.isNaN(id) ? undefined : id;
}

/**
 * parseQueryNumber - Parse a query string parameter as an integer id.
 * @param c - Hono request context.
 * @param name - Query parameter name.
 * @returns Parsed id or undefined when missing/invalid.
 */
function parseQueryNumber(c: Context, name: string): number | undefined {
  const raw = c.req.query(name);
  if (!raw) return undefined;
  const id = parseInt(raw, 10);
  return Number.isNaN(id) ? undefined : id;
}

/**
 * mapApiStatus - Normalize an external ad network status to the local enum.
 * @param status - Raw status string from the network.
 * @returns Local status; defaults to active for unknown values.
 */
function mapApiStatus(status?: string): 'active' | 'paused' | 'archived' | 'draft' {
  const s = String(status || '').toUpperCase();
  if (s === 'ACTIVE') return 'active';
  if (s === 'PAUSED') return 'paused';
  if (s === 'ARCHIVED') return 'archived';
  return 'active';
}

/**
 * mapLocalStatusToApi - Convert a local status to the upper-case API representation.
 * @param status - Local status string.
 * @returns API status; defaults to PAUSED for unknown values.
 */
function mapLocalStatusToApi(status?: string): 'ACTIVE' | 'PAUSED' | 'ARCHIVED' {
  const s = String(status || '').toLowerCase();
  if (s === 'active') return 'ACTIVE';
  if (s === 'archived') return 'ARCHIVED';
  return 'PAUSED';
}

/**
 * apiStatusFromToggle - Compute the opposite active/paused status for toggles.
 * @param current - Current local status.
 * @returns API status to send to the network.
 */
function apiStatusFromToggle(current?: string): 'ACTIVE' | 'PAUSED' {
  return String(current || '').toLowerCase() === 'active' ? 'PAUSED' : 'ACTIVE';
}

/**
 * money - Format a numeric amount as Argentine pesos.
 * @param n - Numeric amount.
 * @returns Formatted currency string or '-' when absent.
 */
function money(n: number | null | undefined): string {
  if (n === null || n === undefined) return '-';
  return `$${Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * numberOrZero - Parse a string or number into a finite number.
 * @param n - Input value.
 * @returns Parsed number or 0 when invalid.
 */
function numberOrZero(n: unknown): number {
  const v = typeof n === 'string' ? parseFloat(n) : typeof n === 'number' ? n : NaN;
  return Number.isFinite(v) ? v : 0;
}

// --------------------------------------------------------------------------
// Multi-tenant scoping helpers (CW-169)
// --------------------------------------------------------------------------

/**
 * adsTenantContext - Resolve the tenant context for ads routes.
 *
 * The ads module is guarded by requirePermission, which authenticates the
 * session but does not attach the tenant context; derive it from the session
 * user instead. Fails closed when no tenant can be determined.
 * @param c - Hono request context.
 * @returns Tenant context for the current request.
 */
function adsTenantContext(c: Context): TenantContext {
  const existing = c.get('tenantContext') as TenantContext | undefined;
  if (existing) return existing;
  const user = c.get('user') as { id: number; tenantId?: string | null; partnerId?: string | null } | undefined;
  if (!user) throw new Error('Contexto de tenant no disponible: ruta sin autenticar.');
  if (user.tenantId) return { tenantId: user.tenantId, partnerId: user.partnerId ?? null, isOwner: false };
  if (user.id === 1) return { tenantId: null, partnerId: null, isOwner: true };
  throw new Error('Tenant requerido: usuario sin tenant asignado.');
}

/**
 * tscope - Tenant filter for list/get operations; undefined for the owner.
 * @param c - Hono request context.
 * @returns Tenant id or undefined when the owner sees everything.
 */
function tscope(c: Context): string | undefined {
  const ctx = adsTenantContext(c);
  return ctx.isOwner ? undefined : (ctx.tenantId ?? undefined);
}

/**
 * tinsert - Tenant value for new rows; owners write to the default tenant.
 * @param c - Hono request context.
 * @returns Tenant id to persist on INSERT.
 */
function tinsert(c: Context): string {
  return tenantIdForInsert(adsTenantContext(c));
}

/**
 * forbiddenForTenant - Whether a row belongs to another tenant (403).
 * @param c - Hono request context.
 * @param table - Table that holds the row (must have tenant_id).
 * @param id - Row id.
 * @returns True when the current tenant may not touch the row.
 */
function forbiddenForTenant(c: Context, table: string, id: number): boolean {
  return belongsToOtherTenant(db, adsTenantContext(c), table, id);
}

// --------------------------------------------------------------------------
// Zod schemas
// --------------------------------------------------------------------------

const campaignBodySchema = z.object({
  ad_account_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  name: z.string().min(1, 'El nombre es obligatorio').max(200),
  objective: z.string().max(100).optional().default(''),
  status: z.enum(['active', 'paused', 'archived', 'draft']).optional().default('draft'),
  budget_amount: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined || v === '' ? null : Number(v))),
  budget_type: z.enum(['daily', 'lifetime']).optional().nullable().default(null),
  start_date: z.string().max(20).optional().nullable().default(null),
  end_date: z.string().max(20).optional().nullable().default(null),
  bid_strategy: z.string().max(100).optional().default(''),
  network: z.string().max(50).optional().default(''),
});

const adSetBodySchema = z.object({
  campaign_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  name: z.string().min(1, 'El nombre es obligatorio').max(200),
  status: z.enum(['active', 'paused', 'archived', 'draft']).optional().default('draft'),
  audience_id: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined || v === '' ? null : Number(v))).nullable().default(null),
  budget_amount: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined || v === '' ? null : Number(v))),
  bid_amount: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined || v === '' ? null : Number(v))),
  optimization_goal: z.string().max(100).optional().default(''),
  targeting_json: z.string().optional().default('{}'),
  placement_json: z.string().optional().default('{}'),
});

const audienceBodySchema = z.object({
  ad_account_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  name: z.string().min(1, 'El nombre es obligatorio').max(200),
  network: z.string().max(50).optional().default(''),
  audience_type: z.enum(['custom', 'lookalike', 'saved', 'retargeting']).optional().nullable().default(null),
  source_json: z.string().optional().default('{}'),
  external_audience_id: z.string().max(100).optional().default(''),
  size_estimate: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined || v === '' ? null : Number(v))),
  status: z.enum(['active', 'inactive']).optional().default('active'),
});

const creativeBodySchema = z.object({
  ad_account_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  name: z.string().min(1, 'El nombre es obligatorio').max(200),
  network: z.string().max(50).optional().default(''),
  creative_type: z.enum(['image', 'video', 'carousel', 'text']).optional().nullable().default(null),
  asset_ids_json: z.string().optional().default('[]'),
  title: z.string().max(200).optional().default(''),
  body: z.string().max(2000).optional().default(''),
  call_to_action: z.string().max(100).optional().default(''),
  url: z.string().max(500).optional().default(''),
  external_creative_id: z.string().max(100).optional().default(''),
  status: z.enum(['active', 'inactive']).optional().default('active'),
});

const adBodySchema = z.object({
  ad_set_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  creative_id: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined || v === '' ? null : Number(v))).nullable().default(null),
  name: z.string().min(1, 'El nombre es obligatorio').max(200),
  status: z.enum(['active', 'paused', 'archived', 'draft']).optional().default('draft'),
  tracking_url: z.string().max(500).optional().default(''),
  external_ad_id: z.string().max(100).optional().default(''),
});

const metricsFilterSchema = z.object({
  since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

/**
 * findAdSetByExternal - Load an ad set by its external network identifier.
 * @param externalId - External ad set id.
 * @param tenantId - Tenant that owns the synced campaign (matches never cross tenants).
 * @returns Local ad set or undefined.
 */
function findAdSetByExternal(externalId: string, tenantId: string): AdSet | undefined {
  if (!externalId) return undefined;
  return db.prepare('SELECT * FROM ad_sets WHERE external_adset_id = ? AND tenant_id = ? LIMIT 1').get(externalId, tenantId) as AdSet | undefined;
}

/**
 * findAdByExternal - Load an ad by its external network identifier.
 * @param externalId - External ad id.
 * @param tenantId - Tenant that owns the synced campaign (matches never cross tenants).
 * @returns Local ad or undefined.
 */
function findAdByExternal(externalId: string, tenantId: string): Ad | undefined {
  if (!externalId) return undefined;
  return db.prepare('SELECT * FROM ads WHERE external_ad_id = ? AND tenant_id = ? LIMIT 1').get(externalId, tenantId) as Ad | undefined;
}

/**
 * formatDateYMD - Format a date as YYYY-MM-DD for metric filters.
 * @param d - Date to format.
 * @returns ISO date string without time.
 */
function formatDateYMD(d: Date): string {
  return d.toISOString().split('T')[0];
}

// --------------------------------------------------------------------------
// Dashboard
// --------------------------------------------------------------------------

// Ads dashboard: show summary counts and aggregate spend from local tables.
adsRoutes.get('/', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const accounts = getAdAccounts({ tenantId: tscope(c) });
  const campaigns = listAdCampaigns({ limit: 5, tenantId: tscope(c) });

  // Aggregate local state directly because the model layer does not expose counters.
  const tFilter = tscope(c) ? ' AND tenant_id = ?' : '';
  const tParams = tscope(c) ? [tscope(c)!] : [];
  const campaignsCount = db.prepare(`SELECT COUNT(*) as c FROM ad_campaigns WHERE 1=1${tFilter}`).get(...tParams) as { c: number };
  const activeCampaignsCount = db.prepare(`SELECT COUNT(*) as c FROM ad_campaigns WHERE status = 'active'${tFilter}`).get(...tParams) as { c: number };
  const adsetsCount = db.prepare(`SELECT COUNT(*) as c FROM ad_sets WHERE 1=1${tFilter}`).get(...tParams) as { c: number };
  const adsCount = db.prepare(`SELECT COUNT(*) as c FROM ads WHERE 1=1${tFilter}`).get(...tParams) as { c: number };
  const spendRow = db.prepare(`SELECT COALESCE(SUM(spend), 0) as total FROM ad_metrics WHERE 1=1${tFilter}`).get(...tParams) as { total: number };

  const stats = {
    campaigns: campaignsCount.c,
    activeCampaigns: activeCampaignsCount.c,
    adsets: adsetsCount.c,
    ads: adsCount.c,
    spend: spendRow.total,
    accounts: accounts.length,
  };

  return renderHtml(c, views.adsDashboardPage(user, stats, campaigns, accounts));
});

// --------------------------------------------------------------------------
// Campaigns
// --------------------------------------------------------------------------

adsRoutes.get('/campaigns', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const status = c.req.query('status') || undefined;
  const accountId = parseQueryNumber(c, 'account_id');
  const search = c.req.query('search') || undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';

  const campaigns = listAdCampaigns({
    status: status as AdCampaign['status'],
    adAccountId: accountId,
    search,
    tenantId: tscope(c),
  });
  const accounts = getAdAccounts({ tenantId: tscope(c) });

  return renderHtml(c, views.adCampaignsPage(user, campaigns, accounts, { status, accountId, search }, message, isError));
});

adsRoutes.get('/campaigns/new', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const accounts = getAdAccounts({ tenantId: tscope(c) });
  return renderHtml(c, views.adCampaignFormPage(user, undefined, accounts, 'new'));
});

adsRoutes.post('/campaigns/new', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, campaignBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, '/admin/ads/campaigns/new', 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  if (forbiddenForTenant(c, 'ad_accounts', data.ad_account_id)) return c.text('Prohibido', 403);
  const campaign = createAdCampaign({
    tenantId: tinsert(c),
    adAccountId: data.ad_account_id,
    name: data.name,
    objective: data.objective || null,
    status: data.status,
    budgetAmount: data.budget_amount,
    budgetType: data.budget_type,
    startDate: data.start_date,
    endDate: data.end_date,
    bidStrategy: data.bid_strategy || null,
    network: data.network || null,
    createdBy: user.id,
  });

  audit(c, 'create', 'ads_campaign', campaign.id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/campaigns', 'Campaña creada');
});

adsRoutes.get('/campaigns/:id/edit', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_campaigns', id)) return c.text('Prohibido', 403);
  const campaign = getAdCampaignById(id, tscope(c));
  if (!campaign) return c.notFound();
  const accounts = getAdAccounts({ tenantId: tscope(c) });
  return renderHtml(c, views.adCampaignFormPage(user, campaign, accounts, 'edit'));
});

adsRoutes.post('/campaigns/:id/edit', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_campaigns', id)) return c.text('Prohibido', 403);
  const campaign = getAdCampaignById(id, tscope(c));
  if (!campaign) return c.notFound();

  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, campaignBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, `/admin/ads/campaigns/${id}/edit`, 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  updateAdCampaign(id, {
    name: data.name,
    objective: data.objective || null,
    status: data.status,
    budget_amount: data.budget_amount,
    budget_type: data.budget_type,
    start_date: data.start_date,
    end_date: data.end_date,
    bid_strategy: data.bid_strategy || null,
    network: data.network || null,
  });

  audit(c, 'update', 'ads_campaign', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, 'Campaña actualizada');
});

adsRoutes.get('/campaigns/:id', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_campaigns', id)) return c.text('Prohibido', 403);
  const campaign = getAdCampaignById(id, tscope(c));
  if (!campaign) return c.notFound();

  const adsets = listAdSets({ campaignId: id, tenantId: tscope(c) });
  const ads = listAds({ tenantId: tscope(c) }) // all ads, will filter by adset below
    .filter((ad) => adsets.some((s) => s.id === ad.ad_set_id));
  const metrics = getAdMetrics({ campaignId: id, limit: 100, tenantId: tscope(c) });

  return renderHtml(c, views.adCampaignDetailPage(user, campaign, adsets, ads, metrics));
});

adsRoutes.post('/campaigns/:id/delete', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_campaigns', id)) return c.text('Prohibido', 403);
  const campaign = getAdCampaignById(id, tscope(c));
  if (!campaign) return c.notFound();

  deleteAdCampaign(id);
  audit(c, 'delete', 'ads_campaign', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/campaigns', 'Campaña eliminada');
});

adsRoutes.post('/campaigns/:id/sync', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_campaigns', id)) return c.text('Prohibido', 403);
  const campaign = getAdCampaignById(id, tscope(c));
  if (!campaign) return c.notFound();

  const account = getAdAccountById(campaign.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  // Resolve the channel-specific connector; without it the campaign cannot be synced.
  const connector = getAdsConnector(account.channel);
  if (!connector) {
    updateAdCampaignSyncError(id, 'No hay conector disponible para este canal');
    return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, 'No hay conector disponible para este canal', true);
  }

  try {
    // Pull the remote ad set and ad lists in parallel.
    const [adSetsResult, adsResult] = await Promise.all([
      connector.listAdSets(account, campaign.external_campaign_id || undefined),
      connector.listAds(account),
    ]);

    if (!adSetsResult.ok) {
      throw new Error(adSetsResult.error || 'Error al sincronizar ad sets');
    }

    // Map external ad set ids to local ids so ads can be assigned correctly.
    const externalAdsetMap = new Map<string, number>();

    for (const item of adSetsResult.items) {
      const externalId = String(item.id || '');
      if (!externalId) continue;
      const existing = findAdSetByExternal(externalId, campaign.tenant_id || 'default');
      const status = mapApiStatus(item.status);
      const budget = numberOrZero(item.daily_budget ?? item.lifetime_budget ?? item.budget_amount);
      const bid = numberOrZero(item.bid_amount);
      const targeting = item.targeting || {};
      const placement = item.placement || {};

      if (existing) {
        updateAdSet(existing.id, {
          name: String(item.name || existing.name),
          status,
          budget_amount: budget || existing.budget_amount,
          bid_amount: bid || existing.bid_amount,
          targeting_json: targeting,
          placement_json: placement,
          sync_error: null,
        });
        externalAdsetMap.set(externalId, existing.id);
      } else {
        const created = createAdSet({
          tenantId: campaign.tenant_id || 'default',
          campaignId: id,
          externalAdsetId: externalId,
          name: String(item.name || `AdSet ${externalId}`),
          status,
          targetingJson: targeting,
          placementJson: placement,
          budgetAmount: budget || null,
          bidAmount: bid || null,
        });
        externalAdsetMap.set(externalId, created.id);
      }
    }

    if (!adsResult.ok) {
      throw new Error(adsResult.error || 'Error al sincronizar ads');
    }

    // Link remote ads to local ad sets created above; skip ads whose parent set was not found.
    let skippedAds = 0;
    for (const item of adsResult.items) {
      const externalId = String(item.id || '');
      if (!externalId) continue;

      const externalAdsetId = String(item.adset_id || item.ad_set_id || '');
      const adSetId = externalAdsetMap.get(externalAdsetId);
      if (!adSetId) {
        skippedAds++;
        continue;
      }

      const status = mapApiStatus(item.status);
      const creativeId = item.creative?.id ? String(item.creative.id) : null;
      const existing = findAdByExternal(externalId, campaign.tenant_id || 'default');

      if (existing) {
        // Keep the existing creative unless the remote ad explicitly references one.
        updateAd(existing.id, {
          name: String(item.name || existing.name),
          status,
          creative_id: creativeId ? undefined : existing.creative_id,
        });
      } else {
        createAd({
          tenantId: campaign.tenant_id || 'default',
          adSetId,
          name: String(item.name || `Ad ${externalId}`),
          externalAdId: externalId,
          status,
        });
      }
    }

    // Clear the last sync error and record the sync result.
    updateAdCampaignSyncError(id, null);
    audit(c, 'sync', 'ads_campaign', id, `Usuario ${user.username}: ${adSetsResult.items.length} ad sets, ${adsResult.items.length} ads`);
    return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, `Sincronización exitosa. Ads omitidos: ${skippedAds}`);
  } catch (err: any) {
    const msg = err?.message || String(err);
    // Surface the error on the campaign so it is visible in the UI.
    updateAdCampaignSyncError(id, msg);
    audit(c, 'sync', 'ads_campaign', id, `Usuario ${user.username}: error - ${msg}`);
    return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, `Error de sincronización: ${msg}`, true);
  }
});

// --------------------------------------------------------------------------
// AdSets
// --------------------------------------------------------------------------

adsRoutes.get('/adsets', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const status = c.req.query('status') || undefined;
  const campaignId = parseQueryNumber(c, 'campaign_id');
  const search = c.req.query('search') || undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';

  const adsets = listAdSets({
    status: status as AdSet['status'],
    campaignId,
    search,
    tenantId: tscope(c),
  });
  const campaigns = listAdCampaigns({ tenantId: tscope(c) });
  const accounts = getAdAccounts({ tenantId: tscope(c) });

  return renderHtml(c, views.adSetsPage(user, adsets, campaigns, accounts, { status, campaignId, search }, message, isError));
});

adsRoutes.get('/adsets/new', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const campaigns = listAdCampaigns({ tenantId: tscope(c) });
  const audiences = listAudienceSegments({ tenantId: tscope(c) });
  return renderHtml(c, views.adSetFormPage(user, undefined, campaigns, audiences, 'new'));
});

adsRoutes.post('/adsets/new', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, adSetBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, '/admin/ads/adsets/new', 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  let targetingJson: Record<string, unknown> = {};
  let placementJson: Record<string, unknown> = {};
  try {
    targetingJson = JSON.parse(data.targeting_json || '{}');
  } catch { /* ignore */ }
  try {
    placementJson = JSON.parse(data.placement_json || '{}');
  } catch { /* ignore */ }

  if (forbiddenForTenant(c, 'ad_campaigns', data.campaign_id)) return c.text('Prohibido', 403);
  if (data.audience_id && forbiddenForTenant(c, 'audience_segments', data.audience_id)) return c.text('Prohibido', 403);
  const adset = createAdSet({
    tenantId: tinsert(c),
    campaignId: data.campaign_id,
    name: data.name,
    status: data.status,
    audienceId: data.audience_id,
    budgetAmount: data.budget_amount,
    bidAmount: data.bid_amount,
    optimizationGoal: data.optimization_goal || null,
    targetingJson,
    placementJson,
  });

  audit(c, 'create', 'ads_adset', adset.id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/adsets', 'Ad Set creado');
});

adsRoutes.get('/adsets/:id/edit', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_sets', id)) return c.text('Prohibido', 403);
  const adset = getAdSetById(id, tscope(c));
  if (!adset) return c.notFound();
  const campaigns = listAdCampaigns({ tenantId: tscope(c) });
  const audiences = listAudienceSegments({ tenantId: tscope(c) });
  return renderHtml(c, views.adSetFormPage(user, adset, campaigns, audiences, 'edit'));
});

adsRoutes.post('/adsets/:id/edit', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_sets', id)) return c.text('Prohibido', 403);
  const adset = getAdSetById(id, tscope(c));
  if (!adset) return c.notFound();

  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, adSetBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, `/admin/ads/adsets/${id}/edit`, 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  let targetingJson: Record<string, unknown> = {};
  let placementJson: Record<string, unknown> = {};
  try {
    targetingJson = JSON.parse(data.targeting_json || '{}');
  } catch { /* ignore */ }
  try {
    placementJson = JSON.parse(data.placement_json || '{}');
  } catch { /* ignore */ }

  if (data.audience_id && forbiddenForTenant(c, 'audience_segments', data.audience_id)) return c.text('Prohibido', 403);
  updateAdSet(id, {
    name: data.name,
    status: data.status,
    audience_id: data.audience_id,
    budget_amount: data.budget_amount,
    bid_amount: data.bid_amount,
    optimization_goal: data.optimization_goal || null,
    targeting_json: JSON.stringify(targetingJson),
    placement_json: JSON.stringify(placementJson),
  });

  audit(c, 'update', 'ads_adset', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/adsets', 'Ad Set actualizado');
});

adsRoutes.post('/adsets/:id/delete', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_sets', id)) return c.text('Prohibido', 403);
  const adset = getAdSetById(id, tscope(c));
  if (!adset) return c.notFound();

  deleteAdSet(id);
  audit(c, 'delete', 'ads_adset', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/adsets', 'Ad Set eliminado');
});

// --------------------------------------------------------------------------
// Audiences
// --------------------------------------------------------------------------

adsRoutes.get('/audiences', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const status = c.req.query('status') || undefined;
  const accountId = parseQueryNumber(c, 'account_id');
  const audienceType = c.req.query('audience_type') || undefined;
  const search = c.req.query('search') || undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';

  const audiences = listAudienceSegments({
    status: status as AudienceSegment['status'],
    adAccountId: accountId,
    audienceType: (audienceType as AudienceSegment['audience_type']) || undefined,
    search,
    tenantId: tscope(c),
  });
  const accounts = getAdAccounts({ tenantId: tscope(c) });

  return renderHtml(c, views.adAudiencesPage(user, audiences, accounts, { status, accountId, audienceType, search }, message, isError));
});

adsRoutes.get('/audiences/new', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const accounts = getAdAccounts({ tenantId: tscope(c) });
  return renderHtml(c, views.adAudienceFormPage(user, undefined, accounts, 'new'));
});

adsRoutes.post('/audiences/new', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, audienceBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, '/admin/ads/audiences/new', 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  let sourceJson: Record<string, unknown> = {};
  try {
    sourceJson = JSON.parse(data.source_json || '{}');
  } catch { /* ignore */ }

  if (forbiddenForTenant(c, 'ad_accounts', data.ad_account_id)) return c.text('Prohibido', 403);
  const audience = createAudienceSegment({
    tenantId: tinsert(c),
    adAccountId: data.ad_account_id,
    name: data.name,
    network: data.network || null,
    audienceType: data.audience_type,
    sourceJson,
    externalAudienceId: data.external_audience_id || null,
    sizeEstimate: data.size_estimate,
    status: data.status,
    createdBy: user.id,
  });

  audit(c, 'create', 'ads_audience', audience.id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/audiences', 'Audiencia creada');
});

adsRoutes.get('/audiences/:id/edit', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'audience_segments', id)) return c.text('Prohibido', 403);
  const audience = getAudienceSegmentById(id, tscope(c));
  if (!audience) return c.notFound();
  const accounts = getAdAccounts({ tenantId: tscope(c) });
  return renderHtml(c, views.adAudienceFormPage(user, audience, accounts, 'edit'));
});

adsRoutes.post('/audiences/:id/edit', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'audience_segments', id)) return c.text('Prohibido', 403);
  const audience = getAudienceSegmentById(id, tscope(c));
  if (!audience) return c.notFound();

  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, audienceBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, `/admin/ads/audiences/${id}/edit`, 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  let sourceJson: Record<string, unknown> = {};
  try {
    sourceJson = JSON.parse(data.source_json || '{}');
  } catch { /* ignore */ }

  updateAudienceSegment(id, {
    name: data.name,
    network: data.network || null,
    audience_type: data.audience_type,
    source_json: JSON.stringify(sourceJson),
    external_audience_id: data.external_audience_id || null,
    size_estimate: data.size_estimate,
    status: data.status,
  });

  audit(c, 'update', 'ads_audience', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/audiences', 'Audiencia actualizada');
});

adsRoutes.post('/audiences/:id/delete', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'audience_segments', id)) return c.text('Prohibido', 403);
  const audience = getAudienceSegmentById(id, tscope(c));
  if (!audience) return c.notFound();

  deleteAudienceSegment(id);
  audit(c, 'delete', 'ads_audience', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/audiences', 'Audiencia eliminada');
});

// --------------------------------------------------------------------------
// Creatives
// --------------------------------------------------------------------------

adsRoutes.get('/creatives', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const status = c.req.query('status') || undefined;
  const accountId = parseQueryNumber(c, 'account_id');
  const creativeType = c.req.query('creative_type') || undefined;
  const search = c.req.query('search') || undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';

  const creatives = listAdCreatives({
    status: status as AdCreative['status'],
    adAccountId: accountId,
    creativeType: (creativeType as AdCreative['creative_type']) || undefined,
    search,
    tenantId: tscope(c),
  });
  const accounts = getAdAccounts({ tenantId: tscope(c) });

  return renderHtml(c, views.adCreativesPage(user, creatives, accounts, { status, accountId, creativeType, search }, message, isError));
});

adsRoutes.get('/creatives/new', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const accounts = getAdAccounts({ tenantId: tscope(c) });
  return renderHtml(c, views.adCreativeFormPage(user, undefined, accounts, 'new', getAllMediaAssets('image'), getAllMediaAssets('video')));
});

adsRoutes.post('/creatives/new', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, creativeBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, '/admin/ads/creatives/new', 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  let assetIds: (string | number)[] = [];
  try {
    const parsedAssets = JSON.parse(data.asset_ids_json || '[]');
    assetIds = Array.isArray(parsedAssets) ? parsedAssets : [];
  } catch { /* ignore */ }

  if (forbiddenForTenant(c, 'ad_accounts', data.ad_account_id)) return c.text('Prohibido', 403);
  const creative = createAdCreative({
    tenantId: tinsert(c),
    adAccountId: data.ad_account_id,
    name: data.name,
    network: data.network || null,
    creativeType: data.creative_type,
    assetIdsJson: assetIds,
    title: data.title || null,
    body: data.body || null,
    callToAction: data.call_to_action || null,
    url: data.url || null,
    externalCreativeId: data.external_creative_id || null,
    status: data.status,
    createdBy: user.id,
  });

  audit(c, 'create', 'ads_creative', creative.id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/creatives', 'Creativo creado');
});

adsRoutes.get('/creatives/:id/edit', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_creatives', id)) return c.text('Prohibido', 403);
  const creative = getAdCreativeById(id, tscope(c));
  if (!creative) return c.notFound();
  const accounts = getAdAccounts({ tenantId: tscope(c) });
  return renderHtml(c, views.adCreativeFormPage(user, creative, accounts, 'edit', getAllMediaAssets('image'), getAllMediaAssets('video')));
});

adsRoutes.post('/creatives/:id/edit', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_creatives', id)) return c.text('Prohibido', 403);
  const creative = getAdCreativeById(id, tscope(c));
  if (!creative) return c.notFound();

  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, creativeBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, `/admin/ads/creatives/${id}/edit`, 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  let assetIds: (string | number)[] = [];
  try {
    const parsedAssets = JSON.parse(data.asset_ids_json || '[]');
    assetIds = Array.isArray(parsedAssets) ? parsedAssets : [];
  } catch { /* ignore */ }

  updateAdCreative(id, {
    name: data.name,
    network: data.network || null,
    creative_type: data.creative_type,
    asset_ids_json: JSON.stringify(assetIds),
    title: data.title || null,
    body: data.body || null,
    call_to_action: data.call_to_action || null,
    url: data.url || null,
    external_creative_id: data.external_creative_id || null,
    status: data.status,
  });

  audit(c, 'update', 'ads_creative', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/creatives', 'Creativo actualizado');
});

adsRoutes.post('/creatives/:id/delete', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_creatives', id)) return c.text('Prohibido', 403);
  const creative = getAdCreativeById(id, tscope(c));
  if (!creative) return c.notFound();

  deleteAdCreative(id);
  audit(c, 'delete', 'ads_creative', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/creatives', 'Creativo eliminado');
});

// --------------------------------------------------------------------------
// Ads
// --------------------------------------------------------------------------

adsRoutes.get('/ads', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const status = c.req.query('status') || undefined;
  const adSetId = parseQueryNumber(c, 'ad_set_id');
  const creativeId = parseQueryNumber(c, 'creative_id');
  const search = c.req.query('search') || undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';

  const ads = listAds({
    status: status as Ad['status'],
    adSetId,
    creativeId,
    search,
    tenantId: tscope(c),
  });
  const adsets = listAdSets({ tenantId: tscope(c) });
  const creatives = listAdCreatives({ tenantId: tscope(c) });

  return renderHtml(c, views.adAdsPage(user, ads, adsets, creatives, { status, adSetId, creativeId, search }, message, isError));
});

adsRoutes.get('/ads/new', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const adsets = listAdSets({ tenantId: tscope(c) });
  const creatives = listAdCreatives({ tenantId: tscope(c) });
  return renderHtml(c, views.adAdFormPage(user, undefined, adsets, creatives, 'new'));
});

adsRoutes.post('/ads/new', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, adBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, '/admin/ads/ads/new', 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  if (forbiddenForTenant(c, 'ad_sets', data.ad_set_id)) return c.text('Prohibido', 403);
  if (data.creative_id && forbiddenForTenant(c, 'ad_creatives', data.creative_id)) return c.text('Prohibido', 403);
  const ad = createAd({
    tenantId: tinsert(c),
    adSetId: data.ad_set_id,
    creativeId: data.creative_id,
    name: data.name,
    status: data.status,
    trackingUrl: data.tracking_url || null,
    externalAdId: data.external_ad_id || null,
    createdBy: user.id,
  });

  audit(c, 'create', 'ads_ad', ad.id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/ads', 'Ad creado');
});

adsRoutes.get('/ads/:id/edit', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads', id)) return c.text('Prohibido', 403);
  const ad = getAdById(id, tscope(c));
  if (!ad) return c.notFound();
  const adsets = listAdSets({ tenantId: tscope(c) });
  const creatives = listAdCreatives({ tenantId: tscope(c) });
  return renderHtml(c, views.adAdFormPage(user, ad, adsets, creatives, 'edit'));
});

adsRoutes.post('/ads/:id/edit', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads', id)) return c.text('Prohibido', 403);
  const ad = getAdById(id, tscope(c));
  if (!ad) return c.notFound();

  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, adBodySchema);
  if (!parsed.success) {
    return redirectWithMessage(c, `/admin/ads/ads/${id}/edit`, 'Errores: ' + parsed.errors.join('; '), true);
  }

  const data = parsed.data;
  if (forbiddenForTenant(c, 'ad_sets', data.ad_set_id)) return c.text('Prohibido', 403);
  if (data.creative_id && forbiddenForTenant(c, 'ad_creatives', data.creative_id)) return c.text('Prohibido', 403);
  updateAd(id, {
    ad_set_id: data.ad_set_id,
    creative_id: data.creative_id,
    name: data.name,
    status: data.status,
    tracking_url: data.tracking_url || null,
    external_ad_id: data.external_ad_id || null,
  });

  audit(c, 'update', 'ads_ad', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/ads', 'Ad actualizado');
});

adsRoutes.post('/ads/:id/delete', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads', id)) return c.text('Prohibido', 403);
  const ad = getAdById(id, tscope(c));
  if (!ad) return c.notFound();

  deleteAd(id);
  audit(c, 'delete', 'ads_ad', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/ads', 'Ad eliminado');
});

// --------------------------------------------------------------------------
// Metrics
// --------------------------------------------------------------------------

adsRoutes.get('/metrics', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const accountId = parseQueryNumber(c, 'account_id');
  const campaignId = parseQueryNumber(c, 'campaign_id');
  const adsetId = parseQueryNumber(c, 'adset_id');
  const adId = parseQueryNumber(c, 'ad_id');
  const since = c.req.query('since') || undefined;
  const until = c.req.query('until') || undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';

  const campaigns = listAdCampaigns({ tenantId: tscope(c) });
  const accountCampaignIds = new Set(campaigns.filter((cp) => cp.ad_account_id === accountId).map((cp) => cp.id));
  const metrics = getAdMetrics({
    adId,
    campaignId,
    adsetId,
    tenantId: tscope(c),
  }).filter((m) => {
    if (accountId !== undefined && !accountCampaignIds.has(m.campaign_id)) return false;
    if (since && m.metric_date < since) return false;
    if (until && m.metric_date > until) return false;
    return true;
  });

  const accounts = getAdAccounts({ tenantId: tscope(c) });
  const adsets = listAdSets({ tenantId: tscope(c) });
  const ads = listAds({ tenantId: tscope(c) });

  return renderHtml(c, views.adMetricsPage(user, metrics, accounts, campaigns, adsets, ads, { accountId, campaignId, adsetId, adId, since, until }, message, isError));
});

adsRoutes.post('/metrics/sync', requirePermission('ads.metrics.sync'), async (c) => {
  const user = getUser(c);
  let since: string;
  let until: string;

  // Accept either a JSON body or a form submission; fall back to the last seven days.
  const contentType = c.req.header('content-type') || '';
  if (contentType.includes('application/json')) {
    const body = await c.req.json().catch(() => ({}));
    const parsed = metricsFilterSchema.safeParse(body);
    if (parsed.success && parsed.data.since && parsed.data.until) {
      since = parsed.data.since;
      until = parsed.data.until;
    } else {
      const now = new Date();
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      since = body.since || formatDateYMD(sevenDaysAgo);
      until = body.until || formatDateYMD(now);
    }
  } else {
    const body = await c.req.parseBody();
    since = String(body.since || '');
    until = String(body.until || '');
    if (!since || !until) {
      const now = new Date();
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      since = formatDateYMD(sevenDaysAgo);
      until = formatDateYMD(now);
    }
  }

  // Pull metrics from every active ad account and import rows that can be mapped locally.
  const accounts = getAdAccounts({ status: 'active', tenantId: tscope(c) });
  let saved = 0;
  let errors = 0;
  const errorMessages: string[] = [];

  for (const account of accounts) {
    const connector = getAdsConnector(account.channel);
    if (!connector) {
      errors++;
      errorMessages.push(`${account.channel}: sin conector`);
      continue;
    }

    const result = await connector.getMetrics(account, { since, until });
    if (!result.ok) {
      errors++;
      errorMessages.push(`${account.channel}: ${result.error}`);
      continue;
    }

    // Pre-load maps of external-to-local ids so metrics can be assigned efficiently.
    const accountCampaigns = listAdCampaigns({ adAccountId: account.id });
    const campaignMap = new Map<string, number>();
    for (const campaign of accountCampaigns) {
      if (campaign.external_campaign_id) campaignMap.set(campaign.external_campaign_id, campaign.id);
    }

    const accountAdsetIds = new Set(accountCampaigns.map((c) => c.id));
    const accountAdSets = listAdSets({}).filter((s) => accountAdsetIds.has(s.campaign_id));
    const adsetMap = new Map<string, number>();
    for (const adset of accountAdSets) {
      if (adset.external_adset_id) adsetMap.set(adset.external_adset_id, adset.id);
    }

    const accountAdIds = new Set(accountAdSets.map((s) => s.id));
    const accountAds = listAds({}).filter((a) => accountAdIds.has(a.ad_set_id));
    const adMap = new Map<string, number>();
    for (const ad of accountAds) {
      if (ad.external_ad_id) adMap.set(ad.external_ad_id, ad.id);
    }

    for (const row of result.metrics) {
      const raw = row.raw || {};
      const campaignExternalId = String(raw.campaign_id || raw.campaignId || '');
      const adsetExternalId = String(raw.adset_id || raw.adsetId || '');
      const adExternalId = String(raw.ad_id || raw.adId || '');

      const campaignId = campaignExternalId ? campaignMap.get(campaignExternalId) : undefined;
      const adsetId = adsetExternalId ? adsetMap.get(adsetExternalId) : undefined;
      const adId = adExternalId ? adMap.get(adExternalId) : undefined;

      if (!campaignId || !adsetId || !adId) {
        continue;
      }

      // Store the metric row, creating or updating the existing daily record.
      upsertAdMetric({
        tenantId: account.tenant_id || 'default',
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
  }

  const message = errors
    ? `Métricas sincronizadas: ${saved} guardadas. Errores: ${errorMessages.join('; ')}`
    : `Métricas sincronizadas: ${saved} guardadas`;

  audit(c, 'sync', 'ads_metrics', undefined, `Usuario ${user.username}: ${message}`);
  return redirectWithMessage(c, '/admin/ads/metrics', message, errors > 0);
});

// --------------------------------------------------------------------------
// Push local entities to ad network
// --------------------------------------------------------------------------

adsRoutes.post('/campaigns/:id/push', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_campaigns', id)) return c.text('Prohibido', 403);
  const campaign = getAdCampaignById(id, tscope(c));
  if (!campaign) return c.notFound();

  const account = getAdAccountById(campaign.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  const connector = getAdsConnector(account.channel);
  if (!connector) {
    audit(c, 'push', 'ads_campaign', id, 'Sin conector');
    return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, 'No hay conector para este canal', true);
  }

  // Push the campaign to the network; budgets are converted to currency cents.
  const result = await connector.createCampaign(account, {
    name: campaign.name,
    objective: campaign.objective || undefined,
    status: mapLocalStatusToApi(campaign.status),
    daily_budget: campaign.budget_type === 'daily' ? Math.round((campaign.budget_amount || 0) * 100) : undefined,
    lifetime_budget: campaign.budget_type === 'lifetime' ? Math.round((campaign.budget_amount || 0) * 100) : undefined,
    bid_strategy: campaign.bid_strategy || undefined,
    start_time: campaign.start_date || undefined,
    stop_time: campaign.end_date || undefined,
  });

  if (!result.ok) {
    updateAdCampaignSyncError(id, result.error || result.message);
    audit(c, 'push', 'ads_campaign', id, `Usuario ${user.username}: error - ${result.error || result.message}`);
    return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, `Error al publicar campaña: ${result.message}`, true);
  }

  updateAdCampaign(id, {
    external_campaign_id: result.externalId,
    status: mapApiStatus('ACTIVE'),
    sync_error: null,
  });
  audit(c, 'push', 'ads_campaign', id, `Usuario ${user.username}: publicada como ${result.externalId}`);
  return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, `Campaña publicada: ${result.message}`);
});

adsRoutes.post('/adsets/:id/push', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_sets', id)) return c.text('Prohibido', 403);
  const adset = getAdSetById(id, tscope(c));
  if (!adset) return c.notFound();

  const campaign = getAdCampaignById(adset.campaign_id, tscope(c));
  if (!campaign) return c.notFound();

  const account = getAdAccountById(campaign.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  const connector = getAdsConnector(account.channel);
  if (!connector) {
    audit(c, 'push', 'ads_adset', id, 'Sin conector');
    return redirectWithMessage(c, `/admin/ads/adsets/${id}`, 'No hay conector para este canal', true);
  }

  // Parse stored targeting JSON, falling back to an empty object on malformed data.
  let targeting: Record<string, unknown> = {};
  try {
    targeting = JSON.parse(adset.targeting_json || '{}');
  } catch {
    targeting = {};
  }

  // Push the ad set under its parent campaign; amounts are sent in cents.
  const result = await connector.createAdSet(account, campaign.external_campaign_id || undefined, {
    name: adset.name,
    status: mapLocalStatusToApi(adset.status),
    daily_budget: adset.budget_amount ? Math.round(adset.budget_amount * 100) : undefined,
    bid_amount: adset.bid_amount ? Math.round(adset.bid_amount * 100) : undefined,
    optimization_goal: adset.optimization_goal || undefined,
    targeting,
  });

  if (!result.ok) {
    updateAdSetSyncError(id, result.error || result.message);
    audit(c, 'push', 'ads_adset', id, `Usuario ${user.username}: error - ${result.error || result.message}`);
    return redirectWithMessage(c, `/admin/ads/adsets/${id}`, `Error al publicar ad set: ${result.message}`, true);
  }

  updateAdSet(id, {
    external_adset_id: result.externalId,
    status: mapApiStatus('ACTIVE'),
    sync_error: null,
  });
  audit(c, 'push', 'ads_adset', id, `Usuario ${user.username}: publicado como ${result.externalId}`);
  return redirectWithMessage(c, `/admin/ads/adsets/${id}`, `Ad Set publicado: ${result.message}`);
});

adsRoutes.post('/ads/:id/push', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads', id)) return c.text('Prohibido', 403);
  const ad = getAdById(id, tscope(c));
  if (!ad) return c.notFound();

  const adset = getAdSetById(ad.ad_set_id, tscope(c));
  if (!adset) return c.notFound();

  const campaign = getAdCampaignById(adset.campaign_id, tscope(c));
  if (!campaign) return c.notFound();

  const account = getAdAccountById(campaign.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  const connector = getAdsConnector(account.channel);
  if (!connector) {
    audit(c, 'push', 'ads_ad', id, 'Sin conector');
    return redirectWithMessage(c, `/admin/ads/ads/${id}`, 'No hay conector para este canal', true);
  }

  // Resolve the optional creative so the ad can reference its external id.
  const creative = ad.creative_id ? getAdCreativeById(ad.creative_id, tscope(c)) : undefined;

  // Push the ad to the network under the synced ad set and creative.
  const result = await connector.createAd(account, adset.external_adset_id || undefined, creative?.external_creative_id || undefined, {
    name: ad.name,
    status: mapLocalStatusToApi(ad.status),
    tracking_url: ad.tracking_url || undefined,
  });

  if (!result.ok) {
    audit(c, 'push', 'ads_ad', id, `Usuario ${user.username}: error - ${result.error || result.message}`);
    return redirectWithMessage(c, `/admin/ads/ads/${id}`, `Error al publicar ad: ${result.message}`, true);
  }

  updateAd(id, {
    external_ad_id: result.externalId,
    status: mapApiStatus('ACTIVE'),
  });
  audit(c, 'push', 'ads_ad', id, `Usuario ${user.username}: publicado como ${result.externalId}`);
  return redirectWithMessage(c, `/admin/ads/ads/${id}`, `Ad publicado: ${result.message}`);
});

adsRoutes.post('/creatives/:id/push', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_creatives', id)) return c.text('Prohibido', 403);
  const creative = getAdCreativeById(id, tscope(c));
  if (!creative) return c.notFound();

  const account = getAdAccountById(creative.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  const connector = getAdsConnector(account.channel);
  if (!connector) {
    audit(c, 'push', 'ads_creative', id, 'Sin conector');
    return redirectWithMessage(c, `/admin/ads/creatives/${id}`, 'No hay conector para este canal', true);
  }

  // Parse stored asset ids, tolerating malformed JSON.
  let assetIds: (string | number)[] = [];
  try {
    assetIds = JSON.parse(creative.asset_ids_json || '[]');
  } catch {
    assetIds = [];
  }

  // Creativos de video: subir el asset a la biblioteca de videos de la red antes de publicar.
  let videoId: string | null = null;
  if (creative.creative_type === 'video') {
    const firstAssetId = Number(assetIds[0]);
    const videoAsset =
      !Number.isNaN(firstAssetId) && firstAssetId > 0 ? getMediaAssetById(firstAssetId) : undefined;
    if (!videoAsset || videoAsset.type !== 'video') {
      audit(c, 'push', 'ads_creative', id, `Usuario ${user.username}: creativo de video sin asset de video`);
      return redirectWithMessage(c, `/admin/ads/creatives/${id}`, 'El creativo de video necesita un asset de video asignado', true);
    }
    const maxVideoBytes = config.ads.videoMaxMb * 1024 * 1024;
    if ((videoAsset.size_bytes ?? 0) > maxVideoBytes) {
      audit(c, 'push', 'ads_creative', id, `Usuario ${user.username}: video supera ${config.ads.videoMaxMb} MB`);
      return redirectWithMessage(
        c,
        `/admin/ads/creatives/${id}`,
        `El video supera el tamaño máximo permitido de ${config.ads.videoMaxMb} MB`,
        true
      );
    }
    const videoPath = resolve(process.cwd(), 'public', 'generated', videoAsset.filename);
    if (!existsSync(videoPath)) {
      audit(c, 'push', 'ads_creative', id, `Usuario ${user.username}: archivo de video no encontrado`);
      return redirectWithMessage(c, `/admin/ads/creatives/${id}`, 'No se encontró el archivo del video en el servidor', true);
    }
    if (!connector.uploadVideo) {
      audit(c, 'push', 'ads_creative', id, `Usuario ${user.username}: canal sin soporte de video`);
      return redirectWithMessage(c, `/admin/ads/creatives/${id}`, 'Este canal no soporta la subida de videos', true);
    }
    const upload = await connector.uploadVideo(account, { path: videoPath }, { filename: videoAsset.original_name || videoAsset.name });
    if (!upload.ok || !upload.videoId) {
      audit(c, 'push', 'ads_creative', id, `Usuario ${user.username}: error al subir video - ${upload.error || 'sin ID'}`);
      return redirectWithMessage(c, `/admin/ads/creatives/${id}`, `Error al subir el video: ${upload.error || 'sin ID de video'}`, true);
    }
    videoId = upload.videoId;
  }

  // Build a generic object-story spec; a placeholder URL is used when none is configured.
  const result = await connector.createCreative(account, {
    name: creative.name,
    title: creative.title || undefined,
    body: creative.body || undefined,
    call_to_action: creative.call_to_action || undefined,
    url: creative.url || undefined,
    object_story_spec: {
      page_id: account.network_account_id || undefined,
      ...(videoId
        ? {
            video_data: {
              video_id: videoId,
              message: creative.body || creative.title || '',
              ...(creative.url
                ? {
                    call_to_action: {
                      type: creative.call_to_action || 'LEARN_MORE',
                      value: { link: creative.url },
                    },
                  }
                : {}),
            },
          }
        : {
            link_data: {
              message: creative.body || '',
              link: creative.url || 'https://example.com',
              caption: creative.title || '',
              call_to_action: { type: creative.call_to_action || 'LEARN_MORE' },
            },
            photo_data:
              assetIds.length > 0 ? { images: { [String(assetIds[0])]: { hash: String(assetIds[0]) } } } : undefined,
          }),
    },
  });

  if (!result.ok) {
    audit(c, 'push', 'ads_creative', id, `Usuario ${user.username}: error - ${result.error || result.message}`);
    return redirectWithMessage(c, `/admin/ads/creatives/${id}`, `Error al publicar creativo: ${result.message}`, true);
  }

  updateAdCreative(id, {
    external_creative_id: result.externalId,
    status: 'active',
  });
  audit(c, 'push', 'ads_creative', id, `Usuario ${user.username}: publicado como ${result.externalId}`);
  return redirectWithMessage(c, `/admin/ads/creatives/${id}`, `Creativo publicado: ${result.message}`);
});

// --------------------------------------------------------------------------
// Toggle status on ad network
// --------------------------------------------------------------------------

adsRoutes.post('/campaigns/:id/toggle-status', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_campaigns', id)) return c.text('Prohibido', 403);
  const campaign = getAdCampaignById(id, tscope(c));
  if (!campaign) return c.notFound();

  const body = await c.req.parseBody().catch(() => ({}));
  const nextStatus = ((body as any).status as string) || (campaign.status === 'active' ? 'paused' : 'active');

  // Unpushed campaigns are toggled locally; pushed ones propagate to the network.
  if (!campaign.external_campaign_id) {
    updateAdCampaignStatus(id, nextStatus as AdCampaignStatus);
    audit(c, 'toggle_status', 'ads_campaign', id, `Usuario ${user.username}: ${nextStatus} (solo local)`);
    return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, `Estado actualizado a ${nextStatus}`);
  }

  const account = getAdAccountById(campaign.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  const connector = getAdsConnector(account.channel);
  if (!connector) {
    audit(c, 'toggle_status', 'ads_campaign', id, 'Sin conector');
    return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, 'No hay conector para este canal', true);
  }

  const apiStatus = mapLocalStatusToApi(nextStatus);
  const result = await connector.updateCampaignStatus(account, campaign.external_campaign_id, apiStatus);
  if (!result.ok) {
    audit(c, 'toggle_status', 'ads_campaign', id, `Usuario ${user.username}: error - ${result.error || result.message}`);
    return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, `Error al cambiar estado: ${result.message}`, true);
  }

  updateAdCampaignStatus(id, nextStatus as AdCampaignStatus);
  audit(c, 'toggle_status', 'ads_campaign', id, `Usuario ${user.username}: ${nextStatus}`);
  return redirectWithMessage(c, `/admin/ads/campaigns/${id}`, `Estado actualizado a ${nextStatus}`);
});

adsRoutes.post('/adsets/:id/toggle-status', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_sets', id)) return c.text('Prohibido', 403);
  const adset = getAdSetById(id, tscope(c));
  if (!adset) return c.notFound();

  const body = await c.req.parseBody().catch(() => ({}));
  const nextStatus = ((body as any).status as string) || (adset.status === 'active' ? 'paused' : 'active');

  // Local-only ad sets are updated without an external call.
  if (!adset.external_adset_id) {
    updateAdSetStatus(id, nextStatus as AdSetStatus);
    audit(c, 'toggle_status', 'ads_adset', id, `Usuario ${user.username}: ${nextStatus} (solo local)`);
    return redirectWithMessage(c, `/admin/ads/adsets/${id}`, `Estado actualizado a ${nextStatus}`);
  }

  const campaign = getAdCampaignById(adset.campaign_id, tscope(c));
  if (!campaign) return c.notFound();

  const account = getAdAccountById(campaign.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  const connector = getAdsConnector(account.channel);
  if (!connector) {
    audit(c, 'toggle_status', 'ads_adset', id, 'Sin conector');
    return redirectWithMessage(c, `/admin/ads/adsets/${id}`, 'No hay conector para este canal', true);
  }

  const apiStatus = mapLocalStatusToApi(nextStatus);
  const result = await connector.updateAdSetStatus(account, adset.external_adset_id, apiStatus);
  if (!result.ok) {
    audit(c, 'toggle_status', 'ads_adset', id, `Usuario ${user.username}: error - ${result.error || result.message}`);
    return redirectWithMessage(c, `/admin/ads/adsets/${id}`, `Error al cambiar estado: ${result.message}`, true);
  }

  updateAdSetStatus(id, nextStatus as AdSetStatus);
  audit(c, 'toggle_status', 'ads_adset', id, `Usuario ${user.username}: ${nextStatus}`);
  return redirectWithMessage(c, `/admin/ads/adsets/${id}`, `Estado actualizado a ${nextStatus}`);
});

adsRoutes.post('/ads/:id/toggle-status', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads', id)) return c.text('Prohibido', 403);
  const ad = getAdById(id, tscope(c));
  if (!ad) return c.notFound();

  const body = await c.req.parseBody().catch(() => ({}));
  const nextStatus = ((body as any).status as string) || (ad.status === 'active' ? 'paused' : 'active');

  // Draft or unpushed ads are toggled locally only.
  if (!ad.external_ad_id) {
    updateAdStatus(id, nextStatus as AdStatus);
    audit(c, 'toggle_status', 'ads_ad', id, `Usuario ${user.username}: ${nextStatus} (solo local)`);
    return redirectWithMessage(c, `/admin/ads/ads/${id}`, `Estado actualizado a ${nextStatus}`);
  }

  const adset = getAdSetById(ad.ad_set_id, tscope(c));
  if (!adset) return c.notFound();

  const campaign = getAdCampaignById(adset.campaign_id, tscope(c));
  if (!campaign) return c.notFound();

  const account = getAdAccountById(campaign.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  const connector = getAdsConnector(account.channel);
  if (!connector) {
    audit(c, 'toggle_status', 'ads_ad', id, 'Sin conector');
    return redirectWithMessage(c, `/admin/ads/ads/${id}`, 'No hay conector para este canal', true);
  }

  const apiStatus = mapLocalStatusToApi(nextStatus);
  const result = await connector.updateAdStatus(account, ad.external_ad_id, apiStatus);
  if (!result.ok) {
    audit(c, 'toggle_status', 'ads_ad', id, `Usuario ${user.username}: error - ${result.error || result.message}`);
    return redirectWithMessage(c, `/admin/ads/ads/${id}`, `Error al cambiar estado: ${result.message}`, true);
  }

  updateAdStatus(id, nextStatus as AdStatus);
  audit(c, 'toggle_status', 'ads_ad', id, `Usuario ${user.username}: ${nextStatus}`);
  return redirectWithMessage(c, `/admin/ads/ads/${id}`, `Estado actualizado a ${nextStatus}`);
});

adsRoutes.post('/creatives/:id/toggle-status', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_creatives', id)) return c.text('Prohibido', 403);
  const creative = getAdCreativeById(id, tscope(c));
  if (!creative) return c.notFound();

  const body = await c.req.parseBody().catch(() => ({}));
  const nextStatus = ((body as any).status as string) || (creative.status === 'active' ? 'inactive' : 'active');

  // Unpushed creatives toggle locally; pushed ones require connector support.
  if (!creative.external_creative_id) {
    updateAdCreative(id, { status: nextStatus as AdCreativeStatus });
    audit(c, 'toggle_status', 'ads_creative', id, `Usuario ${user.username}: ${nextStatus} (solo local)`);
    return redirectWithMessage(c, `/admin/ads/creatives/${id}`, `Estado actualizado a ${nextStatus}`);
  }

  const account = getAdAccountById(creative.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  const connector = getAdsConnector(account.channel);
  if (!connector) {
    audit(c, 'toggle_status', 'ads_creative', id, 'Sin conector');
    return redirectWithMessage(c, `/admin/ads/creatives/${id}`, 'No hay conector para este canal', true);
  }

  if (!connector.updateCreativeStatus) {
    audit(c, 'toggle_status', 'ads_creative', id, 'Conector no soporta toggle de creativos');
    return redirectWithMessage(c, `/admin/ads/creatives/${id}`, 'Este canal no soporta cambio de estado de creativos', true);
  }

  const apiStatus = mapLocalStatusToApi(nextStatus);
  const result = await connector.updateCreativeStatus(account, creative.external_creative_id, apiStatus);
  if (!result.ok) {
    audit(c, 'toggle_status', 'ads_creative', id, `Usuario ${user.username}: error - ${result.error || result.message}`);
    return redirectWithMessage(c, `/admin/ads/creatives/${id}`, `Error al cambiar estado: ${result.message}`, true);
  }

  updateAdCreative(id, { status: nextStatus as AdCreativeStatus });
  audit(c, 'toggle_status', 'ads_creative', id, `Usuario ${user.username}: ${nextStatus}`);
  return redirectWithMessage(c, `/admin/ads/creatives/${id}`, `Estado actualizado a ${nextStatus}`);
});

// --------------------------------------------------------------------------
// Account connection test
// --------------------------------------------------------------------------

adsRoutes.post('/accounts/:id/test', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ad_accounts', id)) return c.text('Prohibido', 403);
  const account = getAdAccountById(id, tscope(c));
  if (!account) return c.notFound();

  const connector = getAdsConnector(account.channel);
  if (!connector) {
    audit(c, 'test_connection', 'ads_account', id, 'Sin conector');
    return redirectWithMessage(c, '/admin/ads', 'No hay conector para este canal', true);
  }

  // Exercise the connector's health check and surface the result as a flash message.
  try {
    const result = await connector.testConnection(account);
    if (result.ok) {
      audit(c, 'test_connection', 'ads_account', id, `OK: ${result.message}`);
      return redirectWithMessage(c, '/admin/ads', result.message || 'Conexión OK');
    }
    audit(c, 'test_connection', 'ads_account', id, `Falló: ${result.error}`);
    return redirectWithMessage(c, '/admin/ads', `Prueba fallida: ${result.error}`, true);
  } catch (err: any) {
    const msg = err?.message || String(err);
    audit(c, 'test_connection', 'ads_account', id, `Error: ${msg}`);
    return redirectWithMessage(c, '/admin/ads', `Error de conexión: ${msg}`, true);
  }
});

// --------------------------------------------------------------------------
// Job queue UI
// --------------------------------------------------------------------------

adsRoutes.get('/queue', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const status = c.req.query('status') || undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';

  const jobs = listAdsJobs({
    status: status as AdsJob['status'],
    limit: 200,
    tenantId: tscope(c),
  });
  const counts = countAdsJobsByStatus({ tenantId: tscope(c) });

  return renderHtml(c, views.adsQueuePage(user, jobs, counts, { status: status as AdsJob['status'] }, message, isError));
});

adsRoutes.post('/queue/:id/retry', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads_jobs', id)) return c.text('Prohibido', 403);
  const job = retryAdsJob(id);
  if (!job) return c.notFound();
  audit(c, 'retry', 'ads_job', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/queue', 'Job reencolado para reintento');
});

adsRoutes.post('/queue/:id/delete', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads_jobs', id)) return c.text('Prohibido', 403);
  deleteAdsJob(id);
  audit(c, 'delete', 'ads_job', id, `Usuario ${user.username}`);
  return redirectWithMessage(c, '/admin/ads/queue', 'Job eliminado');
});

adsRoutes.post('/queue/process', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  try {
    const result = await processAdsJobs();
    audit(c, 'process', 'ads_jobs', undefined, `Usuario ${user.username}: ${result.processed} jobs`);
    return redirectWithMessage(c, '/admin/ads/queue', `Procesados ${result.processed} jobs`);
  } catch (err: any) {
    const msg = err?.message || String(err);
    audit(c, 'process', 'ads_jobs', undefined, `Usuario ${user.username}: error - ${msg}`);
    return redirectWithMessage(c, '/admin/ads/queue', `Error al procesar jobs: ${msg}`, true);
  }
});

// --------------------------------------------------------------------------
// AI recommendations
// --------------------------------------------------------------------------

adsRoutes.get('/recommendations', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const recommendations = getAdsRecommendations(20, tscope(c));
  return renderHtml(c, views.adsRecommendationsPage(user, recommendations));
});

// --------------------------------------------------------------------------
// Ad A/B testing
// --------------------------------------------------------------------------

adsRoutes.get('/ads/:id/ab-test', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads', id)) return c.text('Prohibido', 403);
  const ad = getAdById(id, tscope(c));
  if (!ad) return c.notFound();
  const test = ad.ab_test_id ? getAdAbTestById(ad.ab_test_id) : undefined;
  const results = test ? getAdAbTestResults(test.id) : [];
  const variants = test ? getAbTestAdVariants(test.id) : [];
  return renderHtml(c, views.adAbTestPage(user, ad, test, results, variants));
});

adsRoutes.post('/ads/:id/ab-test', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads', id)) return c.text('Prohibido', 403);
  const ad = getAdById(id, tscope(c));
  if (!ad) return c.notFound();
  const body = await c.req.parseBody();
  // Limit variants to a sensible range and default to the engagement metric.
  const count = Math.max(1, Math.min(5, parseInt(String(body.count || '2'), 10) || 2));
  const metric = String(body.metric || 'engagement') as 'clicks' | 'engagement' | 'reach' | 'conversions';

  const creative = ad.creative_id ? getAdCreativeById(ad.creative_id, tscope(c)) : undefined;
  if (!creative) {
    return redirectWithMessage(c, `/admin/ads/ads/${id}/ab-test`, 'El ad no tiene un creativo base para generar variantes.', true);
  }

  // Reuse an existing A/B test for this ad or create a new one.
  const test = ad.ab_test_id
    ? getAdAbTestById(ad.ab_test_id)!
    : createAdAbTest({ name: `A/B ${ad.name}`, metric, adId: id });

  // Generate AI variants and create draft ads linked to the same ad set.
  const variants = await generateAdVariants(creative, count);
  const createdAdIds: number[] = [];
  for (const variant of variants) {
    let assetIds: (string | number)[] = [];
    try {
      const parsed = JSON.parse(creative.asset_ids_json || '[]');
      assetIds = Array.isArray(parsed) ? parsed : [];
    } catch { /* ignore */ }

    const newCreative = createAdCreative({
      tenantId: tinsert(c),
      adAccountId: creative.ad_account_id,
      name: variant.name,
      network: creative.network,
      creativeType: creative.creative_type,
      assetIdsJson: assetIds,
      title: variant.title || null,
      body: variant.body || null,
      callToAction: variant.callToAction || null,
      url: creative.url,
      status: 'active',
      createdBy: user.id,
    });
    const newAd = createAd({
      tenantId: tinsert(c),
      adSetId: ad.ad_set_id,
      creativeId: newCreative.id,
      name: variant.name,
      status: 'draft',
      trackingUrl: ad.tracking_url,
      metadata: { ab_angle: variant.angle, ab_origin_ad_id: ad.id },
      createdBy: user.id,
    });
    createdAdIds.push(newAd.id);
  }

  if (createdAdIds.length) {
    // Register the new variants with the test and mark it active.
    assignAdsToAbTest(test.id, createdAdIds);
    updateAbTest(test.id, { status: 'active', startedAt: test.started_at || new Date().toISOString() });
  }

  audit(c, 'create', 'ads_ab_test', test.id, `Usuario ${user.username}: ${createdAdIds.length} variantes para ad ${id}`);
  return redirectWithMessage(c, `/admin/ads/ads/${id}/ab-test`, `${createdAdIds.length} variantes creadas para el test A/B`);
});

adsRoutes.post('/ads/:id/ab-test/winner', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const id = parseIdParam(c, 'id');
  if (!id) return c.notFound();
  if (forbiddenForTenant(c, 'ads', id)) return c.text('Prohibido', 403);
  const ad = getAdById(id, tscope(c));
  if (!ad || !ad.ab_test_id) return c.notFound();
  const body = await c.req.parseBody();
  const winnerAdId = parseInt(String(body.winner_ad_id || ''), 10);
  if (Number.isNaN(winnerAdId) || winnerAdId <= 0) {
    return redirectWithMessage(c, `/admin/ads/ads/${id}/ab-test`, 'Ganador inválido', true);
  }
  if (!getAbTestAdVariants(ad.ab_test_id).some((v) => v.id === winnerAdId) || !getAdById(winnerAdId, tscope(c))) return c.notFound();
  pickAdAbTestWinner(ad.ab_test_id, winnerAdId);
  updateAdStatus(winnerAdId, 'active');
  audit(c, 'update', 'ads_ab_test', ad.ab_test_id, `Usuario ${user.username}: ganador ad ${winnerAdId}`);
  return redirectWithMessage(c, `/admin/ads/ads/${id}/ab-test`, 'Ganador seleccionado y activado');
});

// --------------------------------------------------------------------------
// Boost post
// --------------------------------------------------------------------------

/**
 * buildBoostSource - Assemble the content used to create a boosted ad from a draft or publication.
 * @param type - Whether the source is a draft or an existing publication.
 * @param draft - Optional draft record.
 * @param publication - Optional publication record.
 * @returns Boost source payload with title, body, image, and URL.
 */
function buildBoostSource(
  type: 'draft' | 'publication',
  draft: Draft | undefined,
  publication?: Publication
): { type: 'draft' | 'publication'; id: number; title: string; body: string; imageUrl: string | null; url: string | null } {
  const title = draft?.title || `Sin título #${type === 'draft' ? draft?.id : publication?.draft_id}`;
  const body = draft?.content || '';
  const imageUrl = draft?.hero_image || null;
  // For drafts, try to find the most recent successful publication URL to use as landing page.
  const url = publication?.url || (draft ? (db.prepare('SELECT url FROM publications WHERE draft_id = ? AND status = ? ORDER BY id DESC LIMIT 1').get(draft.id, 'success') as { url: string | null } | undefined)?.url : null) || null;
  return { type, id: type === 'draft' ? draft!.id : publication!.id, title, body, imageUrl, url };
}

// Placements de Instagram usados al promocionar un post existente. Meta exige
// el enum real ('reels'), no 'reel'.
const INSTAGRAM_BOOST_POSITIONS = ['stream', 'story', 'reels', 'explore'];

/**
 * List successful Instagram publications with an associated IG media id, for
 * the "promote existing post" boost mode.
 * @param tenantId - Optional tenant filter (undefined for owner, who sees all).
 * @returns Matching publications, most recent first.
 */
function listInstagramBoostPublications(tenantId?: string): Publication[] {
  const sql = `SELECT * FROM publications WHERE channel = 'instagram' AND status = 'success'
    AND external_id IS NOT NULL AND external_id != ''${tenantId ? ' AND tenant_id = ?' : ''}
    ORDER BY published_at DESC, id DESC LIMIT 50`;
  return (tenantId ? db.prepare(sql).all(tenantId) : db.prepare(sql).all()) as Publication[];
}

/**
 * Validate the Instagram "existing post" boost selection: the IG account must
 * be active, the Meta ads account must belong to the same Facebook page, and
 * the publication must be a successful Instagram post of that IG account.
 * @param data - Parsed boost form data.
 * @param account - Meta ads account chosen for the boost.
 * @param tenantId - Optional tenant scope for the publication lookup.
 * @returns The validated IG account/publication, or a friendly error message.
 */
function validateInstagramBoostSelection(
  data: { boost_mode?: string; instagram_account_id?: number; instagram_publication_id?: number },
  account: { network_account_id: string | null },
  tenantId?: string
): { instagramAccount?: InstagramAccount; publication?: Publication; error?: string } {
  if (data.boost_mode !== 'existing_post') return {};
  if (!data.instagram_account_id) {
    return { error: 'Seleccioná la cuenta de Instagram del post que querés promocionar.' };
  }
  const instagramAccount = getInstagramAccountById(data.instagram_account_id);
  if (!instagramAccount || instagramAccount.status !== 'active') {
    return { error: 'La cuenta de Instagram seleccionada no existe o no está activa. Conectala desde Integraciones antes de promocionar posts.' };
  }
  // Meta only lets a page promote its own IG media through its ad accounts.
  if (instagramAccount.page_id && account.network_account_id && instagramAccount.page_id !== account.network_account_id) {
    return { error: 'La cuenta de Ads tiene que estar vinculada a la misma página de Facebook/Instagram que la cuenta de Instagram seleccionada.' };
  }
  if (!data.instagram_publication_id) {
    return { error: 'Seleccioná el post de Instagram que querés promocionar.' };
  }
  const publication = getPublicationById(data.instagram_publication_id, tenantId);
  if (!publication) {
    return { error: 'El post seleccionado no existe o pertenece a otro tenant.' };
  }
  if (publication.channel !== 'instagram' || publication.status !== 'success' || !publication.external_id) {
    return { error: 'Solo se pueden promocionar posts de Instagram publicados exitosamente.' };
  }
  if (publication.account_id !== instagramAccount.id) {
    return { error: 'El post seleccionado no pertenece a la cuenta de Instagram elegida.' };
  }
  return { instagramAccount, publication };
}

adsRoutes.get('/boost/:draft_id', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const draftId = parseIdParam(c, 'draft_id');
  if (!draftId) return c.notFound();
  if (forbiddenForTenant(c, 'drafts', draftId)) return c.text('Prohibido', 403);
  const draft = getDraftById(draftId, tscope(c));
  if (!draft) return c.notFound();
  if (draft.status !== 'approved' && draft.status !== 'published') {
    return redirectWithMessage(c, `/admin/review/${draftId}`, 'Solo se pueden impulsar borradores aprobados o publicados', true);
  }
  const accounts = getAdAccounts({ tenantId: tscope(c) });
  return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('draft', draft), accounts, undefined, false, {
    instagramAccounts: getAllInstagramAccounts().filter((a) => a.status === 'active'),
    instagramPublications: listInstagramBoostPublications(tscope(c)),
  }));
});

adsRoutes.get('/boost-publication/:publication_id', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  const publicationId = parseIdParam(c, 'publication_id');
  if (!publicationId) return c.notFound();
  if (forbiddenForTenant(c, 'publications', publicationId)) return c.text('Prohibido', 403);
  const publication = getPublicationById(publicationId, tscope(c));
  if (!publication) return c.notFound();
  if (publication.status !== 'success') {
    return redirectWithMessage(c, `/admin/publications/${publicationId}`, 'Solo se pueden impulsar publicaciones exitosas', true);
  }
  const draft = publication.draft_id ? getDraftById(publication.draft_id, tscope(c)) : undefined;
  const accounts = getAdAccounts({ tenantId: tscope(c) });
  return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('publication', draft, publication), accounts, undefined, false, {
    instagramAccounts: getAllInstagramAccounts().filter((a) => a.status === 'active'),
    instagramPublications: listInstagramBoostPublications(tscope(c)),
  }));
});

const boostBodySchema = z.object({
  ad_account_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  objective: z.string().min(1, 'El objetivo es obligatorio'),
  budget: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  audience: z.string().optional().default(''),
  call_to_action: z.string().optional().default(''),
  schedule_date: z.string().optional().default(''),
  schedule_time: z.string().optional().default(''),
  boost_mode: z.string().optional().default('new'),
  instagram_account_id: z.union([z.string(), z.number()]).transform((v) => Number(v) || 0).optional(),
  instagram_publication_id: z.union([z.string(), z.number()]).transform((v) => Number(v) || 0).optional(),
});

adsRoutes.post('/boost/:draft_id', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const draftId = parseIdParam(c, 'draft_id');
  if (!draftId) return c.notFound();
  if (forbiddenForTenant(c, 'drafts', draftId)) return c.text('Prohibido', 403);
  const draft = getDraftById(draftId, tscope(c));
  if (!draft) return c.notFound();
  const accounts = getAdAccounts({ tenantId: tscope(c) });

  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, boostBodySchema);
  if (!parsed.success) {
    return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('draft', draft), accounts, 'Errores: ' + parsed.errors.join('; '), true));
  }

  const data = parsed.data;
  if (!data.budget || data.budget <= 0) {
    return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('draft', draft), accounts, 'El presupuesto diario debe ser mayor a 0', true));
  }

  const account = getAdAccountById(data.ad_account_id, tscope(c));
  if (!account) {
    return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('draft', draft), accounts, 'Cuenta de Ads no encontrada', true));
  }

  const igSelection = validateInstagramBoostSelection(data, account, tscope(c));
  if (igSelection.error) {
    return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('draft', draft), accounts, igSelection.error, true));
  }
  const isExistingPost = data.boost_mode === 'existing_post';

  const source = buildBoostSource('draft', draft);
  // Combine optional schedule date and time into an ISO-like local string.
  const schedule = data.schedule_date ? `${data.schedule_date}T${data.schedule_time || '00:00'}:00` : undefined;

  // Build a draft campaign, ad set, creative, and ad from the boosted content.
  const campaign = createAdCampaign({
    tenantId: tinsert(c),
    adAccountId: account.id,
    name: `Boost borrador #${draftId}`,
    objective: data.objective.toUpperCase(),
    status: 'draft',
    budgetAmount: data.budget,
    budgetType: 'daily',
    startDate: schedule ? schedule.slice(0, 10) : new Date().toISOString().slice(0, 10),
    network: account.channel,
    createdBy: user.id,
  });

  const adset = createAdSet({
    tenantId: tinsert(c),
    campaignId: campaign.id,
    name: `Boost AdSet borrador #${draftId}`,
    status: 'draft',
    budgetAmount: data.budget,
    targetingJson: data.audience ? { description: data.audience } : {},
    // Instagram-only placements when promoting an existing IG post.
    placementJson: isExistingPost
      ? { publisher_platforms: ['instagram'], instagram_positions: INSTAGRAM_BOOST_POSITIONS }
      : {},
  });

  const creative = createAdCreative({
    tenantId: tinsert(c),
    adAccountId: account.id,
    name: `Boost Creative borrador #${draftId}`,
    network: account.channel,
    creativeType: source.imageUrl ? 'image' : 'text',
    body: `${source.title}\n\n${source.body}`.slice(0, 2000),
    title: source.title.slice(0, 200),
    callToAction: data.call_to_action || null,
    url: source.url,
    // For existing IG posts the push stage promotes the media via object_story_id.
    metadata: isExistingPost && igSelection.instagramAccount && igSelection.publication
      ? {
          boost_mode: 'existing_post',
          instagram_account_id: igSelection.instagramAccount.id,
          page_id: igSelection.instagramAccount.page_id,
          ig_media_id: igSelection.publication.external_id,
        }
      : {},
    status: 'active',
    createdBy: user.id,
  });

  const ad = createAd({
    tenantId: tinsert(c),
    adSetId: adset.id,
    creativeId: creative.id,
    name: `Boost Ad borrador #${draftId}`,
    status: 'draft',
    trackingUrl: source.url,
    createdBy: user.id,
  });

  audit(c, 'create', 'ads_boost', campaign.id, `Usuario ${user.username}: boost borrador #${draftId}`);
  return renderHtml(c, views.adBoostResultPage(user, campaign, adset, creative, ad));
});

adsRoutes.post('/boost-publication/:publication_id', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const publicationId = parseIdParam(c, 'publication_id');
  if (!publicationId) return c.notFound();
  if (forbiddenForTenant(c, 'publications', publicationId)) return c.text('Prohibido', 403);
  const publication = getPublicationById(publicationId, tscope(c));
  if (!publication) return c.notFound();
  const draft = publication.draft_id ? getDraftById(publication.draft_id, tscope(c)) : undefined;
  const accounts = getAdAccounts({ tenantId: tscope(c) });

  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, boostBodySchema);
  if (!parsed.success) {
    return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('publication', draft, publication), accounts, 'Errores: ' + parsed.errors.join('; '), true));
  }

  const data = parsed.data;
  if (!data.budget || data.budget <= 0) {
    return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('publication', draft, publication), accounts, 'El presupuesto diario debe ser mayor a 0', true));
  }

  const account = getAdAccountById(data.ad_account_id, tscope(c));
  if (!account) {
    return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('publication', draft, publication), accounts, 'Cuenta de Ads no encontrada', true));
  }

  const igSelection = validateInstagramBoostSelection(data, account, tscope(c));
  if (igSelection.error) {
    return renderHtml(c, views.adBoostFormPage(user, buildBoostSource('publication', draft, publication), accounts, igSelection.error, true));
  }
  const isExistingPost = data.boost_mode === 'existing_post';

  const source = buildBoostSource('publication', draft, publication);
  // Combine optional schedule date and time into an ISO-like local string.
  const schedule = data.schedule_date ? `${data.schedule_date}T${data.schedule_time || '00:00'}:00` : undefined;

  // Build a draft campaign hierarchy from the published content.
  const campaign = createAdCampaign({
    tenantId: tinsert(c),
    adAccountId: account.id,
    name: `Boost publicación #${publicationId}`,
    objective: data.objective.toUpperCase(),
    status: 'draft',
    budgetAmount: data.budget,
    budgetType: 'daily',
    startDate: schedule ? schedule.slice(0, 10) : new Date().toISOString().slice(0, 10),
    network: account.channel,
    createdBy: user.id,
  });

  const adset = createAdSet({
    tenantId: tinsert(c),
    campaignId: campaign.id,
    name: `Boost AdSet publicación #${publicationId}`,
    status: 'draft',
    budgetAmount: data.budget,
    targetingJson: data.audience ? { description: data.audience } : {},
    // Instagram-only placements when promoting an existing IG post.
    placementJson: isExistingPost
      ? { publisher_platforms: ['instagram'], instagram_positions: INSTAGRAM_BOOST_POSITIONS }
      : {},
  });

  const creative = createAdCreative({
    tenantId: tinsert(c),
    adAccountId: account.id,
    name: `Boost Creative publicación #${publicationId}`,
    network: account.channel,
    creativeType: source.imageUrl ? 'image' : 'text',
    body: `${source.title}\n\n${source.body}`.slice(0, 2000),
    title: source.title.slice(0, 200),
    callToAction: data.call_to_action || null,
    url: source.url,
    // For existing IG posts the push stage promotes the media via object_story_id.
    metadata: isExistingPost && igSelection.instagramAccount && igSelection.publication
      ? {
          boost_mode: 'existing_post',
          instagram_account_id: igSelection.instagramAccount.id,
          page_id: igSelection.instagramAccount.page_id,
          ig_media_id: igSelection.publication.external_id,
        }
      : {},
    status: 'active',
    createdBy: user.id,
  });

  const ad = createAd({
    tenantId: tinsert(c),
    adSetId: adset.id,
    creativeId: creative.id,
    name: `Boost Ad publicación #${publicationId}`,
    status: 'draft',
    trackingUrl: source.url,
    createdBy: user.id,
  });

  audit(c, 'create', 'ads_boost', campaign.id, `Usuario ${user.username}: boost publicación #${publicationId}`);
  return renderHtml(c, views.adBoostResultPage(user, campaign, adset, creative, ad));
});

adsRoutes.post('/boost/:ad_id/push', requirePermission('ads.manage'), async (c) => {
  const user = getUser(c);
  const adId = parseIdParam(c, 'ad_id');
  if (!adId) return c.notFound();
  if (forbiddenForTenant(c, 'ads', adId)) return c.text('Prohibido', 403);
  const ad = getAdById(adId, tscope(c));
  if (!ad) return c.notFound();
  const adset = getAdSetById(ad.ad_set_id, tscope(c));
  if (!adset) return c.notFound();
  const campaign = getAdCampaignById(adset.campaign_id, tscope(c));
  if (!campaign) return c.notFound();
  const account = getAdAccountById(campaign.ad_account_id, tscope(c));
  if (!account) return c.notFound();

  const creative = getAdCreativeById(ad.creative_id || 0, tscope(c)) || ({ name: '-' } as any);

  // Skip enqueueing when an identical push is already pending or running.
  const inFlight = db
    .prepare(
      "SELECT id FROM ads_jobs WHERE type = 'boost_push' AND status IN ('pending','running') AND payload_json LIKE ?"
    )
    .get(`%"adId":${adId},%`) as { id: number } | undefined;
  if (inFlight) {
    audit(c, 'push', 'ads_boost', campaign.id, `Usuario ${user.username}: push ya en curso (job ${inFlight.id})`);
    return renderHtml(
      c,
      views.adBoostResultPage(user, campaign, adset, creative, ad, 'Ya hay un push en curso para este anuncio. Esperá a que termine antes de reintentar.', true)
    );
  }

  const tenantScope = tscope(c);
  enqueueAdsJob('boost_push', { adId, tenantId: tenantScope ?? null }, account.channel, tenantScope ?? 'default');

  audit(c, 'push', 'ads_boost', campaign.id, `Usuario ${user.username}: push encolado a ${account.channel}`);
  return renderHtml(
    c,
    views.adBoostResultPage(
      user,
      campaign,
      adset,
      creative,
      ad,
      'Push encolado: la campaña se publicará en la red en segundo plano (campaña → ad set → creativo → ad). Podés seguir el estado y reintentar desde la cola de jobs de ads.'
    )
  );
});

// --------------------------------------------------------------------------
// Combined organic + paid report
// --------------------------------------------------------------------------

// Combined paid + organic report for executive dashboards.
adsRoutes.get('/combined-report', requirePermission('ads.view'), (c) => {
  const user = getUser(c);
  // Default to the last 30 days when no range is provided.
  const since = c.req.query('since') || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const until = c.req.query('until') || new Date().toISOString().slice(0, 10);

  const metrics = getAdMetrics({ tenantId: tscope(c) }).filter((m) => m.metric_date >= since && m.metric_date <= until);

  const totalSpend = metrics.reduce((s, m) => s + (m.spend || 0), 0);
  const totalImpressions = metrics.reduce((s, m) => s + (m.impressions || 0), 0);
  const totalClicks = metrics.reduce((s, m) => s + (m.clicks || 0), 0);
  const totalConversions = metrics.reduce((s, m) => s + (m.conversions || 0), 0);

  const byNetworkMap = new Map<string, { network: string; spend: number; impressions: number; clicks: number }>();
  const byDateMap = new Map<string, { date: string; network: string; spend: number; impressions: number; clicks: number }>();
  for (const m of metrics) {
    const net = m.network || 'unknown';
    const netRow = byNetworkMap.get(net) || { network: net, spend: 0, impressions: 0, clicks: 0 };
    netRow.spend += m.spend || 0;
    netRow.impressions += m.impressions || 0;
    netRow.clicks += m.clicks || 0;
    byNetworkMap.set(net, netRow);

    const key = `${m.metric_date}|${net}`;
    const dateRow = byDateMap.get(key) || { date: m.metric_date, network: net, spend: 0, impressions: 0, clicks: 0 };
    dateRow.spend += m.spend || 0;
    dateRow.impressions += m.impressions || 0;
    dateRow.clicks += m.clicks || 0;
    byDateMap.set(key, dateRow);
  }

  const ads = listAds({ tenantId: tscope(c) });
  const creatives = listAdCreatives({ tenantId: tscope(c) });
  const adMetricsMap = new Map<number, { name: string; network: string; spend: number; impressions: number; clicks: number }>();
  for (const m of metrics) {
    const existing = adMetricsMap.get(m.ad_id);
    if (existing) {
      existing.spend += m.spend || 0;
      existing.impressions += m.impressions || 0;
      existing.clicks += m.clicks || 0;
    } else {
      const ad = ads.find((a) => a.id === m.ad_id);
      const creative = creatives.find((cr) => cr.id === ad?.creative_id);
      adMetricsMap.set(m.ad_id, {
        name: creative?.name || ad?.name || `Ad #${m.ad_id}`,
        network: m.network || 'unknown',
        spend: m.spend || 0,
        impressions: m.impressions || 0,
        clicks: m.clicks || 0,
      });
    }
  }

  const topAds = Array.from(adMetricsMap.values())
    .map((a) => ({ ...a, ctr: a.impressions ? a.clicks / a.impressions : 0 }))
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 10);

  // Aggregate organic LinkedIn analytics for the same date range.
  const organicTenantId = tscope(c);
  const organicTenantFilter = organicTenantId ? ' AND p.tenant_id = ?' : '';
  const organicTenantParams = organicTenantId ? [organicTenantId] : [];
  const organicRows = db.prepare(`
    SELECT COALESCE(SUM(la.impressions), 0) as impressions,
           COALESCE(SUM(la.clicks), 0) as clicks,
           COALESCE(SUM(la.likes + la.comments + la.shares), 0) as engagement
    FROM linkedin_analytics la
    JOIN publications p ON p.id = la.publication_id
    WHERE la.fetched_at >= ? AND la.fetched_at <= ?${organicTenantFilter}
  `).get(`${since}T00:00:00.000Z`, `${until}T23:59:59.999Z`, ...organicTenantParams) as { impressions: number; clicks: number; engagement: number };

  const organicReach = db.prepare(`
    SELECT COUNT(DISTINCT p.id) as reach
    FROM publications p
    JOIN linkedin_analytics la ON la.publication_id = p.id
    WHERE la.fetched_at >= ? AND la.fetched_at <= ?${organicTenantFilter}
  `).get(`${since}T00:00:00.000Z`, `${until}T23:59:59.999Z`, ...organicTenantParams) as { reach: number };

  return renderHtml(
    c,
    views.adCombinedReportPage(
      user,
      {
        totalSpend,
        totalImpressions,
        totalClicks,
        totalConversions,
        byNetwork: Array.from(byNetworkMap.values()),
        byDate: Array.from(byDateMap.values()),
        topAds,
      },
      {
        totalImpressions: Number(organicRows.impressions || 0),
        totalReach: Number(organicReach.reach || 0),
        totalEngagement: Number(organicRows.engagement || 0),
      },
      since,
      until
    )
  );
});

/**
 * adsRoutes - Hono router for the Ads module.
 *
 * Exports the configured router with feature-flag middleware and all campaign,
 * ad set, audience, creative, ad, metrics, A/B test, boost, and report routes.
 */
export default adsRoutes;
