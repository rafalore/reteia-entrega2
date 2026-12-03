---
title: SKILL — Design System (Mandatory For All Panel UI Work)
description: The panel must feel friendly, guided, and forgiving for NON-technical people (community managers, agency owners). Elite SaaS polish is the quality bar; the…
audience: internal
tags: [project, skill, design, system, mandatory, all]
last_verified: 2026-09-23
status: verified
---
> [!INFO]
> Mandatory reading before ANY UI/styling work in the Reteia panel. Applies to all views sharing `panel/src/views.ts`. **Fases 0-3 del overhaul EJECUTADAS 2026-09-04 (tokens live-first, componentes, microcopy); pendiente: 🧑‍🤝‍🧑 validación con tester no técnico y seguimientos post-F3 en [`BACKLOG-design-system.md`](./BACKLOG-design-system.md).** Linked from [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md). Brand values: [`brand-alignment-landing.md`](./brand-alignment-landing.md).

# SKILL — Design System (mandatory for all panel UI work)

## North Star (non-negotiable)

The panel must feel **friendly, guided, and forgiving for NON-technical people** (community managers, agency owners). Elite SaaS polish is the quality bar; the experience must be as guided as Notion/Duolingo. Every feature ships with contextual help, plain-language Spanish (tuteo) labels, error prevention, and undo where feasible. A dummy must never hit a dead end.

## Architecture (Fase 1, done)

- **Single source of truth:** `panel/public/css/design-tokens.css`. Light values live in `:root`; dark elevated surfaces in `[data-theme="dark"]`. NEVER hardcode colors/radius/spacing in views — always `var(--token)`.
- **Theme system:** light-first architecture. Toggle script uses localStorage key `panel-theme` + `data-theme` attribute + `prefers-color-scheme`. Base (no/system-light) renders LIGHT. Dark surfaces are slate glassmorphism (base `#0F172A`), never flat black.
- **Serving order:** `/css/design-tokens.css` is linked FIRST in head (route in `src/index.ts` next to `accessibility.css`), then `accessibility.css`, then inline `<style>` blocks in views.ts (layout vars only in inline `:root`).
- **Server-rendered Hono:** no React/Vue/Tailwind. All admin UI is inline HTML+CSS in `panel/src/views.ts` (~26.7k lines) — keep diffs minimal and scoped.

## SgChat contract tokens (`--ds-*`, FROZEN@1.0.0)

SgChat dropped its canonical design-token CSS (custom properties `--ds-*`) at `/mnt/mail/shared/reteia-delivery/ds.css`. That file is the **canonical source of token NAMES** for the pair: the contract is token parity (same semantic roles), frozen at version `1.0.0`. Any component (panel-side or a SgChat surface embedded in the panel) can use `--ds-*` and gets the correct value, because the panel serves the full `--ds-*` vocabulary from `public/css/design-tokens.css`.

**How parity is implemented (aliases, not renames):** every `--ds-*` whose role has a panel equivalent is defined as an alias that reads the panel token (`--ds-bg: var(--bg)` …), so both vocabularies resolve to the same value and the alias auto-flips under `[data-theme="dark"]` with its target. Where the panel has no equivalent token, the canonical contract literal ships as-is (e.g. `--ds-line-strong: #cfd8e6`). Dark literal overrides (`--ds-line-strong`, `--ds-warn-soft`, `--ds-info-soft`, `--ds-info-line`, `--ds-sh-1/2/3`) live in the combined `[data-theme="dark"], [data-ds-theme="dark"]` rule so both theme attributes work. The legacy panel token names keep working unchanged — nothing was renamed. Canonical `[data-brand="comway"]` remaps (blue-600 primary, violet accent, 8/16 radius, Montserrat headings) are the panel's DEFAULT brand values, so they need no extra mapping.

**Gate + fixture (anti-drift):** the canonical catalog is frozen in `src/design-system/ds-tokens.fixture.json` (49 light + 22 dark `--ds-*` tokens; sha256 of the canonical ds.css recorded inside). The gate test `src/ds-tokens.test.ts` fails if a canonical token disappears from the served CSS, if a served value drifts from the fixture, or if an undeclared `--ds-*` token sneaks in (catalog must stay 1:1). **If the canonical ds.css changes:** decide the panel mapping in `scripts/generate-ds-fixture.ts` (`PANEL_MAP` / `DARK_LITERALS`), regenerate with `bun run scripts/generate-ds-fixture.ts`, mirror the change in `public/css/design-tokens.css`, bump the contract version in fixture + CSS comment, and rerun the gate test.

