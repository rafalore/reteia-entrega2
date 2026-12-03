---
title: NAME
description: indexnow.ts + analytics.ts — IndexNow instant indexing (env-rotatable key, build-time key file), Cloudflare Web Analytics (cookie-less, env-gated), per-page Open Graph images, blog RSS feed, llms-full.txt generator, custom 404. CW-149.
audience: user
tags: [man, pages, seo, indexnow, cloudflare, analytics, open-graph, rss, llms, 404, cw-149]
last_verified: 2026-10-04
status: draft
---
# NAME

site-visibility — CW-149 "maximum visibility" pack for the public Astro
site (www.comway.com.ar): IndexNow instant indexing, Cloudflare Web
Analytics, per-page Open Graph images, blog RSS feed, llms-full.txt, custom
404 page, BreadcrumbList JSON-LD on product landings, real social profiles
in Organization markup. Everything is config/frontmatter/env-driven — no
per-page code.

# SYNOPSIS

```bash
# Optional env vars (default build needs NONE of these)
PUBLIC_INDEXNOW_KEY=your-new-32-char-key        # rotate IndexNow key
PUBLIC_CF_ANALYTICS_TOKEN=cf-web-token          # enable CF Web Analytics beacon

bun run build                                   # writes dist/<key>.txt, dist/blog/rss.xml, …

# Regenerate llms-full.txt after adding/editing a blog post
node scripts/gen-llms-full.mjs

# Verify everything against the built dist/
bun test tests/visibility-cw149.test.js
node scripts/verify-visibility-cw149.mjs
```

# DESCRIPTION

## IndexNow (Bing / Yandex instant indexing)

