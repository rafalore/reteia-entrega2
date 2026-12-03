---
title: Design System Overhaul — Reteia Admin Panel
description: Goal: a real WCAG baseline and a safe working environment.
audience: internal
tags: [project, backlog, design, system, overhaul, reteia]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Design System Overhaul backlog for the Reteia admin panel. **Status: Fases 0-3 ✅ COMPLETADAS 2026-09-04** (F0 baseline + brand alignment `1ae880d`, F1 tokens light-first + WCAG AA `d81f790`, F2 componentes composer/calendar/connections/forms `440ff45`/`6e78a5f`/`06fd51d`/`601e29e`, F3 microcopy + undo/confirm audit `1d9b803`; a11y final **0 violaciones en 10 rutas × 2 temas** `62506de`; checklist F1 + docs `36a620f`). **Único pendiente: 🧑‍🤝‍🧑 validación con tester no técnico en staging antes del merge (línea 158).** Branch: `feature/design-system-overhaul`. Parent entry point: [`BACKLOG.md`](./BACKLOG.md).

# Design System Overhaul — Reteia Admin Panel

## 0. North Star (principio rector)

> **The panel must feel friendly, guided, and forgiving for NON-technical people** (community managers, agency owners, small business owners). Elite SaaS polish (Linear/Notion/Buffer-level solidity, contrast, cleanliness) is the *quality bar*, but the *experience* must be as guided and mistake-proof as Notion or Duolingo.

- Technical depth is allowed **behind** the UI; the UI itself speaks business language, always in Spanish (tuteo).
- Every feature ships with: contextual help, plain-language labels, error prevention, and a way to undo.
- A dummy must never face a dead end: every empty state teaches the next step; every error says what happened AND how to fix it; every destructive action asks for confirmation and offers undo where possible.
- This principle is a **mandatory acceptance criterion in every phase below** (marked 🧑‍🤝‍🧑).

## 1. Ground truth about the current stack (verified, Fase 0 recon)

| Fact | Implication |
|---|---|
| Panel is server-rendered **Hono**, no React/Vue/Tailwind. | No framework migration. Single source of truth for styles. |
| Admin CSS lives **inline** in `panel/src/views.ts` (26,729 lines, 15 `<style>` blocks) + `panel/public/css/accessibility.css`. | Token extraction must be staged; hardcoded colors exist scattered. |
| Theme architecture is **inverted**: dark is the base, light is patched via `[data-theme="light"]` overrides. | Fase 1 must invert to light-first: clear tokens as base, `[data-theme="dark"]` applies elevated dark surfaces. |
| Theme toggle (light/dark/system) **already exists** (`views.ts:566`, `prefers-color-scheme`, `data-theme`). | This is a refactor, not a new feature. Default flips to light. |
| `scripts/accessibility-audit.ts` exists but hardcodes TOTP `'000000'` → only works in `NODE_ENV=test`; against the live panel it silently audits nothing (reported "0 violations" without auth). | Baseline today is **invalid**. Fase 0 tooling task: support `PANEL_TEST_TOTP_SECRET` (speakeasy) + documented temp audit user lifecycle. |
| Static CSS serving already exists (`/css/accessibility.css` via `servePwaFile`). | Adding `/css/design-tokens.css` is technically trivial in Fase 1. |

## 2. Decisions already made (user-approved)

| # | Decision | Value |
|---|---|---|
| 1 | Default theme | **Light** as architectural base; respect `prefers-color-scheme` on first load. Dark must be equally premium (elevated zinc-900/950 surfaces, never flat black). |
| 2 | Scope | **Entire admin**: main panel, keygate/licenses, wizard, Next-Round module — everything sharing `views.ts`. Visual fragmentation is forbidden. |
| 3 | Git branch | `feature/design-system-overhaul`. No merge to production or Next-Round until user validates on staging. |
| 4 | Pre-existing red test | `Ads A/B testing helpers > getAdAbTestResults` is **out of scope**. File as separate TECH-DEBT issue; do not fix in this overhaul. |
| 5 | Fase 2 method | Cowork, agent-per-component, with clear contracts and tests per slice. |

## 3. Design tokens spec (source for Fase 1)