| Canonical token | Panel value | Role |
|---|---|---|
| `--ds-bg` | `var(--bg)` | Page background (app canvas) |
| `--ds-surface` | `var(--card)` | Card / elevated surface |
| `--ds-surface-2` | `var(--bg2)` | Secondary surface (subtle fills, footers) |
| `--ds-line` | `var(--border)` | Default border / hairline |
| `--ds-line-strong` | `#cfd8e6` | Emphasized border (inputs, popovers) |
| `--ds-text` | `var(--text)` | Primary text |
| `--ds-text-soft` | `var(--muted)` | Secondary text |
| `--ds-muted` | `var(--muted)` | Muted / helper text |
| `--ds-primary` | `var(--brand-primary)` | Brand action color (comway brand contract: blue-600) |
| `--ds-primary-700` | `var(--brand-primary-hover)` | Primary hover / active |
| `--ds-primary-soft` | `var(--cyan-soft)` | Soft primary tint fill |
| `--ds-btn-primary-text` | `var(--on-accent)` | Text on primary buttons |
| `--ds-accent` | `var(--brand-secondary)` | Secondary accent (comway brand contract: violet-600) |
| `--ds-ok` | `var(--success)` | Success action fill |
| `--ds-on-ok` | `#062012` | Text on success fills (AA both themes) |
| `--ds-ok-text` | `var(--success-text)` | Success text on surfaces (AA) |
| `--ds-ok-soft` | `var(--success-bg)` | Soft success tint fill |
| `--ds-warn` | `var(--warning)` | Warning amber |
| `--ds-warn-soft` | `#fdf2e0` | Soft warning tint fill |
| `--ds-danger` | `var(--danger)` | Danger action fill |
| `--ds-danger-soft` | `var(--danger-bg)` | Soft danger tint fill |
| `--ds-info-soft` | `#e8f1fd` | Soft info tint fill |
| `--ds-info-line` | `#bcd6f7` | Info border |
| `--ds-font` | `var(--font-body)` | UI font family |
| `--ds-font-mono` | `var(--font-mono)` | Mono font (technical data only) |
| `--ds-fs-xs` | `.75rem` | Font size XS |
| `--ds-fs-sm` | `.84rem` | Font size SM |
| `--ds-fs-md` | `.95rem` | Font size MD (base) |
| `--ds-fs-lg` | `1.12rem` | Font size LG |
| `--ds-fs-xl` | `1.4rem` | Font size XL (headings) |
| `--ds-lh` | `1.5` | Base line height |
| `--ds-fw-med` | `550` | Medium font weight |
| `--ds-fw-bold` | `680` | Bold font weight |
| `--ds-s1` | `var(--space-1)` | Spacing 4px |
| `--ds-s2` | `var(--space-2)` | Spacing 8px |
| `--ds-s3` | `var(--space-3)` | Spacing 12px |
| `--ds-s4` | `var(--space-4)` | Spacing 16px |
| `--ds-s5` | `var(--space-6)` | Spacing 24px |
| `--ds-s6` | `var(--space-8)` | Spacing 32px |
| `--ds-s8` | `var(--space-12)` | Spacing 48px |
| `--ds-r-sm` | `6px` | Radius small (tags, small controls) |
| `--ds-r-md` | `var(--radius-btn)` | Radius medium (buttons/inputs; comway brand: 8px) |
| `--ds-r-lg` | `var(--radius-card)` | Radius large (cards; comway brand: 16px) |
| `--ds-r-pill` | `var(--radius-chip)` | Radius pill (fully round) |
| `--ds-sh-1` | `0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.08)` | Shadow elevation 1 (cards) |
| `--ds-sh-2` | `0 4px 12px rgba(16,24,40,.08), 0 2px 4px rgba(16,24,40,.05)` | Shadow elevation 2 (raised) |
| `--ds-sh-3` | `0 12px 32px rgba(16,24,40,.14)` | Shadow elevation 3 (popovers, modals) |
| `--ds-focus` | `var(--focus-ring)` | Accessible focus ring |
| `--ds-dur` | `var(--transition-fast)` | Base transition duration |

## Brand tokens (landing is source of truth)

