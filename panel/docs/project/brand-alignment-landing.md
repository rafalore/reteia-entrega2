---
title: Brand Alignment Note — Reteia Landing → Admin Panel Tokens
description: Task 0.3a (Design System Overhaul). Source of truth: the public Reteia landing (/reteia/), built from this repo (Astro, Tailwind v4). All values below are…
audience: internal
tags: [project, brand, alignment, landing, note, reteia]
last_verified: 2026-09-04
status: draft
---
# Brand Alignment Note — Reteia Landing → Admin Panel Tokens

Task 0.3a (Design System Overhaul). Source of truth: the public Reteia landing
(`/reteia/`), built from this repo (Astro, Tailwind v4). All values below are
extracted from the local source, not from the live site.

## 1. Brand colors

Dark SaaS aesthetic. Base is slate-900/950; accents are electric blue + AI violet.

| Token candidate | Value | Role / where found |
|---|---|---|
| `--color-bg-body` | `#0F172A` | Page background — `ReteiaLayout.astro:303` (`.rt-body`), `theme-color` meta `:64` |
| `--color-bg-deepest` | `#020617` | Footer (`ReteiaLayout.astro:491`), drawer gradient end `:457` |
| `--color-surface` | `rgba(248,250,252,0.04)` | Card fill — `.rt-card` `ReteiaLayout.astro:374`; glass variant `0.06` `:597` |
| `--color-border-subtle` | `rgba(255,255,255,0.08)` | Card border `:375`; header/footer dividers `border-white/10` |
| `--color-text-primary` | `#F8FAFC` | Body text — `.rt-body` `ReteiaLayout.astro:304` |
| `--color-text-secondary` | `#CBD5E1` | Drawer links `:476` |
| `--color-text-muted` | `#94A3B8` / `#64748B` | Nav/trigger (`#94A3B8` `:317`), fine print `text-slate-500` |
| `--color-accent-primary` | `#2563EB` (blue-600) | Electric blue. Primary button gradient start `:327`, orbs `:587`, focus ring `reteia-base.css:28`, radial bg `:306` |
| `--color-accent-primary-hover` | `#1D4ED8` (blue-700) | Primary button hover gradient start `:337` |
| `--color-accent-secondary` | `#7C3AED` (violet-600) | AI violet. Primary button gradient end `:327`, orbs `:588`, radial bg `:307` |
| `--color-accent-secondary-hover` | `#6D28D9` (violet-700) | Hover gradient end `:337` |
| `--color-accent-cta` | `#F59E0B` (amber-500) | CTA/highlight accent. `.rt-btn-cta` gradient start `#F59E0B→#D97706` `:357`, orbs `:589`, "popular" pricing ring `:643`, beta chip `reteia.astro:341` |
| `--color-accent-cta-hover` | `#FBBF24` / `#B45309` | CTA hover gradient `:367` |
| `--color-info` | `#60A5FA` (blue-400) | Link hover in drawer `:488`, typewriter cursor `:624`, gradient title stops `#93C5FD`/`#C4B5FD` `:497` |

