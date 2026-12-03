/**
 * seo-site.test.js — CW-148 SEO contract for the public site.
 *
 * Run scoped from the repo root:  bun test tests/seo-site.test.js
 *
 * Covers, against the CURRENT dist/ (run `bun run build` first):
 *  1. Sitemap: all locs on https://comway.com.ar/, key routes present,
 *     non-indexable routes absent (/portal/, gracias/thanks, 404, /api/…).
 *  2. robots.txt: exists, points to the sitemap index, which exists.
 *  3. Verification tags: with no env vars set, dist pages ship ZERO
 *     google-site-verification / msvalidate.01 markup; structurally the
 *     sources read the 3 env vars and VerifyTags is mounted site-wide.
 *  4. JSON-LD: every ld+json block in key pages parses as JSON with a
 *     schema.org @context; /ar/ and /py/ carry Organization + LocalBusiness
 *     + WebSite; /reteia/ and /veneia/ carry SoftwareApplication; and a
 *     full-dist sweep finds no AggregateRating / Review markup (CW-148
 *     removed the placeholder ratings — re-adding requires real reviews).
 *  5. Canonical absolute + hreflang cluster on /ar/ and /py/.
 *  6. Cookie banner: flag-aware — reads PUBLIC_COOKIES_BANNER_ENABLED from
 *     .env with the same rule as src/config/cookies.ts: when ON, every page
 *     ships the cookies-banner markup (GA4 Consent Mode v2, owner-enabled);
 *     when OFF (default), dist ships zero banner markup. CountryLayout must
 *     gate the mount behind the flag in both cases.
 */

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = `${ROOT}dist`;

/* ---------- helpers ---------- */

function readDist(rel) {
  return readFileSync(join(DIST, rel), 'utf8');
}

/** Recursively list every .html file under dist/. */
function listHtml(dir = DIST, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listHtml(full, acc);
    else if (entry.name.endsWith('.html')) acc.push(full);
  }
  return acc;
}

/** Extract all <script type="application/ld+json"> payloads from an HTML doc. */
function ldJsonBlocks(html) {
  return [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
}

/** Parse every ld+json block; throws with context on invalid JSON. */
function parseLdJson(html, label) {
  return ldJsonBlocks(html).map((raw, i) => {
    try {
      return JSON.parse(raw);
    } catch {
      throw new Error(`${label}: ld+json block #${i + 1} is not valid JSON`);
    }
  });
}

function walkTypes(node, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const n of node) walkTypes(n, acc);
    return acc;
  }
  if (typeof node['@type'] === 'string') acc.push(node['@type']);
  else if (Array.isArray(node['@type'])) for (const t of node['@type']) if (typeof t === 'string') acc.push(t);
  for (const v of Object.values(node)) walkTypes(v, acc);
  return acc;
}

/* ---------- 1. sitemap ---------- */

