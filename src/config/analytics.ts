/**
 * analytics.ts — Optional Cloudflare Web Analytics beacon for the public site.
 *
 * Cloudflare Web Analytics is cookie-less and privacy-friendly (no cross-site
 * tracking, no fingerprinting), which makes it a good complement to GA4:
 * it measures traffic even for visitors who decline the analytics consent.
 *
 *   PUBLIC_CF_ANALYTICS_TOKEN  →  site token from
 *                                Cloudflare dashboard → Analytics → Web Analytics.
 *
 * OFF by default: when the env var is unset the build ships ZERO beacon
 * markup. When set, <CloudflareAnalytics /> (mounted in SeoHead + the
 * product layouts) emits the deferred beacon script.
 *
 * CSP note: public/.htaccess must allow static.cloudflareinsights.com in
 * script-src and cloudflareinsights.com in connect-src (done in CW-149).
 */

const clean = (v: unknown): string => String(v ?? '').trim();

export const CF_ANALYTICS_TOKEN = clean(import.meta.env.PUBLIC_CF_ANALYTICS_TOKEN);

/** True when the beacon will render this build. */
export const HAS_CF_ANALYTICS = CF_ANALYTICS_TOKEN.length > 0;