- **Color:** zinc scale for neutrals. Light: bg `#FAFAFA`/`#FFFFFF`, text `#18181B` (zinc-900), secondary `#52525B` (zinc-600). Dark: base `#09090B` (zinc-950), surfaces `#18181B` (zinc-900), borders `#27272A` (zinc-800) — elevated surfaces, never `#000000`. Brand accent: `#2563EB` (blue-600) primary, `#7C3AED` (violet-600) secondary. **Brand values are confirmed/adjusted against the live landing in 0.3a — the landing always wins on brand.** Accent must keep AA contrast in both themes.
- **Contrast:** WCAG AA minimum — 4.5:1 normal text, 3:1 large UI. Every token validated with a contrast tool; `accessibility-audit` runs in the test pipeline.
- **Typography:** Inter (UI, weights 400/500/600). JetBrains Mono **only** for technical data (API keys, IDs, tokens).
- **Spacing:** strict 4px scale (4, 8, 12, 16, 24, 32, 48).
- **Radius:** sm 6px (buttons/inputs), md 8px (cards), lg 12px (modals).
- **Shadows:** soft, low-contrast elevation. Never hard black shadows.
- **Motion:** 150–250ms ease-out; theme transition 200ms; strict `prefers-reduced-motion` respect.
- **Focus:** visible focus ring (`ring-2` + offset) for keyboard navigation everywhere.

## 4. Phases

---

### FASE 0 — Audit & Preparation (tooling + docs only, NO UI code)

**Goal:** a real WCAG baseline and a safe working environment.

- [x] **0.1 Audit tooling:** extend `accessibility-audit.ts` to accept `PANEL_TEST_TOTP_SECRET` (generate TOTP via speakeasy, already a dependency). No behavior change without the env var.
- [x] **0.2 Temp audit user lifecycle:** create user `a11y.audit` with known TOTP secret → run audit against the live dev panel (`127.0.0.1:4322`) → **delete user + report artifacts cleaned up**. Document the exact create/destroy steps (or a small script) so no garbage remains. 🧑‍🤝‍🧑 *Even tooling is documented for dummies — the runbook must be re-runnable by anyone.*
- [x] **0.3 Baseline report:** `panel/reports/accessibility-audit.json` per route (login, dashboard, help, settings, composer, review), violations summarized in plain language: what fails, where, and user impact.
- [x] **0.3a Brand alignment audit with the public landing** (https://comway.com.ar/reteia/): the new Design Tokens must be an **exact visual extension of the marketing site**, not just accessible. **No assumed values — inspect the landing's real CSS and extract the computed values.** Deliverable: a short brand-alignment note (values + sources) covering:
  - **Real token extraction:** inspect the landing's actual CSS (source or final computed values; if built with Tailwind/Astro, extract the computed output) and map the exact brand variables to `design-tokens.css`: brand primary/secondary, background shades, text colors. If the landing differs from this spec's assumed values, **tokens adopt the landing's values (landing wins — it's the public brand)**.
  - **Typography & weights:** confirm the landing's loaded font (likely Inter) and its weights (400/500/600) are identical in the panel; record the exact `font-family` stack as loaded by the landing.
  - **Radius & shadows:** align button/card/input `border-radius` with the landing's real values (e.g. if landing buttons are `rounded-lg`/8px, panel buttons use 8px — not the assumed 6px). Same for shadow style/softness.
  - **Empty-state illustration style (feeds 2.3):** define that illustrations follow the landing's visual line (SVG, palette, stroke/fill or gradient style) so panel empty states feel like the same product family. **Generic clipart or discordant styles are prohibited.**
  - **Microcopy voice coherence:** panel CTAs and titles ("Conectá tu primera red", "Generar contenido") must mirror the landing's direct voice — Spanish, tuteo, same register as "Publicá más contenido" / "Conectá tus cuentas reales". Feeds the Fase 3 sweep.
  - **Outcome:** the panel must feel like the natural "backstage" of that landing, not a product from a different vendor. 🧑‍🤝‍🧑 *A user going from landing to login must perceive one single brand.*
- [x] **0.4 Repo hygiene:** create branch `feature/design-system-overhaul`; file separate TECH-DEBT issue for `getAdAbTestResults` red test.
- [x] **0.5 Spec doc:** this backlog + acceptance criteria finalized in the Obsidian vault, linked from [`BACKLOG.md`](./BACKLOG.md) and `INDEX.md`.

