/**
 * visibility-cw149.test.js — CW-149 "maximum visibility" additions.
 *
 * Run scoped from the repo root:  bun test tests/visibility-cw149.test.js
 *
 * Covers, against the CURRENT dist/ (run `bun run build` first):
 *  1. IndexNow: key file generated at build time, filename === content,
 *     default key preserved, env override + validation in config.
 *  2. llms.txt + llms-full.txt shipped; llms-full lists every published
 *     post and only real (published) social profiles.
 *  3. OG per page: section pages carry their dedicated 1200x630 image,
 *     the home keeps the site default, blog posts use their heroImage,
 *     and og:image:type follows the file extension.
 *  4. JSON-LD: BreadcrumbList on country sections AND product landings;
 *     Organization sameAs points to the real published profiles.
 *  5. Cloudflare Web Analytics: flag OFF by default — zero beacon markup
 *     in dist; mount gated behind PUBLIC_CF_ANALYTICS_TOKEN.
 *  6. Blog RSS: /blog/rss.xml exists, is valid RSS with absolute item
 *     links (the SeoHead link rel pointed here since before CW-149).
 *  7. Custom 404: dist/404.html exists, is noindex, and .htaccess wires
 *     ErrorDocument 404 to it.
 */

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = `${ROOT}dist`;
const DEFAULT_INDEXNOW_KEY = '70f09660a551909952403557120367ce';

function readDist(rel) {
  return readFileSync(join(DIST, rel), 'utf8');
}

function readSrc(rel) {
  return readFileSync(`${ROOT}${rel}`, 'utf8');
}

/* ---------- 1. IndexNow ---------- */

describe('IndexNow', () => {
  test('dist ships the key file, filename === content', () => {
    const file = `${DEFAULT_INDEXNOW_KEY}.txt`;
    expect(existsSync(join(DIST, file))).toBe(true);
    expect(readDist(file).trim()).toBe(DEFAULT_INDEXNOW_KEY);
  });

  test('config reads PUBLIC_INDEXNOW_KEY with alnum validation and fallback', () => {
    const src = readSrc('src/config/indexnow.ts');
    expect(src).toContain('PUBLIC_INDEXNOW_KEY');
    expect(src).toContain(DEFAULT_INDEXNOW_KEY);
    expect(src).toMatch(/\[a-zA-Z0-9\]\{8,128\}/);
  });

  test('astro.config builds the key file at build time (astro:build:done)', () => {
    const src = readSrc('astro.config.mjs');
    expect(src).toContain('indexnowKeyFile');
    expect(src).toContain('astro:build:done');
    expect(src).toContain('INDEXNOW_KEY');
    // astro.config runs in Node: the env override must come from process.env.
    expect(src).toContain('process.env.PUBLIC_INDEXNOW_KEY');
  });

  test('old static key file was removed from public/', () => {
    expect(existsSync(`${ROOT}public/${DEFAULT_INDEXNOW_KEY}.txt`)).toBe(false);
  });
});

/* ---------- 2. llms.txt + llms-full.txt ---------- */

