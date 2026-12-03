---
title: NAME
description: verification.ts — Site ownership verification (Google Search Console / Bing Webmaster Tools / Cloudflare) via build-time env vars, no code changes; cookies.ts — cookie-consent banner flag (default OFF, Ley 25.326).
audience: user
tags: [man, pages, seo, verification, google, bing, cloudflare, cookies, cw-148]
last_verified: 2026-10-04
status: draft
---
# NAME

verification.ts — Site ownership verification tags (Google / Bing /
Cloudflare) rendered from build-time env vars, plus cookies.ts — the
cookie-consent banner build-time flag. CW-148. Zero code changes needed to
verify the site: you set env vars, rebuild, deploy.

# SYNOPSIS

```bash
# 1. Put the tokens in .env (or export them) — NEVER commit real values
PUBLIC_VERIFY_GOOGLE=google-token-here
PUBLIC_VERIFY_BING=bing-token-here
PUBLIC_VERIFY_CLOUDFLARE="cf-verify-token-here"   # "name=content" pair

# 2. Rebuild + deploy — scripts/deploy.sh inherits the environment
bun run build
```

# DESCRIPTION

**What it does.** `<VerifyTags />` (src/components/VerifyTags.astro) renders
one `<meta>` tag per env var, mounted in `SeoHead.astro` (every CountryLayout
page: `/ar/*`, `/py/*`) and in the 4 product layouts (Reteia/Veneia, both
languages). One env-var set covers the whole public site.

| Env var | Renders |
| --- | --- |
| `PUBLIC_VERIFY_GOOGLE` | `<meta name="google-site-verification" content="…">` |
| `PUBLIC_VERIFY_BING` | `<meta name="msvalidate.01" content="…">` |
| `PUBLIC_VERIFY_CLOUDFLARE` | `<meta name="NAME" content="VALUE">` from `"NAME=VALUE"` |

All values are trimmed; empty/unset renders nothing. The default build ships
ZERO verification markup — verified by tests/seo-site.test.js.

**Where to get each token (owner walkthrough, no code):**

- **Google Search Console** — https://search.google.com/search-console →
  "Añadir propiedad" → type `comway.com.ar` → method **"Etiqueta HTML"**.
  Copy only the `content="…"` value (the long random string), put it in
  `PUBLIC_VERIFY_GOOGLE`. After deploy, click *Verificar* in Search Console.
  Do the same for `comway.com.py` (one property per domain).
- **Bing Webmaster Tools** — https://www.bing.com/webmasters → add site →
  method **"Meta tag"** (`<meta name="msvalidate.01" …>`). Copy the content
  value into `PUBLIC_VERIFY_BING`. Bing also imports from Google Search
  Console, so this is a fallback.
- **Cloudflare** — the canonical domain-verification method is a **DNS TXT
  record** (SSL/TLS → Edge Certificates → "Order Advanced Certificate" flow,
  or the zone setup wizard). No code, no env var, no deploy: add the TXT at
  the DNS provider and Cloudflare verifies it. If a product still asks for an
  HTML meta tag, it ships as a `name=content` pair — paste it whole into
  `PUBLIC_VERIFY_CLOUDFLARE`, e.g. `PUBLIC_VERIFY_CLOUDFLARE="cf-verify=abc123"`.
  A value without `=` is ignored with a build-time warning.

**How to deploy.** `scripts/deploy.sh` inherits the shell environment, so
export the vars (or keep them in `.env`, which Astro loads at build time)
before running it. `.env` lives one level above `public_html/` in production
and is git-ignored — **never commit tokens**. They are not secrets (they end
up in public HTML), but they are owner credentials.

**Cookie banner.** `cookies.ts` exports `COOKIES_BANNER_ENABLED`, read from
`PUBLIC_COOKIES_BANNER_ENABLED` (`1|true|yes|on`, default **OFF**). OFF =
zero banner markup, zero consent JS in the page. Argentina's Ley 25.326 does
NOT require an opt-in banner for first-party / strictly-necessary cookies, so
the site ships without one. Turn it ON when analytics or marketing pixels are
added: the banner wires GA4 Consent Mode v2 and reads `PUBLIC_GA_ID`
(GA4 measurement ID, `G-XXXXXXXXXX`).

# FILES

- Source: `src/config/verification.ts`, `src/config/cookies.ts`
- Component: `src/components/VerifyTags.astro`
- Mounts: `src/components/SeoHead.astro`, `src/layouts/{ReteiaLayout,ReteiaLayoutEn,VeneiaLayout,VeneiaLayoutEn}.astro`, `src/layouts/CountryLayout.astro` (banner gate)
- Contract: `tests/seo-site.test.js`
- Placeholders: `.env.example`

# SEE ALSO

- [ads-conversions.md](ads-conversions.md) — Google Ads conversion tracking on the site (CW-148)
- [assistant-lead-capture.md](assistant-lead-capture.md) — lead capture from the AI-First assistant
- [search-verification.md](search-verification.md) — panel-side DNS/verification skeleton