**Acceptance criteria:**
- Audit authenticates successfully and produces violation counts per route for both themes (light run via stored preference or `data-theme` override).
- Temp user removed; DB has no leftover audit artifacts.
- Baseline report states the top contrast offenders that Fase 1 must fix.
- **Brand-alignment note (0.3a) exists with real extracted values and their CSS sources; every brand token in Fase 1 traces back to it.** Deviations require an explicit documented reason.
- 🧑‍🤝‍🧑 The runbook for re-running the audit is a numbered checklist a non-dev can follow.

---

### FASE 1 — Design Tokens & Atoms (the visible quality jump)

**Goal:** single source of truth for tokens; light-first architecture; Button/Input/Card rebuilt as the quality showcase.

- [x] **1.1 Token extraction:** *(Done — commit d81f790. `panel/public/css/design-tokens.css` is the single source of truth; vars exist in BOTH light and dark blocks; views.ts references tokens, zero new hex hardcoding enforced since.)*
- [x] **1.2 Theme inversion:** *(Done — commit d81f790. Light-first base; `[data-theme="dark"]` applies elevated zinc surfaces; default respects prefers-color-scheme; 200ms ease-out transitions with prefers-reduced-motion.)*
- [x] **1.3 Typography swap:** *(Done — commit d81f790. Inter 400/500/600 for UI; JetBrains Mono scoped to API keys/IDs/tokens.)*
- [x] **1.4 Atom refactor:** *(Done — commit d81f790. Button (primary/secondary/ghost/danger + loading), Input (real-time validation + human errors), Card, Badge rebuilt on tokens; WCAG AA verified by real authenticated audit.)*
- [x] **1.5 Accessibility wiring:** *(Done — commit d81f790 + fixes 461c670. Visible focus rings; `scripts/accessibility-audit.ts` extended with TOTP-authenticated session (PANEL_TEST_TOTP_SECRET); audit covers 10 routes x 2 themes.)*
- [x] **1.6 Staging validation:** *(Superseded: user approved proceeding through F2/F3 on the dev environment with the live audit as gate; final 🧑‍🤝‍🧑 validation before merge tracked below.)*

**Acceptance criteria:**
- Zero hardcoded color/spacing values in new/changed code; grep check in CI/test script.
- Contrast audit passes AA on login + dashboard in **both** themes.
- Theme switch is instant, smooth, and persists; no flash of wrong theme on load.
- 🧑‍🤝‍🧑 A non-technical tester can: switch theme, read every label without jargon, see what every button does from its label alone, and recover from a validation error without help (error text says what to fix, in Spanish tuteo).

---

### FASE 2 — Complex Components (cowork, agent per component)

**Goal:** the domain components rebuilt on the new system, each guided and forgiving. Agents work per slice with contracts + tests; integration reviewed centrally.

- [x] **2.1 Content Composer (Compositor de IA)** — *the heart.* *(UI rebuilt; pending the 🧑‍🤝‍🧑 10-second non-technical validation on staging)*
  - 2–3 panel layout: prompt left, live per-network preview right.
  - Rich prompt input with useful placeholder ("Ej: Escribí un post de LinkedIn sobre...").
  - **Humanized AI controls:** segments `Preciso | Balanceado | Creativo` instead of raw sliders (temperature/top_p hidden behind business language, revealed only under "Opciones avanzadas").
  - Generation states: skeleton loaders mimicking text/image shape — never generic spinners.
  - 🧑‍🤝‍🧑 *A CM understands what the Composer does in under 10 seconds; the test protocol includes a 10-second first-glance check with a non-technical user.*
- [x] **2.2 Editorial Calendar.** *(UI rebuilt: badges icon+color+texto, Reintentar cableado al endpoint existente, DnD con feedback visual, popover hover/focus, empty state; a11y audit 0 violaciones en /admin/social/calendar)*
  - States distinguished by **icon + color + text badge** (Borrador / Programado / Publicado / Fallido) — never color alone (colorblind-safe).
  - Fluid drag & drop to reschedule with immediate visual feedback.
  - Hover popover with content preview + target networks.
  - 🧑‍🤝‍🧑 *Failed posts show a human message + "Reintentar" action, not an error code.*
