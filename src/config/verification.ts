/**
 * verification.ts — Build-time ownership-verification tokens for the site.
 *
 * Lets the owner prove ownership of comway.com.ar / comway.com.py in
 * Google Search Console, Bing Webmaster Tools and Cloudflare WITHOUT
 * touching code: each token ships as a PUBLIC_ env var at build time and
 * is rendered as a <meta> tag by <VerifyTags /> (mounted in SeoHead and
 * in the Reteia/Veneia standalone layouts).
 *
 *   PUBLIC_VERIFY_GOOGLE      → <meta name="google-site-verification" content="…">
 *   PUBLIC_VERIFY_BING        → <meta name="msvalidate.01" content="…">
 *   PUBLIC_VERIFY_CLOUDFLARE  → "name=content" pair, e.g. "cf-verify=abc123"
 *                               (Cloudflare issues product-specific meta
 *                               names; the canonical path is a DNS TXT record,
 *                               see panel/docs/man-pages/site-seo-verification.md)
 *
 * Security: these tokens are NOT secrets (they ship in public HTML) — but
 * they are still owner credentials, so they live ONLY in env vars / the
 * server environment. Never commit real values; .env.example carries
 * placeholders only. Empty/unset vars render nothing.
 */

const clean = (v: unknown): string => String(v ?? '').trim();

export const VERIFY_GOOGLE = clean(import.meta.env.PUBLIC_VERIFY_GOOGLE);

export const VERIFY_BING = clean(import.meta.env.PUBLIC_VERIFY_BING);

/**
 * Cloudflare meta verification comes as a full "name=content" pair because
 * the meta name depends on the Cloudflare product that issued it. A raw
 * token without '=' is ignored (with a build-time warning) — use the DNS
 * TXT method in that case, documented in the man-page.
 */
export const VERIFY_CLOUDFLARE: { name: string; content: string } | null = (() => {
  const raw = clean(import.meta.env.PUBLIC_VERIFY_CLOUDFLARE);
  if (!raw) return null;
  const idx = raw.indexOf('=');
  if (idx < 1) {
    console.warn(
      `[verification] PUBLIC_VERIFY_CLOUDFLARE must be "name=content" (got "${raw.slice(0, 12)}…"). ` +
        'Tag skipped. For Cloudflare domain verification prefer the DNS TXT record ' +
        '(see panel/docs/man-pages/site-seo-verification.md).',
    );
    return null;
  }
  return { name: raw.slice(0, idx).trim(), content: raw.slice(idx + 1).trim() };
})();

/** True when at least one verification tag will render. */
export const HAS_VERIFY_TAGS = Boolean(VERIFY_GOOGLE || VERIFY_BING || VERIFY_CLOUDFLARE);
