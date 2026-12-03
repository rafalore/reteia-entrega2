/**
 * @file crawler.ts
 * @brief Same-origin crawler for the Comway site content.
 *
 * @description
 * Fetches the configured entry pages of the site (home + /reteia + /veneia),
 * extracts readable text (scripts/styles/forms stripped) and follows
 * same-origin links within the allowed path prefixes, up to a hard page cap.
 * Network access goes through an injectable fetcher so tests stay hermetic.
 *
 * Related files:
 *   - `config.ts`: base URL, entry paths, allow prefixes, page cap, timeout.
 *   - `indexer.ts`: drives the crawl and persists results.
 */

import { config } from './config';
import { fetchGuarded } from './egress';

/** One crawled page. */
export interface CrawledPage {
  /** Canonical absolute URL (used as doc id in the index). */
  url: string;
  title: string;
  text: string;
  /** Representative image (og:image / first content img), absolute URL. */
  image?: string;
}

/** Fetcher abstraction: url -> raw HTML (or null on failure). */
export type FetchHtml = (url: string) => Promise<string | null>;

const defaultFetcher: FetchHtml = async (url) => {
  try {
    // CW-162: all crawled URLs (entries, followed links, redirects) pass the
    // egress guard — the crawl must never reach loopback/private/link-local.
    const response = await fetchGuarded(url, {
      signal: AbortSignal.timeout(config.crawlTimeoutMs),
      headers: { 'User-Agent': 'comway-assistant-indexer/1.0' },
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return null;
    }
    return await response.text();
  } catch {
    return null;
  }
};

let fetchHtml: FetchHtml = defaultFetcher;

/**
 * __setFetcherForTest - Swap the HTML fetcher (tests only).
 * @param fn - Fetcher to inject, or omit to restore the default.
 */
export function __setFetcherForTest(fn?: FetchHtml): void {
  fetchHtml = fn || defaultFetcher;
}

/** Elements hidden via inline CSS or utility classes must not enter the index
 *  (the crawler is a reader for the assistant, not for humans: CSS-hidden text
 *  is invisible to visitors but fully visible to the model). */
const HIDDEN_ELEMENT =
  /<([a-z][a-z0-9]*)\b[^>]*(?:\bstyle=["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0|font-size\s*:\s*0(?:\.\d+)?(?:px)?\b|color\s*:\s*(?:#fff\b|#ffffff\b|white\b|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)))[^"']*["']|\bclass=["'][^"']*\b(?:hidden|sr-only|invisible)\b[^"']*["'])[^>]*>[\s\S]*?<\/\1>/gi;

/** Strip HTML to readable text: remove scripts/styles/noscript, hidden
 *  elements, tags, decode entities. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|canvas)[\s\S]*?<\/\1>/gi, ' ')
    .replace(HIDDEN_ELEMENT, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/section|\/article|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

/** Extract the <title> content. */
export function htmlTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? htmlTitleDecode(match[1].trim()) : '';
}

/**
 * htmlImage - Representative image for a page: og:image first, then
 * twitter:image, then the first meaningful <img> (logo/icon/data-URI
 * patterns skipped). Returns an absolute URL resolved against the page.
 */
export function htmlImage(html: string, pageUrl: string): string {
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    return '';
  }
  const meta = html.match(/<meta\s[^>]*(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>/i)
    || html.match(/<meta\s[^>]*content=["'][^"']+["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>/i);
  if (meta) {
    const content = meta[0].match(/content=["']([^"']+)["']/i);
    if (content) {
      try {
        const url = new URL(content[1].trim(), base);
        if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString();
      } catch {
        // fall through to <img> scan
      }
    }
  }
  const imgRe = /<img\s[^>]*src=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = imgRe.exec(html)) !== null) {
    const src = match[1].trim();
    if (/^(data:|blob:)/i.test(src)) continue;
    if (/logo|icon|favicon|sprite/i.test(src)) continue;
    try {
      const url = new URL(src, base);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
      return url.toString();
    } catch {
      continue;
    }
  }
  return '';
}

function htmlTitleDecode(title: string): string {
  return title
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

/**
 * Extract hrefs eligible for following. By default only same-origin links are
 * followed (the index must never become a proxy for external sites). When
 * `allowedOrigin` is given (scheduled external sources), links are confined to
 * THAT origin instead of the page's — a source crawl can expand within its own
 * site but can never cross into third-party domains.
 */
/**
 * Locale hygiene for the single-Spanish-RAG design (orchestrator.ts): the
 * crawled site ships /en/, /pt/ and /zh/ locale copies reachable from the
 * language switcher, and /ar/ is an exact alias of the root page. Indexing
 * any of them pollutes retrieval with duplicate or foreign-language chunks
 * (observed 2026-10-08: a Spanish query cited the /pt page). Applies only to
 * the site crawl — scheduled external sources (allowedOrigin set) keep their
 * own paths untouched.
 */
export function canonicalizeSitePath(path: string): string | null {
  if (/^\/(en|pt|zh)(\/|$)/i.test(path)) return null;
  if (path === '/ar' || path === '/ar/') return '/';
  return path;
}

export function extractLinks(html: string, pageUrl: string, allowPrefixes: string[], allowedOrigin?: string): string[] {
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    return [];
  }
  const links = new Set<string>();
  const anchorRe = /<a\s[^>]*href=["']([^"'#]+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    let url: URL;
    try {
      url = new URL(match[1], base);
    } catch {
      continue;
    }
    if (url.origin !== (allowedOrigin ?? base.origin)) continue;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    // Drop query strings and fragments for canonical, cache-friendly ids.
    url.search = '';
    url.hash = '';
    let path = url.pathname.endsWith('/') || !url.pathname.includes('.', url.pathname.lastIndexOf('/'))
      ? url.pathname
      : url.pathname;
    if (!allowedOrigin) {
      const canonical = canonicalizeSitePath(path);
      if (canonical === null) continue;
      if (canonical !== path) url.pathname = canonical;
      path = canonical;
    }
    if (!allowPrefixes.some((prefix) => path.startsWith(prefix))) continue;
    links.add(url.toString());
  }
  return [...links];
}

/**
 * crawlSite - Crawl the given entry pages and their allowed links, up to a
 * hard page cap.
 * @param entries - Absolute entry URLs (defaults derived from config).
 * @param scope - Optional overrides: `allowPrefixes` (path prefixes, defaults
 *   to config.crawlAllowPrefixes), `maxPages` (defaults to
 *   config.crawlMaxPages) and `allowedOrigin` (confine the whole crawl to this
 *   origin; used by scheduled external sources so each source crawls only its
 *   own site).
 * @returns Crawled pages plus the list of URLs that failed to fetch.
 */
export async function crawlSite(
  entries?: string[],
  scope?: { allowPrefixes?: string[]; maxPages?: number; allowedOrigin?: string },
): Promise<{ pages: CrawledPage[]; errors: string[] }> {
  const allow = scope?.allowPrefixes ?? config.crawlAllowPrefixes;
  const maxPages = scope?.maxPages ?? config.crawlMaxPages;
  const allowedOrigin = scope?.allowedOrigin;
  const startUrls = (entries && entries.length
    ? entries
    : config.sitePaths.map((p) => `${config.siteBaseUrl}${p.startsWith('/') ? p : `/${p}`}`)
  ).flatMap((u) => {
    if (allowedOrigin) return [u];
    try {
      const parsed = new URL(u);
      const canonical = canonicalizeSitePath(parsed.pathname);
      if (canonical === null) return [];
      parsed.pathname = canonical;
      parsed.search = '';
      parsed.hash = '';
      return [parsed.toString()];
    } catch {
      return [u];
    }
  });

  const visited = new Set<string>();
  const queue: string[] = [...startUrls];
  const pages: CrawledPage[] = [];
  const errors: string[] = [];

  while (queue.length && visited.size < maxPages) {
    const url = queue.shift()!;
    if (visited.has(url)) continue;
    visited.add(url);

    const html = await fetchHtml(url);
    if (html === null) {
      errors.push(url);
      continue;
    }
    const text = htmlToText(html);
    if (!text) {
      errors.push(`${url} (sin contenido)`);
      continue;
    }
    pages.push({ url, title: htmlTitle(html), text: text.slice(0, 50_000), image: htmlImage(html, url) });

    for (const link of extractLinks(html, url, allow, allowedOrigin)) {
      if (!visited.has(link) && visited.size + queue.length < maxPages) queue.push(link);
    }
  }

  return { pages, errors };
}
