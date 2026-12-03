---
title: NAME
description: Google Ads conversion tracking readiness for comway.com.ar (CW-148) — thank-you page URLs per country/language, mailto demo CTAs, lead-capture endpoint, GA4/cookie-banner interlock.
audience: user
tags: [man, pages, ads, conversions, google-ads, gtag, cw-148]
last_verified: 2026-10-04
status: draft
---
# NAME

ads-conversions.md — Google Ads conversion-tracking readiness for the public
site (CW-148). Where conversions fire, which URLs to register in Google Ads,
and what to enable before spending a cent on ads.

# SYNOPSIS

Conversion point (primary): the contact form. It redirects to a thank-you
page per country and language — that URL is the conversion URL to register in
Google Ads ("Conversion → Página" or a gtag event on that page view).

# DESCRIPTION

**Primary conversion: contact form.** `src/components/ContactForm.astro`
POSTs to `/submit-form.php` (PHPMailer + Turnstile) and on success redirects
to the thank-you page of the form's language (`lang` hidden field). The
redirect is root-relative — correct because in production each domain serves
its country subtree at root (`.htaccess`: `comway.com.ar` serves `/ar/*`,
`comway.com.py` serves `/py/*`):

| Domain (serves) | es | en | zh | pt |
| --- | --- | --- | --- | --- |
| `comway.com.ar` (= `/ar/*`) | `/gracias/` | `/en/thanks/` | `/zh/thanks/` | `/pt/obrigado/` |
| `comway.com.py` (= `/py/*`) | `/gracias/` | `/en/thanks/` | `/zh/thanks/` | `/pt/obrigado/` |

(In the repo/dist the pages live at `src/pages/{ar,py}/{gracias,…}.astro`;
the URLs above are what each domain actually serves.) All thank-you pages
are `noindex` and excluded from the sitemap — they exist only as conversion
beacons. In Google Ads create ONE conversion action of type "Página" and
register each URL above per domain (Google Ads accepts a list), or fire a
`gtag('event', 'conversion', …)` snippet on those pages when the gtag
snippet ships (see below — it does not ship yet).

**Secondary: product demo CTAs are mailto.** Reteia/Veneia CTAs are
`mailto:info@comway.com.ar?subject=Reteia demo request` — leaving the site
as a `mailto:` click is NOT trackable as a page-view conversion. Options, in
order of preference:

1. Track the click as a Google Ads click conversion (event snippet on the
   CTA button, `send_to` your conversion ID) — no page needed.
2. Route demos through the contact form (add "Quiero una demo" as a
   `motivo`) so they land on the thank-you page like regular leads.

**Lead capture into the CRM (CW-81).** When `PUBLIC_LEAD_CAPTURE_URL` points
at the panel's public endpoint (`https://<host-panel>/api/v1/leads/capture`),
the same contact form ALSO posts the lead to the panel's CRM sync queue, so
ad-driven leads reach the CRM without extra wiring. See
`panel/docs/guides/CRM_GENERICO_MCP.md`. The PHP mail flow keeps working as
fallback.

**Prerequisite: nothing tracking ships by default.** As of CW-148 the site
carries no gtag/GTM snippet at all, and the cookie banner is OFF
(`PUBLIC_COOKIES_BANNER_ENABLED`, see site-seo-verification.md). Before
running ads:

1. Get a GA4 measurement ID (`G-XXXXXXXXXX`) → `PUBLIC_GA_ID`.
2. Enable the banner (`PUBLIC_COOKIES_BANNER_ENABLED=1`) — it lazy-loads
   gtag only after consent (Consent Mode v2, `anonymize_ip`). Argentina's
   Ley 25.326 does not force this for first-party data, but ad pixels are
   third-party → consent first.
3. Then add the Google Ads conversion snippet (gtag `config` with the ads
   ID, or GTM). Until then, URL-based conversion counting in Google Ads
   works with zero site changes.

# FILES

- Form: `src/components/ContactForm.astro` (redirect logic ~line 182)
- Thank-you pages: `src/pages/{ar,py}/{gracias,en/thanks,zh/thanks,pt/obrigado}.astro`
- Exclusions: `astro.config.mjs` (sitemap filter), `public/robots.txt`
- CRM endpoint: `PUBLIC_LEAD_CAPTURE_URL` (see `.env.example`)

# SEE ALSO

- [site-seo-verification.md](site-seo-verification.md) — verification tags + cookie banner flag (CW-148)
- [assistant-lead-capture.md](assistant-lead-capture.md) — assistant chat leads (separate funnel)