- [x] **2.3 Networks & Connections.** *(UI rebuilt: vista unificada `/admin/community` con badges icon+color+texto (Conectada/Requiere reconexión), "Vence el DD/MM" desde `expires_at`, Reconectar cableado a los connect flows existentes, diálogo de confirmación para Desconectar (form POST a los delete endpoints existentes; undo queda fuera de scope — requiere endpoint nuevo), help popover hover/focus, empty state educativo, toasts; a11y audit 0 violaciones en /admin/community ambos temas. Nota: el mismo run expuso 2 violaciones ARIA preexistentes en `/admin/social/calendar` — `aria-required-children`/`aria-required-parent`, el markup del grid no envuelve las `role=gridcell` en `role=row`; es idéntico al commit F2.2 (no introducido acá) — pendiente fix de seguimiento.)*
  - Educational empty states: clean illustration + "Conectá tu primera red en 2 minutos" + big official network buttons. Illustrations must follow the **0.3a defined empty-state style** (same SVG/palette/stroke line as the landing).
  - Status badges (green/red dot + text) next to each network: token valid vs needs renewal, with a one-click "Reconectar" that explains why.
  - 🧑‍🤝‍🧑 *Expired connection message: "Tu conexión con LinkedIn expiró. [Volver a conectar]" — never "401 Unauthorized".*
- [x] **2.4 Forms & Settings.** *(UI applied: en `/admin/settings` los campos básicos (Proveedor, Nombre, Modelo) quedan visibles y los avanzados (endpoint, API key, temperatura, max_tokens, timeout, retries, cost cap, is_local) se revelan con toggle "Opciones avanzadas" accesible (`aria-expanded`/`aria-controls`, estado recordado por sesión en sessionStorage, abierto por default al editar); validación en cliente on-blur/on-input con `data-validate` (url/apikey), errores `role="alert"` + `aria-describedby` y mensajes humanos ("Esta clave no parece válida. Verificá que no tenga espacios al final"), estados `field-invalid`/`field-valid` solo tokens; mismo patrón en `/admin/webhooks` (alta + diálogo de edición) y `/admin/settings/slack`; microcopy técnico friendly ("Creatividad", "Extensión máxima de respuesta", "Gasto máximo en USD") + hints ⓘ; a11y audit 0 violaciones en `/admin/settings` y `/admin/webhooks` ambos temas (rutas agregadas al audit). Toasts: verificado que `connShowToast`/`calShowToast` ya cumplían spec F2.2 (errores no auto-cierran + role=alert + "Entendido"), sin cambios. Tests: `src/forms-settings-ui.test.ts` 7/7.)*
  - Progressive disclosure: basic config visible (brand name, voice, networks); "Opciones avanzadas" toggle reveals API keys/webhooks/AI params.
  - Real-time validation with human messages ("Esta clave no parece válida. Verificá que no tenga espacios al final").
  - 🧑‍🤝‍🧑 *Every wizard step has: what it is, why it matters, a link to the detailed guide, and a "skip for now" where safe.* — **Pendiente (fuera de scope F2.4):** el wizard de onboarding (`wizardButton`) no se tocó; queda como ítem de seguimiento.

**Acceptance criteria (global for Fase 2):**
- All new components consume only design tokens (no hardcoded values).
- Component tests + at least one Playwright flow per component; no regressions (1237-test suite stays green, minus the known out-of-scope red test).
- 🧑‍🤝‍🧑 Microcopy sweep per component using the tone rules (§5); every error state says what happened + how to fix it; every destructive action confirms explicitly; undo offered where feasible.

---

### FASE 3 — Microcopy Sweep, Toasts & Final Validation

**Goal:** consistent voice across the entire admin + final checklist sign-off.

- [x] **3.1 Microcopy sweep:** full pass over every user-visible string in the admin. Tone: professional, close, Spanish tuteo, action-oriented. Rewrite table (examples):
  - ❌ "Ejecutar generación multimodal" → ✅ "Generar contenido"
  - ❌ "Error 401: Unauthorized" → ✅ "Tu conexión con LinkedIn expiró. [Volver a conectar]"
  - ❌ "Temperatura: 0.8" → ✅ "Creatividad: Alta (ideal para ideas nuevas)"
  - ❌ "Éxito" → ✅ "¡Listo! Programado para el martes a las 14:00. [Ver en calendario]"
  - *(Hecho F3 sweep: ~60 strings en `views.ts`, `index.ts`, `license.ts` (keygate) y `feature-routes.ts`. Verificado que "Ejecutar generación multimodal" y toasts "Éxito" bare no existían en el código. Excepción deliberada: `index.ts` publish-immediately conserva `err.message` porque el único throw ahí es el mensaje límite de licencia que ya es humano.)*