IndexNow (https://www.indexnow.org) lets the site notify search engines the
moment a URL is published or updated, instead of waiting for the next crawl.
Bing/Yandex verify ownership by fetching a public text file at the host
root: `https://comway.com.ar/<key>.txt` (content = the key).

- `src/config/indexnow.ts` holds `DEFAULT_INDEXNOW_KEY` — the key the owner
  already registered and submitted in Bing Webmaster Tools (pre-CW-149).
  Keeping it as the default changes nothing live; it only makes the key
  **rotatable**.
- `astro.config.mjs` writes `dist/<key>.txt` at build end (`astro:build:done`
  hook). The old static `public/<key>.txt` was removed — do NOT re-add one,
  it would shadow the generated file.
- Override at build time with `PUBLIC_INDEXNOW_KEY` (8–128 alphanumeric
  chars; invalid values fall back to the default with a warning).

**Rotating the key (owner walkthrough, no code):**

1. Generate a new random key, e.g. `openssl rand -hex 32`.
2. Build with `PUBLIC_INDEXNOW_KEY=<new-key> bun run build` and deploy —
   `https://comway.com.ar/<new-key>.txt` must answer with the key.
3. In Bing Webmaster Tools → your site → IndexNow, submit the new key
   (or re-run the submission from SEO_ACTION_PLAN.md). The old key stops
   being accepted once you stop serving it.

## Cloudflare Web Analytics (cookie-less)

Complement to GA4: measures traffic even for visitors who decline the
analytics consent (no cookies, no cross-site tracking).

- `src/config/analytics.ts` reads `PUBLIC_CF_ANALYTICS_TOKEN`.
- `src/components/CloudflareAnalytics.astro` renders the deferred beacon
  (`static.cloudflareinsights.com/beacon.min.js`) **only when the token is
  set**. Default build ships ZERO beacon markup.
- Mounted in `SeoHead.astro` (every CountryLayout page) and the 4 product
  layouts (Reteia/Veneia × ES/EN).
- CSP already allows the beacon in `public/.htaccess` (script-src
  `static.cloudflareinsights.com`, connect-src `cloudflareinsights.com`).

**Getting the token (owner walkthrough):** Cloudflare dashboard → select
the comway.com.ar zone → **Analytics & Logs → Web Analytics** → "Add a
site" (if absent) → copy the **site token** (hex string). Build with
`PUBLIC_CF_ANALYTICS_TOKEN=<token> bun run build`, deploy, and the
dashboard starts receiving data (cookie-less, so no consent banner needed).

## Open Graph per page

`CountryLayout` now accepts `ogImage` / `ogImageAlt` props (passed to
SeoHead). Section pages use dedicated 1200×630 JPEGs generated from the
approved brand masters (see FASE-2 notes in BACKLOG CW-149):

| Page (AR + PY) | OG image |
| --- | --- |
| `/servicios/empresas/` | `/og/empresas.jpg` |
| `/servicios/hogar/` | `/og/hogar.jpg` |
| `/servicios/telco/` | `/og/telco.jpg` |
| `/ia/` | `/og/ia.jpg` |
| `/nosotros/` | `/og/nosotros.jpg` |
| blog posts | the post `heroImage` |
| everything else | `/og/default.png` (site default) |

`og:image:type` now follows the file extension (jpeg/webp/png). To add an
OG image for a new section: export a 1200×630 JPG from the approved
masters in `~/grafica/`, drop it in `public/og/`, pass `ogImage="/og/x.jpg"`
from the page's CountryLayout call. Nothing else to touch.

## Blog RSS feed

`src/pages/blog/rss.xml.ts` (static endpoint) emits RSS 2.0 with every
published post, sorted by `pubDate` desc, absolute links to
`/ar/blog/<slug>/`. Before CW-149 the `<link rel="alternate">` in SeoHead
pointed to `/blog/rss.xml` which **404'd** — now it resolves. The feed is
auto-generated at build; no manual step. It is excluded from the sitemap
(added to the astro.config filter).

## llms.txt / llms-full.txt

`public/llms.txt` already existed (AI-crawler briefing). CW-149 adds:

- `scripts/gen-llms-full.mjs` — generates `public/llms-full.txt` =
  llms.txt + one entry per published blog post (title, URL, dates, author,
  category, tags, hero, description). **Re-run after adding/editing a
  post** and commit the regenerated file.
- Stale social handles in llms.txt (`linkedin.com/company/comway`,
  `instagram.com/comway.ok`) corrected to the real published profiles
  (`comway-s-r-l`, `comwaylatam`).

## Custom 404

`src/pages/404.astro` — self-contained branded page (no layouts/JS),
links to AR/PY homes, blog and contact. `public/.htaccess` wires
`ErrorDocument 404 /404.html`. Apache serves it for any unmatched URL.

## JSON-LD additions

- `src/components/seo/ProductBreadcrumbs.astro` — standalone
  BreadcrumbList built from `Astro.url.pathname`, mounted in the 4 product
  layouts (Reteia/Veneia × ES/EN) which previously had no breadcrumbs.
- `sameAs` in Organization (CountryStructuredData.astro) and LocalBusiness
  (SchemaSuite.astro) now point to the **real published profiles**
  (linkedin.com/company/comway-s-r-l, instagram.com/comwaylatam,
  wa.me/5493876050860) — previously they referenced old handles.

# FILES

- Config: `src/config/indexnow.ts`, `src/config/analytics.ts`
- Components: `src/components/CloudflareAnalytics.astro`,
  `src/components/seo/ProductBreadcrumbs.astro`, `src/pages/404.astro`,
  `src/pages/blog/rss.xml.ts`
- Layouts: `CountryLayout.astro` (ogImage props), the 4 product layouts
  (breadcrumbs + CF analytics mounts)
- Generator: `scripts/gen-llms-full.mjs`
- Verification: `tests/visibility-cw149.test.js`,
  `scripts/verify-visibility-cw149.mjs`
- Key file: generated into `dist/` by `astro.config.mjs` (NOT in `public/`)

# SEE ALSO

- [site-seo-verification.md](site-seo-verification.md) — ownership verification tags + cookie banner flag (CW-148)
- [ads-conversions.md](ads-conversions.md) — Google Ads conversion tracking on the site (CW-148)