| Token group | Values |
|---|---|
| Accents | `--brand-primary: #2563EB` (blue-600), `--brand-secondary: #7C3AED`, amber `#F59E0B` ONLY for hero CTA/highlights |
| Dark surfaces | bg `#0F172A` (slate-900), bg2 `#1E293B`, card `rgba(248,250,252,0.04)`, border `rgba(255,255,255,0.08)`, text `#F8FAFC`, muted `#94A3B8` |
| Light surfaces | bg `#FAFAFA`, bg2 `#F4F4F5`, card `#FFFFFF`, border `#E4E4E7`, text `#18181B`, muted `#52525B` |
| Radius | buttons/inputs `--radius-btn: 8px`, hero CTA 12px, cards `--radius-card: 16px`, chips/badges full |
| Fonts | `--font-heading` Montserrat (600–800), `--font-body` Inter (400–700), `--font-mono` JetBrains Mono — API keys/IDs/tokens ONLY |
| Shadows | soft colored-glow diffuse pattern (`0 0 24px -6px rgba(37,99,235,0.45)`), never hard black shadows |
| Icons/illustrations | Heroicons-style outline SVG (stroke 2, round caps) in gradient-tinted rounded squares; landing palette; NO generic clipart |

## Accessibility rules (WCAG 2.2 AA — enforced in pipeline)

- 4.5:1 text contrast (3:1 large UI) in BOTH themes. Every new color pair must be checked.
- Landmarks on every page (`<main>`, headers where applicable); visible `:focus-visible` ring; `prefers-reduced-motion` respected (150–250ms motion only).
- Never communicate state by color alone — pair with icon + text badge (colorblind-safe).
- Run: `TEST_PANEL_URL=http://127.0.0.1:4322 PANEL_TEST_USER=<temp> PANEL_TEST_PASS=<pw> PANEL_TEST_TOTP_SECRET=<b32> bun run scripts/accessibility-audit.ts` (both themes scanned per route; uses speakeasy TOTP; bypassCSP for axe). Create the temp audit user, run, DELETE the user after. Env noise to ignore: license-expired redirects.

## Microcopy standard (Spanish, tuteo, action-oriented)

- No jargon, no raw error codes, never bare "Éxito/Error".
- Error = what happened + how to fix it + action button. Example: "Tu conexión con LinkedIn expiró. [Volver a conectar]" — never "401 Unauthorized".
- Success = what was done + when/where + next-step link. Example: "¡Listo! Programado para el martes a las 14:00. [Ver en calendario]".
- Hide technical params behind business language: `Preciso | Balanceado | Creativo` instead of temperature sliders (advanced options reveal raw params).
- Voice matches the landing (Argentine voseo, benefit-first): "Publicá más contenido", "Conectá tu primera red".

## Component rules

- **Composer:** 2–3 pane layout, live per-network preview, skeleton loaders mimicking output shape (no generic spinners), humanized AI controls.
- **Calendar:** states = icon + color + text badge (Borrador/Programado/Publicado/Fallido); failed posts get human message + "Reintentar"; drag & drop with immediate feedback; hover popover preview.
- **Connections:** educational empty states (illustration + "Conectá tu primera red en 2 minutos" + big official network buttons); token status badges (green/red + text) with one-click "Reconectar".
- **Forms:** progressive disclosure (basic visible, "Opciones avanzadas" reveals API/webhooks); real-time validation with human messages.
- **Toasts:** bottom-right; errors never auto-close + `role="alert"`; success auto-close 4s.
- **Confirm dialog (CW-53):** every destructive action confirms through the shared design-system dialog — never the native `confirm()`. Declarative: `data-confirm="…"` on a `<form>` (intercepted on submit, re-submits after confirmation, native validation keeps working) or on an `<a>` (navigation paused until confirmed). Programmatic: `window.confirmDialog({ title, message, confirmLabel, cancelLabel, danger }) → Promise<boolean>` (queueing built in). Styles: `cds-*` classes in `public/css/design-tokens.css`. Behavior: cancel button focused first, ESC and backdrop click cancel, basic focus trap, focus restored to the trigger. `danger` defaults to true (red confirm button); set `data-confirm-danger="false"` for non-destructive confirmations (logout, approve, render, apply update, reactivate). Source of truth: `panel/src/confirm-dialog.ts` (bundled to `public/confirm-dialog.js`, served at `/confirm-dialog.js` with the CSP nonce).
- **Destructive actions:** explicit confirmation; undo where feasible.

## Workflow rules

1. New UI work → read this skill + `BACKLOG-design-system.md` first; check current phase status.
2. Use tokens only; grep-check no new hardcoded hex/rpx in changed code (`#[0-9a-fA-F]{3,8}`).
3. After ANY dev with UI: run tests (`bun run test` — known red: `getAdAbTestResults`, issue #1), then a11y audit for touched routes, then update docs (this skill, backlog checkboxes, CHANGELOG if user-facing).
4. Docs in English, UI strings in Spanish. Never touch publishing logic/auth/DB from a styling task.