describe('sitemap', () => {
  const locs = [...readDist('sitemap-0.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

  test('sitemap-0.xml exists and lists at least 100 URLs', () => {
    expect(existsSync(`${DIST}/sitemap-0.xml`)).toBe(true);
    expect(locs.length).toBeGreaterThanOrEqual(100);
  });

  test('every loc is an absolute https://comway.com.ar/ URL', () => {
    for (const loc of locs) expect(loc).toMatch(/^https:\/\/comway\.com\.ar\//);
  });

  test('key routes are present', () => {
    const paths = locs.map((l) => new URL(l).pathname);
    for (const p of ['/reteia/', '/veneia/', '/ar/', '/py/']) expect(paths).toContain(p);
    for (const p of ['/ar/productos/reteia/', '/ar/productos/veneia/', '/py/productos/reteia/', '/py/productos/veneia/']) {
      expect(paths).toContain(p);
    }
  });

  test('non-indexable routes are excluded', () => {
    for (const loc of locs) {
      expect(loc).not.toMatch(/\/portal\//);
      expect(loc).not.toMatch(/\/(gracias|thanks|obrigado|404|500)\/?$/i);
      expect(loc).not.toMatch(/\/(api|admin|vendor)\//i);
      expect(loc).not.toMatch(/l1nk_qr/i);
      expect(loc).not.toMatch(/submit-form\.php/i);
      expect(loc).not.toMatch(/[?&](utm_|ref=)/i);
    }
  });
});

/* ---------- 2. robots.txt ---------- */

describe('robots.txt', () => {
  test('exists, references the sitemap index, and the index exists', () => {
    expect(existsSync(`${DIST}/robots.txt`)).toBe(true);
    const robots = readDist('robots.txt');
    expect(robots).toMatch(/^Sitemap:\s*https:\/\/comway\.com\.ar\/sitemap-index\.xml$/m);
    expect(existsSync(`${DIST}/sitemap-index.xml`)).toBe(true);
  });

  test('/portal/ is disallowed and aligned with the sitemap filter', () => {
    expect(readDist('robots.txt')).toMatch(/Disallow:\s*\/portal\//);
  });
});

/* ---------- 3. verification tags: OFF by default, wired via env vars ---------- */

describe('verification tags', () => {
  const SAMPLED = ['index.html', 'ar/index.html', 'py/index.html', 'reteia/index.html', 'veneia/index.html'];

  test('dist (built without env vars) ships no verification markup', () => {
    for (const rel of SAMPLED) {
      const html = readDist(rel);
      expect(html).not.toContain('google-site-verification');
      expect(html).not.toContain('msvalidate.01');
    }
  });

  test('verification config reads the three PUBLIC_VERIFY_* env vars', () => {
    const src = readFileSync(`${ROOT}src/config/verification.ts`, 'utf8');
    for (const v of ['PUBLIC_VERIFY_GOOGLE', 'PUBLIC_VERIFY_BING', 'PUBLIC_VERIFY_CLOUDFLARE']) {
      expect(src).toContain(v);
    }
  });

  test('VerifyTags is mounted in SeoHead and the 4 product layouts', () => {
    for (const rel of [
      'src/components/SeoHead.astro',
      'src/layouts/ReteiaLayout.astro',
      'src/layouts/ReteiaLayoutEn.astro',
      'src/layouts/VeneiaLayout.astro',
      'src/layouts/VeneiaLayoutEn.astro',
    ]) {
      expect(readFileSync(`${ROOT}${rel}`, 'utf8')).toContain('<VerifyTags />');
    }
  });
});

/* ---------- 4. JSON-LD ---------- */

describe('JSON-LD', () => {
  test('key pages: every ld+json block parses with schema.org context', () => {
    // Root / is a noindex TLD-redirect fallback with zero JSON-LD by design.
    for (const rel of ['ar/index.html', 'py/index.html', 'reteia/index.html', 'veneia/index.html']) {
      const blocks = parseLdJson(readDist(rel), rel);
      expect(blocks.length).toBeGreaterThan(0);
      for (const b of blocks) {
        const ctx = String(b['@context'] ?? '');
        expect(ctx).toContain('schema.org');
      }
    }
  });

  test('/ar/ and /py/ carry Organization + LocalBusiness + WebSite', () => {
    for (const rel of ['ar/index.html', 'py/index.html']) {
      const types = walkTypes(parseLdJson(readDist(rel), rel));
      for (const t of ['Organization', 'LocalBusiness', 'WebSite']) expect(types).toContain(t);
    }
  });

  test('/reteia/ and /veneia/ carry SoftwareApplication', () => {
    for (const rel of ['reteia/index.html', 'veneia/index.html']) {
      const types = walkTypes(parseLdJson(readDist(rel), rel));
      expect(types).toContain('SoftwareApplication');
    }
  });

  test('full dist sweep: no AggregateRating or Review markup anywhere', () => {
    const files = listHtml();
    for (const file of files) {
      const html = readFileSync(file, 'utf8');
      const rel = file.slice(DIST.length);
      for (const block of ldJsonBlocks(html)) {
        expect(block).not.toContain('AggregateRating');
        expect(block).not.toContain('"Review"');
        expect(block).not.toContain('"@type":"Review"');
      }
      void rel;
    }
  });
});

/* ---------- 5. canonical + hreflang ---------- */

describe('canonical + hreflang', () => {
  test('/ar/ and /py/: absolute canonical and a full hreflang cluster', () => {
    for (const rel of ['ar/index.html', 'py/index.html']) {
      const html = readDist(rel);
      expect(html).toMatch(/<link rel="canonical" href="https:\/\/comway\.com\.ar\/(?:ar|py)\/"/);
      const hreflang = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="(https:\/\/comway\.com\.ar[^"]+)"/g)];
      const codes = new Set(hreflang.map((m) => m[1]));
      expect(codes.has('es-AR') || codes.has('es-PY')).toBe(true);
      expect(codes.has('x-default')).toBe(true);
      expect(hreflang.length).toBeGreaterThanOrEqual(4);
    }
  });
});

/* ---------- 6. cookie banner (flag-aware) ---------- */

// Same parse rule as src/config/cookies.ts, fed from .env (tests run env-less).
function cookiesBannerEnabled() {
  let raw = '';
  try {
    const env = readFileSync(`${ROOT}.env`, 'utf8');
    const m = env.match(/^PUBLIC_COOKIES_BANNER_ENABLED\s*=\s*(.+)$/m);
    raw = m ? m[1] : '';
  } catch {
    raw = '';
  }
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

describe('cookie banner', () => {
  test('dist banner markup matches the flag', () => {
    const enabled = cookiesBannerEnabled();
    // Solo las páginas bajo CountryLayout (árboles de país) montan el banner;
    // páginas standalone (404, /portal/, /reteia/, /veneia/, /l1nk_qr/) usan
    // otros layouts sin consentimiento.
    const scopes = enabled
      ? ['ar', 'en', 'zh', 'pt', 'py'].map((d) => join(DIST, d))
      : [DIST];
    for (const scope of scopes) {
      if (!existsSync(scope)) continue;
      for (const file of listHtml(scope)) {
        const html = readFileSync(file, 'utf8');
        if (enabled) expect(html).toContain('cookies-banner');
        else expect(html).not.toContain('cookies-banner');
      }
    }
  });

  test('CountryLayout gates the mount behind COOKIES_BANNER_ENABLED', () => {
    const src = readFileSync(`${ROOT}src/layouts/CountryLayout.astro`, 'utf8');
    expect(src).toContain('{COOKIES_BANNER_ENABLED && <CookiesBanner />}');
    expect(src).toContain("from '../config/cookies'");
  });
});
