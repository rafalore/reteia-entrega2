/**
 * indexnow.ts — Build-time IndexNow key for Bing / Yandex instant indexing.
 *
 * IndexNow (https://www.indexnow.org) lets the site notify search engines
 * the moment a URL is published/updated, instead of waiting for the next
 * crawl. The key is NOT a secret — Bing/Yandex require it to be publicly
 * reachable as a text file at the host root: https://<host>/<key>.txt
 *
 *   PUBLIC_INDEXNOW_KEY  → 32+ char alphanumeric key, hex recommended.
 *
 * Default: the key already registered by the owner in Bing Webmaster Tools
 * and already submitted from this domain (see SEO_ACTION_PLAN.md). Keeping
 * it as the default does NOT change any live behavior — it only makes the
 * key rotatable via env var. If you rotate the key, you MUST re-submit it
 * in Bing Webmaster Tools (see panel/docs/man-pages/site-visibility.md).
 *
 * The key file itself is written into dist/ at build time by the
 * `indexnowKeyFile` integration in astro.config.mjs — do NOT commit a
 * static copy under public/ (it would shadow the generated one).
 */

const clean = (v: unknown): string => String(v ?? '').trim();

/** Key registered in Bing Webmaster Tools for comway.com.ar (pre-CW-149). */
export const DEFAULT_INDEXNOW_KEY = '70f09660a551909952403557120367ce';

const env = clean(import.meta.env.PUBLIC_INDEXNOW_KEY);

if (env && !/^[a-zA-Z0-9]{8,128}$/.test(env)) {
  console.warn(
    `[indexnow] PUBLIC_INDEXNOW_KEY must be 8-128 alphanumeric chars (got "${env.slice(0, 8)}…"). ` +
      'Falling back to the default key.',
  );
}

/** Key in use this build (env override or the already-registered default). */
export const INDEXNOW_KEY = env && /^[a-zA-Z0-9]{8,128}$/.test(env) ? env : DEFAULT_INDEXNOW_KEY;