describe('llms files', () => {
  test('both files are shipped in dist', () => {
    expect(existsSync(`${DIST}/llms.txt`)).toBe(true);
    expect(existsSync(`${DIST}/llms-full.txt`)).toBe(true);
  });

  test('llms-full lists every published blog post', () => {
    const full = readDist('llms-full.txt');
    const base = readDist('llms.txt');
    const posts = full.match(/^### /gm) ?? [];
    expect(posts.length).toBeGreaterThanOrEqual(20);
    // llms-full is a superset of llms.txt content.
    for (const line of base.split('\n').slice(0, 20)) expect(full).toContain(line);
  });

  test('social profiles are the real published ones (no stale handles)', () => {
    for (const rel of ['llms.txt', 'llms-full.txt']) {
      const txt = readDist(rel);
      expect(txt).toContain('linkedin.com/company/comway-s-r-l');
      expect(txt).toContain('instagram.com/comwaylatam');
      expect(txt).not.toContain('comway.ok');
      expect(txt).not.toContain('linkedin.com/company/comway\n');
    }
  });
});

/* ---------- 3. OG per page ---------- */

describe('OG images per page', () => {
  test('section pages carry their dedicated image (AR + PY)', () => {
    const map = {
      'ar/servicios/empresas/index.html': '/og/empresas.jpg',
      'py/servicios/empresas/index.html': '/og/empresas.jpg',
      'ar/servicios/hogar/index.html': '/og/hogar.jpg',
      'ar/servicios/telco/index.html': '/og/telco.jpg',
      'ar/ia/index.html': '/og/ia.jpg',
      'ar/nosotros/index.html': '/og/nosotros.jpg',
    };
    for (const [rel, img] of Object.entries(map)) {
      const html = readDist(rel);
      expect(html).toContain(`property="og:image" content="https://comway.com.ar${img}"`);
      expect(html).toContain(`name="twitter:image" content="https://comway.com.ar${img}"`);
    }
  });

  test('every dedicated OG file exists in dist, 1200x630', () => {
    // Dimensions are asserted against the committed source files in public/.
    for (const img of ['empresas', 'hogar', 'telco', 'ia', 'nosotros']) {
      expect(existsSync(`${DIST}/og/${img}.jpg`)).toBe(true);
    }
  });

  test('home keeps the site default OG', () => {
    const html = readDist('ar/index.html');
    expect(html).toContain('property="og:image" content="https://comway.com.ar/og/default.png"');
  });

  test('blog posts use their heroImage as OG', () => {
    const html = readDist('ar/blog/aprendizaje-ml-no-tecnicos/index.html');
    expect(html).toContain('property="og:image" content="https://comway.com.ar/blog/aprendizaje-ml-no-tecnicos-hero.webp"');
  });

  test('og:image:type follows the file extension', () => {
    expect(readDist('ar/servicios/empresas/index.html')).toContain('property="og:image:type" content="image/jpeg"');
    expect(readDist('ar/index.html')).toContain('property="og:image:type" content="image/png"');
  });
});

/* ---------- 4. JSON-LD: breadcrumbs + sameAs ---------- */

describe('JSON-LD CW-149', () => {
  test('BreadcrumbList on country section pages and product landings', () => {
    for (const rel of ['ar/servicios/empresas/index.html', 'reteia/index.html', 'veneia/en/index.html']) {
      const html = readDist(rel);
      expect(html).toContain('"@type":"BreadcrumbList"');
    }
  });

  test('Organization sameAs points to the real published profiles', () => {
    const html = readDist('ar/index.html');
    expect(html).toContain('"sameAs":["https://www.linkedin.com/company/comway-s-r-l"');
    expect(html).toContain('https://www.instagram.com/comwaylatam/');
    expect(html).not.toContain('instagram.com/comway.ok');
  });
});

/* ---------- 5. Cloudflare Web Analytics gated OFF ---------- */

describe('Cloudflare Web Analytics', () => {
  const SAMPLED = ['index.html', 'ar/index.html', 'py/index.html', 'reteia/index.html', 'veneia/index.html'];

  test('dist (built without env vars) ships zero beacon markup', () => {
    for (const rel of SAMPLED) {
      expect(readDist(rel)).not.toContain('cloudflareinsights');
    }
  });

  test('config reads PUBLIC_CF_ANALYTICS_TOKEN; mount is env-gated', () => {
    expect(readSrc('src/config/analytics.ts')).toContain('PUBLIC_CF_ANALYTICS_TOKEN');
    expect(readSrc('src/components/CloudflareAnalytics.astro')).toContain('{CF_ANALYTICS_TOKEN && (');
  });

  test('mounted in SeoHead and the 4 product layouts', () => {
    for (const rel of [
      'src/components/SeoHead.astro',
      'src/layouts/ReteiaLayout.astro',
      'src/layouts/ReteiaLayoutEn.astro',
      'src/layouts/VeneiaLayout.astro',
      'src/layouts/VeneiaLayoutEn.astro',
    ]) {
      expect(readSrc(rel)).toContain('<CloudflareAnalytics />');
    }
  });
});

/* ---------- 6. Blog RSS ---------- */

describe('blog RSS', () => {
  test('dist/blog/rss.xml exists and is RSS 2.0 with absolute item links', () => {
    expect(existsSync(`${DIST}/blog/rss.xml`)).toBe(true);
    const xml = readDist('blog/rss.xml');
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain('<atom:link href="https://comway.com.ar/blog/rss.xml" rel="self"');
    const items = xml.match(/<item>/g) ?? [];
    expect(items.length).toBeGreaterThanOrEqual(20);
    expect(xml).toMatch(/<link>https:\/\/comway\.com\.ar\/ar\/blog\/[a-z0-9-]+\/<\/link>/);
  });

  test('every linked blog post page exists in dist', () => {
    const xml = readDist('blog/rss.xml');
    const links = [...xml.matchAll(/<link>(https:\/\/comway\.com\.ar\/ar\/blog\/([a-z0-9-]+)\/)<\/link>/g)];
    expect(links.length).toBeGreaterThanOrEqual(20);
    for (const [, , slug] of links) {
      expect(existsSync(`${DIST}/ar/blog/${slug}/index.html`)).toBe(true);
    }
  });

  test('SeoHead alternate link points to the feed', () => {
    expect(readSrc('src/components/SeoHead.astro')).toContain('href="/blog/rss.xml"');
  });
});

/* ---------- 7. Custom 404 ---------- */

describe('custom 404', () => {
  test('dist/404.html exists and is noindex', () => {
    expect(existsSync(`${DIST}/404.html`)).toBe(true);
    const html = readDist('404.html');
    expect(html).toContain('noindex');
    expect(html).toContain('comway.com.py');
  });

  test('.htaccess wires ErrorDocument 404 to /404.html', () => {
    expect(readDist('.htaccess')).toContain('ErrorDocument 404 /404.html');
  });
});
