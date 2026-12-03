import type { Context } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { hasFeature, checkLimit } from './license';
import { getEntitlements, type TenantEntitlements } from './entitlements';
import { getFeatureOverride } from './db';
import { getUserById, verifySession } from './auth';
import { buildTenantContext, type TenantContext } from './tenant';

export { hasFeature, checkLimit };

// NOTE: the friendly 403 page (renderFeatureDisabledPage) lives in
// modules-views, which imports views/modules and would create a circular
// import back into this file (FEATURES_* consts hit the TDZ). The handlers
// below lazy-import it at request time instead.

/**
 * Premium features require an explicit entry in the license token.
 * These are add-on modules that may be upsold per plan.
 */
export const FEATURES_PREMIUM = [
  'ads',
  'video_generation',
  'ai_image_editor',
  'employee_advocacy',
  'influencer_crm',
  'sgchat_integration',
  'paid_reports',
  'white_label',
  'api_access',
  'agentic_runtime',
  'agentic_trigger_webhook',
  'agentic_trigger_schedule',
  'agentic_trigger_inbox',
  'agentic_trigger_rss',
] as const;

/**
 * Base features are always available when a valid license is active.
 * They are listed so the ops/plan management UI can toggle them and
 * the path-based gate can reference them, but a missing token entry
 * does NOT block usage.
 */
export const FEATURES_BASE = [
  'campaigns',
  'social_inbox',
  'rss_feeds',
  'ab_testing',
  'utm_builder',
  'link_in_bio',
  'competitor_benchmark',
  'social_listening',
  'bulk_scheduling',
  'ai_research',
  'agent_workflows',
  'email_campaigns',
  'webhooks',
  'reports',
  'advanced_analytics',
  'looker_studio',
  'telegram',
  'reddit',
  'twitch',
  'coediting',
  'tutorials',
  'youtube_synthetic_media',
  'linkedin_video_attribution',
  'tiktok_draft_inbox',
  'telegram_hitl_approval',
  'instagram_alt_text',
  'instagram_resumable_video',
  'instagram_login',
  'instagram_carousel',
  'mastodon_scheduled_statuses',
  'pinterest_trends_api',
  'pinterest_catalogs',
  'twitch_clip_factory',
  'threads_crosspost_instagram',
  'threads_polls',
  'threads_carousels',
  'twitter_paid_label',
  'twitter_tweet_editing',
  'twitter_owned_reads',
  'reddit_devvit_runtime',
  'tiktok_shop',
  'twitter_articles',
  'linkedin_newsletters',
  'home_agentico',
  'inbound_notify',
  'lead_notify',
  'content_studio',
  'rag_hybrid',
  'graphrag',
  'evals',
  'tot_planner',
  'reflexion',
  'observabilidad',
  'tool_intent_guard',
  'lora_adapters',
  'slm_precompress',
] as const;

export const FEATURES = [...FEATURES_PREMIUM, ...FEATURES_BASE] as const;

export type FeatureName = (typeof FEATURES)[number];
export type PremiumFeatureName = (typeof FEATURES_PREMIUM)[number];

/**
 * Mapa feature -> flag del bundle firmado (ai-bridge/ACUERDOS.md). Las features
 * sin entrada propia se rigen por 'tenant_active': el tenant activo las tiene
 * dentro de su plan (la plataforma las apaga bajando el tenant o via flags
 * especificos en slices posteriores). Los flags numericos (social_networks)
 * habilitan con tope > 0; el tope fino por cuenta llega en S8 (cuotas tenant).
 */
const FEATURE_FLAG_MAP: Partial<Record<FeatureName, string>> = {
  ai_image_editor: 'brand_assets',
  white_label: 'white_label',
  campaigns: 'publishing_calendar',
  bulk_scheduling: 'publishing_calendar',
  ab_testing: 'publishing_calendar',
  utm_builder: 'publishing_calendar',
  rss_feeds: 'blog_content',
  link_in_bio: 'blog_content',
  social_inbox: 'social_networks',
  social_listening: 'social_networks',
  competitor_benchmark: 'social_networks',
  telegram: 'social_networks',
  reddit: 'social_networks',
  twitch: 'social_networks',
};

const DEFAULT_FEATURE_FLAG = 'tenant_active';

/**
 * @summary Evalua una feature contra los entitlements resueltos de un tenant.
 *
 * Tenant suspended = bloqueo total (fail-closed). Flag numerico: habilita si
 * el tope es > 0. Flag ausente = apagado (nunca fail-open).
 */
export function tenantAllowsFeature(ent: TenantEntitlements, featureName: FeatureName): boolean {
  if (ent.status !== 'active') return false;
  const flag = FEATURE_FLAG_MAP[featureName] ?? DEFAULT_FEATURE_FLAG;
  const value = ent.flags[flag];
  if (typeof value === 'number') return value > 0;
  return value === true;
}

/**
 * @summary Resuelve el TenantContext del request para el gate.
 *
 * El gate (app.use en index.ts) corre ANTES que requireAuth, asi que el contexto
 * no siempre esta en c.set('tenantContext'): lo tomamos de ahi cuando existe y,
 * si no, lo derivamos de la cookie de sesion (mismo camino que requireAuth).
 * Devuelve null cuando no hay sesion valida (rutas publicas/tests): el gate
 * conserva entonces el comportamiento historico (hasFeature de licencia).
 */