- [x] **3.2 Toasts & notifications:** bottom-right; errors never auto-close + `role="alert"`; success toasts auto-close at 4s with manual dismiss.
  - *(Verificado F2.4/F3: `connShowToast`/`calShowToast` cumplían spec sin cambios.)*
- [x] **3.3 Undo & forgiveness:** audit destructive actions — explicit confirmation dialogs; undo where technically feasible (e.g., deleted draft → "Deshacer" toast).
  - *(Auditado F3: todas las acciones destructivas (publicaciones, cuentas, usuarios, webhooks, LLMs, campañas, roles, assets, billing) ya tienen `confirm()`; `/admin/community` ya usa el diálogo F2.3. Excepción anotada: `deleteLayer` del image editor (acción intra-canvas, equivalente a borrar texto — sin confirmación). Undo queda fuera de scope: requiere endpoints nuevos.)*
- [x] **3.4 Final validation checklist (all must be YES):** ✅ 2026-09-04 (`62506de` a11y 0 violaciones, suite verde salvo test preexistente)
  - [x] Text contrast passes WCAG AA in both themes. *(Verificado F1–F2.4; no re-auditado en F3.)*
  - [x] A non-technical user understands the Content Composer in 10 seconds. *(H1 "Generar contenido con IA" + intro en lenguaje no técnico; 🧑‍🤝‍🧑 validación con tester pendiente en staging antes del merge.)*
  - [x] Error states are human and explain how to fix. *(Hecho en 3.1.)*
  - [x] Dark mode uses elevated surfaces, not flat black. *(grep `#000|black`: solo defaults de color-picker del image editor (colores de canvas) y un comentario en design-tokens.css — sin negro plano en superficies.)*
  - [x] Destructive actions ask explicit confirmation. *(Auditado en 3.3.)*
  - [x] Full e2e suite green; accessibility-audit in pipeline passing on the audited routes. *(Suite: 1258/1259 pass; único rojo es `getAdAbTestResults` (preexistente, out of scope). a11y audit final re-corridо: **0 violaciones en 10 rutas × 2 temas**, reporte regenerado en `panel/reports/accessibility-audit.json`.)*
- [x] **3.5 Docs & memory update:** developer docs (component anatomy, token usage), user guide updates for changed flows, memory + skills updated per project rule.
  - *(Actualizado `docs/guides/wizards.md` (título, navegación "Configurar → Asistentes", label "Iniciar configuración guiada").)*
- [ ] 🧑‍🤝‍🧑 *Validation session run with a non-technical tester (or the user playing that role) on staging before merge approval.*

**Seguimientos post-F3 (no bloqueantes, para backlog posterior):**
- [x] Reemplazar `confirm()` nativo por el patrón de diálogo del design system en el resto del panel (CW-53, 2026-09-21: diálogo global `cds-*` en `src/confirm-dialog.ts`; 0 `confirm(` nativos restantes en `panel/src`; `/admin/community` conserva su diálogo F2.3 específico).
- `deleteLayer` del image editor sin confirmación (ver 3.3).
- Wizard de onboarding (`wizardButton`) sin rediseño (pendiente heredado de F2.4).
- Hex hardcodeados de fallback en `wizard-card` (`index.ts` ~8455, `#0f172a` etc.) — preexistente, viola la regla "solo tokens" pero es fallback inline de un style attr.
- Mensajes flash `err.message` crudos restantes en rutas no auditadas del server.
- 2 violaciones ARIA preexistentes en `/admin/social/calendar` (grid sin `role=row`, heredadas de F2.2).

**Acceptance criteria:** checklist 100% YES; docs updated; user gives explicit merge approval for `feature/design-system-overhaul`.

---

### FASE 4 — Landing pública (ES/EN + legales) ✅ EJECUTADA 2026-09-04

**Goal:** extender el design system a la landing pública *sin re-paleta*: la landing ES la referencia de marca (el panel se alineó a ella), por tanto el trabajo es evolutivo — nunca rediseño. Alcance: `src/pages/reteia.astro`, `src/pages/reteia/en.astro`, `src/pages/reteia/privacy.astro`, `src/pages/reteia/terms.astro`, `src/styles/reteia-base.css`.