**Verification of the two queried hexes:** `#2563EB` and `#7C3AED` both appear,
confirmed — they are the two ends of the primary-action gradient
(`.rt-btn-primary`, `ReteiaLayout.astro:327`), the ambient orb fills
(`:587-588`) and the card hover glow (`:396-399`). Roles: `#2563EB` = primary
brand/action blue; `#7C3AED` = secondary "AI" violet. Amber `#F59E0B` is the
third, reserved for the single high-intent CTA ("Reservar una demostración
gratis") and "popular"/beta highlights.

## 2. Typography

- **Headings:** `"Montserrat Variable", "Montserrat", system-ui, sans-serif`,
  weight 700, `letter-spacing: -0.01em`; h1/h2 additionally `text-wrap: balance`
  — `src/styles/reteia-base.css:6,17-21`.
- **Body:** `"Inter Variable", "Inter", system-ui, sans-serif` — `reteia-base.css:7,11`.
- **Loaded via:** `@fontsource-variable/montserrat` and `@fontsource-variable/inter`
  (`^5.2.8`, `package.json:21-22`), imported in `reteia-base.css:2-3`. Both are
  variable fonts, so the full weight range is available (landing uses 400/500/600/700).
- **Usage:** Montserrat only for h1–h6 (`reteia-base.css:17`); everything else
  (nav, buttons, body, chips) is Inter. Weights in practice: 400 body, 500 nav,
  600 buttons/labels, 700 headings/CTA.

## 3. Border-radius

- Buttons: **8px** — `.rt-btn-primary`/`.rt-btn-secondary`/`.rt-btn-cta`
  `border-radius: 8px` (`ReteiaLayout.astro:330,346,360`). Hero CTA overrides
  with `rounded-xl` (12px) utility on the element (`reteia.astro:364,370`).
- Cards: **16px** — `.rt-card { border-radius: 16px }` (`ReteiaLayout.astro:376`);
  feature cards use `rounded-2xl` (16px) utility (`reteia.astro:881`).
- Chips/badges: **full / 9999px** — `rounded-full` (`reteia.astro:341,346,481`).
- Icon tiles: **12px** — `rounded-xl` (`reteia.astro:884`).
- Focus ring: 4px offset radius (`reteia-base.css:30`).
- The landing has **no text inputs** (CTAs are `mailto:` links), so there is no
  input radius precedent; 8px (matching buttons) is the consistent choice.

## 4. Shadows

Soft, colored-glow diffuse shadows — never hard black offsets:

- Primary button: `0 0 24px -6px rgba(37,99,235,0.45)`, hover
  `0 10px 30px -6px rgba(37,99,235,0.55)` + `translateY(-1px)` (`ReteiaLayout.astro:334,339`).
- CTA button: `0 0 28px -6px rgba(245,158,11,0.55)`, hover
  `0 12px 32px -6px rgba(245,158,11,0.65)` + `translateY(-2px)` (`:364,369`).
- Card hover: layered ring + glow + deep diffuse —
  `0 0 0 1px rgba(37,99,235,0.25), 0 0 40px -8px rgba(37,99,235,0.35), 0 20px 60px -24px rgba(0,0,0,0.6)`
  + `translateY(-4px)` (`:397-401`). Resting cards have no shadow.
- Drawer panel: `-10px 0 40px rgba(0,0,0,0.55)` (`:459`).

Pattern: shadows are always expressed as `0 <y> <blur> -<spread> rgba(accent, 0.35–0.65)`.

## 5. Illustration / icon style

- **Feature icons:** inline SVG line icons (Heroicons outline set — 24×24
  viewBox, `fill="none" stroke="currentColor" stroke-width="2"`, rounded caps),
  rendered at h-6/w-6 (24px, 28px on desktop) inside a 48–56px gradient-tinted
  rounded square (`reteia.astro:885-924`). No filled/duotone icons.
- **Section diagrams:** hand-built flat SVG scenes on slate-800 (`#1E293B`)
  shapes with 2px strokes in the brand palette (`#60A5FA`, `#A78BFA`, `#F59E0B`,
  `#34D399`, `#CBD5E1`) — `reteia.astro:589-624, 747-824`.
- **Social icons:** `simple-icons` brand glyphs (single-color fill, recolored
  programmatically) — `reteia.astro:6-17,261-265`.
- **Palette rule:** icons take brand colors (blue/violet/amber/emerald) on dark
  slate surfaces; the hero product mockup is a pure-CSS fake dashboard in
  `white/5` panels (`reteia.astro:399-470`). No photographic illustration, no
  3D, no pastel gradients.

## 6. Voice (microcopy register)

Argentine voseo, direct benefit-led, low-hype but confident. Real strings:

- H1: **"Publicá más contenido, gastá menos y mantené el control"**
  (`reteia.astro:356`)
- Primary CTA: **"Reservar una demostración gratis"** (`:366`); nav CTA
  "Reservar demo" (`ReteiaLayout.astro:113`)
- Secondary CTA: **"Ver cómo funciona"** (`:371`)
- Reassurance line: "Sin tarjeta de crédito · Configuración en 30 min ·
  Garantía de 30 días" (`:374`); chip: "Beta cerrada · Cupos limitados" (`:343`)
- FAQ/pricing register: "Vos elegís.", "Vos controlás los costos de IA" —
  second person singular voseo, short punchy claims.

## Recommendation — token values for the admin panel

Adopt these as the panel design tokens (landing = source of truth):

- Colors: `--bg: #0F172A`; `--bg-deep: #020617`; `--surface: rgba(248,250,252,0.04)`;
  `--surface-glass: rgba(248,250,252,0.06)`; `--border: rgba(255,255,255,0.08)`;
  `--text: #F8FAFC`; `--text-2: #CBD5E1`; `--text-3: #94A3B8`;
  `--accent: #2563EB`; `--accent-hover: #1D4ED8`; `--accent-2: #7C3AED`;
  `--accent-2-hover: #6D28D9`; `--cta: #F59E0B`; `--info: #60A5FA`.
  Primary action gradient: `linear-gradient(135deg, #2563EB 0%, #7C3AED 100%)`.
- Typography: headings `"Montserrat Variable", Montserrat, system-ui, sans-serif`
  700 / `-0.01em`; body `"Inter Variable", Inter, system-ui, sans-serif` 400;
  weights 500/600 for UI chrome.
- Radius: buttons/inputs `8px`; cards `16px`; icon tiles `12px`; chips/badges `9999px`.
- Shadows: `0 0 24px -6px rgba(37,99,235,0.45)` (accent glow at rest),
  `0 10px 30px -6px rgba(37,99,235,0.55)` (hover); card hover adds
  `0 0 40px -8px rgba(37,99,235,0.35), 0 20px 60px -24px rgba(0,0,0,0.6)`.
- Icons: Heroicons-style outline SVG (stroke 2, round caps), single-color
  brand-tinted on dark slate; no filled icon sets.
- Voice: ES (voseo argentino), benefit-first CTAs ("Reservar una demostración
  gratis"), reassurance microcopy with "·" separators.

## Sources

- `src/layouts/ReteiaLayout.astro` — base palette, buttons, cards, shadows, radii, animations
- `src/styles/reteia-base.css` — font stacks, heading rules, focus ring
- `src/pages/reteia.astro` — hero copy, CTAs, icon style, chips, section diagrams
- `src/pages/reteia/en.astro` — EN mirror (same design values)
- `package.json` — `@fontsource-variable/inter` / `@fontsource-variable/montserrat` ^5.2.8