async function resolveTenantContext(c: Context): Promise<TenantContext | null> {
  const existing = c.get('tenantContext') as TenantContext | undefined;
  if (existing) return existing;
  const token = getCookie(c, 'session');
  if (!token) return null;
  const payload = await verifySession(token);
  if (!payload) return null;
  const user = getUserById(payload.id);
  if (!user) return null;
  return buildTenantContext(user);
}

/**
 * @summary hasFeature consciente del tenant (slice S2).
 *
 * - Sin tenant (ruta publica, tests) o dueño: comportamiento actual intacto
 *   (licencia local + override de modulos).
 * - Usuario de tenant: resuelve entitlements por tenant (resolver de 2 backends)
 *   y exige el flag del bundle; el override local de modulos solo estrecha
 *   (nunca amplia), igual que con la licencia.
 */
export async function hasFeatureForRequest(featureName: FeatureName, c: Context): Promise<boolean> {
  const ctx = await resolveTenantContext(c);
  if (!ctx || ctx.isOwner || !ctx.tenantId) {
    return hasFeature(featureName);
  }
  const ent = await getEntitlements(ctx.tenantId, ctx);
  if (!tenantAllowsFeature(ent, featureName)) {
    return false;
  }
  return getFeatureOverride(featureName) !== false;
}

/**
 * Hono middleware that returns 403 when the feature is not enabled.
 * Useful for guarding whole modules (ads, video, image editor, etc.).
 */
export function requireFeature(featureName: FeatureName): MiddlewareHandler {
  return async (c, next) => {
    const enabled = await hasFeatureForRequest(featureName, c);
    if (!enabled) {
      const accept = c.req.header('accept') || '';
      const message = 'Esta función no está activada. Podés activarla desde Módulos si tu plan la incluye.';
      if (accept.includes('application/json')) {
        return c.json({ error: message, feature: featureName }, 403);
      }
      const user = c.get('user');
      const { renderFeatureDisabledPage } = await import('./modules-views');
      const nonce = c.get('nonce');
      return c.html(renderFeatureDisabledPage(user ? { username: user.username, role: user.role } : undefined, typeof nonce === 'string' ? nonce : undefined), 403);
    }
    await next();
  };
}

/**
 * Path-based feature gate middleware. Maps known admin path prefixes to features.
 * Register it in src/index.ts after auth to protect modules without editing every route file.
 */
export const PATH_FEATURE_MAP: Array<{ prefix: string; feature: FeatureName }> = [
  { prefix: '/admin/ads', feature: 'ads' },
  { prefix: '/admin/video', feature: 'video_generation' },
  { prefix: '/admin/video-configs', feature: 'video_generation' },
  { prefix: '/admin/image-editor', feature: 'ai_image_editor' },
  { prefix: '/admin/advocacy', feature: 'employee_advocacy' },
  { prefix: '/admin/influencers', feature: 'influencer_crm' },
  { prefix: '/admin/settings/mcp', feature: 'sgchat_integration' },
  { prefix: '/admin/campaigns', feature: 'campaigns' },
  { prefix: '/admin/social-inbox', feature: 'social_inbox' },
  { prefix: '/admin/rss-feeds', feature: 'rss_feeds' },
  { prefix: '/admin/ab-tests', feature: 'ab_testing' },
  { prefix: '/admin/utm-links', feature: 'utm_builder' },
  { prefix: '/admin/link-in-bio', feature: 'link_in_bio' },
  { prefix: '/admin/competitors', feature: 'competitor_benchmark' },
  { prefix: '/admin/listening', feature: 'social_listening' },
  { prefix: '/admin/bulk-schedule', feature: 'bulk_scheduling' },
  { prefix: '/admin/research', feature: 'ai_research' },
  { prefix: '/admin/agent-workflows', feature: 'agent_workflows' },
  { prefix: '/admin/email-campaigns', feature: 'email_campaigns' },
  { prefix: '/admin/webhooks', feature: 'webhooks' },
  { prefix: '/admin/integrations/automation', feature: 'webhooks' },
  { prefix: '/admin/reports', feature: 'reports' },
  { prefix: '/admin/analytics', feature: 'advanced_analytics' },
  { prefix: '/admin/integrations/looker-studio', feature: 'looker_studio' },
];

export function featureGateMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const path = c.req.path;
    const match = PATH_FEATURE_MAP.find((m) => path === m.prefix || path.startsWith(`${m.prefix}/`));
    if (match) {
      const enabled = await hasFeatureForRequest(match.feature, c);
      if (!enabled) {
        const accept = c.req.header('accept') || '';
        const message = 'Esta función no está activada. Podés activarla desde Módulos si tu plan la incluye.';
        if (accept.includes('application/json')) {
          return c.json({ error: message, feature: match.feature }, 403);
        }
        const user = c.get('user');
        const { renderFeatureDisabledPage } = await import('./modules-views');
        const nonce = c.get('nonce');
        return c.html(renderFeatureDisabledPage(user ? { username: user.username, role: user.role } : undefined, typeof nonce === 'string' ? nonce : undefined), 403);
      }
    }
    await next();
  };
}