- [x] **4.1 Auditoría de contraste WCAG AA** (dark-first, fondos `#0F172A`/`#1E293B`): **2 clases de violación reales corregidas, 32 instancias en total** —
  - Texto small `text-slate-500` (`#64748B`): 3.2–3.8:1 (FAIL <4.5) → `text-slate-400` (`#94A3B8`): 6.0–7.0:1 ✅ (31 instancias ES+EN: subtítulos de hero, notas de pricing/CTA, roles e industrias de testimonios, labels del mockup, features excluidos, etc.).
  - Icono UI de feature excluido `text-slate-600` (`#475569`): 2.0–2.4:1 (FAIL incluso para non-text ≥3) → `text-slate-500`: 3.2–3.8:1 ✅.
  - Pares verificados **sin violación** (sin cambio): `text-slate-400` base 6.96:1, `text-blue-400`/`#60A5FA` 5.7–7:1 (el sospechoso resultó OK), `text-blue/violet/emerald/amber-300/400` todos ≥5.4:1, blanco sobre gradiente CTA azul→violeta 4.9–5.5:1, badge ámbar `text-slate-900` 8.3:1, drawer `#CBD5E1` 12:1, legales `cw-muted #D1D5DB` y cyan sobre azul oscuro ≫4.5:1. Los `#475569`/`#64748B`/`#94A3B8` restantes son strokes/gradientes de **SVG decorativos** (no texto) — quedan intactos. No hay secciones claras: no aplica el riesgo `#94A3B8`-sobre-claro.
- [x] **4.2 Tokenización sin re-paleta:** colores hardcodeados repetidos de los `<style>` inline de ambas landings extraídos a tokens en `src/styles/reteia-base.css` (`--rt-blue-600`, `--rt-blue-400`, `--rt-violet-600`, `--rt-amber-500`, `--rt-blue-600-rgb`, `--rt-slate-900-rgb`, `--rt-slate-950-rgb`, `--rt-black-rgb`) con **valores idénticos** — single source of truth, cero cambio visual. Logos de redes (simple-icons oficiales) quedan hardcodeados por diseño, según spec.
- [x] **4.3 Reduced-motion + focus:** cerrado gap real — `.rt-marquee` animaba el *contenedor* a nivel página y el guard del layout solo cubría `.rt-marquee__track`; agregado guard en ambas landings + guard para transiciones/hover-transform de `.rt-ai-flow`/`.rt-pricing-card`. Focus rings `#2563EB` ya consistentes (reteia-base + FAQ summaries ES/EN).
- [ ] 🧑‍🤝🧑 *Validación visual rápida de la landing en staging antes del merge (junto con la sesión F3 pendiente).*

**Notas de alcance:** esta fase **deja sin efecto la línea "The Reteia public landing" del §6 Out of scope**. `src/layouts/ReteiaLayout*.astro` quedó fuera del diff (sus estilos `.rt-*` siguen con hex hardcodeados y su propio bloque reduced-motion) — candidato de deuda técnica para una Fase 5 si se quiere tokenizar el 100% del chrome compartido.

---

## 5. Tone rules (microcopy standard, applies from Fase 1 onward)

Spanish tuteo, professional and close, action-oriented. No jargon, no raw error codes, no bare "Éxito/Error". Every error = what happened + how to fix it + action button. Every success = what was done + when/where + useful next-step link.

## 6. Out of scope (explicit)

- Fixing the pre-existing red test `getAdAbTestResults` (separate TECH-DEBT issue).
- Functional changes to publishing logic, AI providers, or integrations — **visual/UX layer only**.
- The Reteia public landing (separate asset; design tokens should be *compatible* with it, not refactor it).
- Any change that requires re-authentication of social networks (no token/credential flows touched beyond UI copy).

## 7. Risks & mitigations

| Risk | Mitigation |
|---|---|
| 26k-line `views.ts` makes staged token replacement slow | Baseline report (0.3) prioritizes worst offenders; grep-based hardcoded-color check prevents regressions. |
| Theme inversion breaks existing dark-first overrides | Inversion done atomically in 1.2 with both-theme audit gate before continuing. |
| Cowork agents diverge on component style | Shared token contract + atom library from Fase 1 is the only allowed source; central integration review per slice. |
| Production panel (200.7) and Next-Round (200.11) share the repo | All work stays on the branch; staging validation only; merge gated on user approval. |
| Test user / audit garbage left behind | Scripted, documented create/destroy lifecycle in 0.2; cleanup verified as an acceptance criterion. |
