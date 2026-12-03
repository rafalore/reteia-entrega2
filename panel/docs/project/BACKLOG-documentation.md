---
title: Enterprise Documentation System — Reteia
description: ES is the primary language of all 123 guides. ES-first, EN for the top tier (Quick Start, Troubleshooting, API reference, top-10 guides) via .en.md siblings;…
audience: internal
tags: [project, backlog, documentation, enterprise, system, reteia]
last_verified: 2026-09-04
status: completed
last_verified: 2026-09-04
---
> [!INFO]
> Enterprise Documentation System backlog for Reteia. **Status: COMPLETED 2026-09-04 (ejecución técnica completa, GO total del usuario).** Fase 0 ✅ (`1371d4b`), Fase 1 ✅ (`2c82ca0` pass + `2d88c4c` contenido + `0bf84b6` widget feedback; i18n ES/EN y algunos screenshots quedan como follow-up), Fase 2 ✅ (`2d88c4c` + ERD generado en F4 `3f85456`), Fase 3 ✅ (`2c82ca0`), Fase 4 ✅ (`3f85456` — 5 scripts; `record-tutorials` de videos queda como follow-up), Fase 5 ✅ (`0bf84b6`, scope acordado admin-only sin embeddings), Fase 6 ✅ ejecución técnica (validación e2e: `validate-docs` 0 errores, 30/30 tests docs, smoke en vivo); 6.2/6.3 de validación humana 🧑‍🤝‍🧑 quedan como seguimiento permanente. Validación humana y record-tutorials: follow-ups abiertos, ver §6. Parent entry point: [`BACKLOG.md`](./BACKLOG.md). Full queued spec: [`SKILL-reteia-docs.md`](./SKILL-reteia-docs.md) § QUEUED SPEC.

# Enterprise Documentation System — Reteia

## 0. North Star (principio rector)

> **Documentation is a product, not an afterthought.** Every user — technical or not — must find an answer in under a minute: searchable, illustrated, in Spanish (tuteo), with zero jargon on the surface. Every doc was proven against the running system before being written. Everything is generated/maintained automatically where possible, so docs never rot.

- Public docs (no login): user guides, troubleshooting, API, tutorials — served at `docs.<domain>` and/or `/docs`.
- Private docs (inside panel at `/admin/docs`, behind existing login + RBAC): Programmer Manual, White-Label Manual, Runbooks.
- Docs chatbot: same system AI (`src/llm.ts` router), RAG over docs respecting RBAC, answers + deep links, never executes actions, native look (Design Tokens).
- Full automation: Playwright screenshots/videos, ERD, OpenAPI, chatbot KB self-update on each release.
- 🧑‍🤝‍🧑 **Mandatory acceptance criterion in every phase**: a non-technical user (community manager, agency owner) can complete the phase's outcome without help.

---

## 1. Ground truth (verified 2026-09-03 recon)

### 1.1 Real stack facts

| Fact | Implication |
|---|---|
| Panel is server-rendered **Hono + Bun**, no React/Vue/Tailwind. Astro exists only in the separate landing site. | A second docs framework (Starlight/Docusaurus) means a second build, second deploy and theme drift. Strong argument for extending the in-repo engine. |
| `src/docs.ts` (266 lines) already reads `docs/`, renders MD, exposes `searchDocs()` full-text search and builds category nav from `INDEX.md`, with path-traversal guard. | Docs engine **already exists**. Fase 0 = extend, not build. |
| `src/markdown.ts` (225 lines) renders MD→sanitized HTML with callouts (INFO/TIP/WARNING/IMPORTANT). **No Mermaid, no syntax highlight.** | Developer docs already contain Mermaid blocks that render as dead code blocks today. Gap to close. |
| `/admin/docs/*` currently **redirects** to `/admin/help/*` (legacy, `src/index.ts:8430`). | Private docs route namespace is free for the new system. |
| `src/api-docs.ts` (516 lines) already scans routes + MCP tools and emits an **OpenAPI-like spec** + Spanish guide via `scripts/generate-api-docs.ts` → `docs/guides/API_REFERENCE.md`. | OpenAPI generation exists; needs upgrade to strict OpenAPI 3.1 + live rendering, not a new tool. |
| **Playwright** (`playwright` + `@playwright/test` 1.62) is already a devDependency. Scripts exist: `capture-help-screenshots.ts`, `e2e-video.ts`, `record-tests.ts`, `accessibility-audit.ts` (axe-core). | Screenshot/video/automation stack: **zero new deps**. |
| `src/llm.ts` is a full provider router: ollama, openrouter, openai, openai_compatible, generic, anthropic, google; privacy mode (local-only), cost caps, per-provider retries. | Docs chatbot reuses the system AI exactly as spec'd. |
| `src/rag.ts` (253 lines) + `src/embeddings.ts` (133 lines) provide embedding/RAG infra (today used by the Knowledge module). | RAG plumbing exists; chatbot adds a docs corpus on top. |
| `zod` is a dependency; `marked` is **not** (custom `markdown.ts` is used). | Keep `markdown.ts`; add Mermaid + highlight around it. No new Markdown dependency needed. |
| `docs/screenshots/` holds 12 PNGs already embedded in guides via `/admin/help-screenshots/`. | Screenshot pipeline partially operational. |
| Design tokens live in `panel/public/css/design-tokens.css` (light-first, Fase 1 of design-system done). | Docs UI inherits tokens automatically if rendered by the same server. |

### 1.2 Inventory stats (PASO 1)

- **~290 `.md` files** in scope (excluding node_modules/.git/dist/.astro/backups and mobile build artifacts `www/`, `android/`, `ios/`, `public/test-kb/`).
- Vault `docs/` = 366 files / 7.1 MB: **123 user guides** (`docs/guides/`, Spanish, recent Aug dates, consistent callout format), **~135 generated man-pages** (`docs/man-pages/`, tiny per-module summaries, output of `generate-man-pages.ts`), **4 developer docs** (`docs/developer/`: MANUAL 31 KB, DATABASE_SCHEMA 115 KB, SECURITY_ARCHITECTURE 23 KB, MCP_INTEGRATION 34 KB — all English, excellent), 25 project files (`docs/project/`), 6 license-server, 4 browser-extension, 4 knowledge, 2 reference (ROUTE_MAP 15 KB, MISSING_GUIDES), 6 reteia-brand, 6 socialcore-brand (legacy naming), 5 workflows, 5 investor, 3 websites, 2 marketing, ~30 loose root pages.
- **Duplicates found (verified by md5)**: `docs/DEVELOPER_MANUAL.md` ≡ `docs/developer/MANUAL.md`; `docs/DATABASE_SCHEMA.md` ≡ `docs/developer/DATABASE_SCHEMA.md`. `SECURITY_ARCHITECTURE.md` and `MCP_INTEGRATION.md` exist in both locations with **divergent content**.
- Root-level loose pages (`docs/x.md`, `docs/linkedin.md`, `docs/audio.md`, `docs/deploy.md`, …, ~20 files dated Aug 2–3) are thin predecessors of the richer `docs/guides/*_SETUP.md` (Aug 15+) — consolidation candidates.
- **JSDoc/TSDoc**: ~11,500 doc lines across 307 `src/` files — dense module-level documentation; source is well annotated for API extraction.
- Docs-related scripts: `generate-api-docs.ts`, `generate-man-pages.ts`, `capture-help-screenshots.ts`, `accessibility-audit.ts`, `e2e-video.ts`, `record-tests.ts`, `set-helpadmin-2fa.ts` (screenshot workflow support). (`activate-local-license.ts` se eliminó en 2026-09 junto con el sistema de licencias.)

---

## 2. Decisions (stack proposal, PASO 2)

### Decision 1 — Docs engine: **extend the in-repo Hono engine, reject Starlight/Docusaurus.**

| Option | Verdict | Why |
|---|---|---|
| Astro Starlight (spec default) | ❌ Rejected | Second framework + Node build in a Bun project; content would live outside the vault or be duplicated; theme sync vs `design-tokens.css` is a permanent tax; breaks "one server, one deploy". |
| Docusaurus / MkDocs Material | ❌ Rejected | Same problems, plus Python toolchain for MkDocs. |
| **Extend `src/docs.ts` + `src/markdown.ts`** | ✅ **Chosen** | Engine, search, auth and vault already exist. Add: Mermaid rendering (vendored `mermaid.min.js`, MIT — no CDN, self-hosted privacy), syntax highlight (vendored highlight.js, MIT), sidebar/ToC, 👍/👎 widget, ES/EN, Cmd+K fuzzy palette. Same deploy, same tokens, same truth source. |

- Public serving: same Hono process, route group `/docs/**` with no auth + nginx vhost `docs.<domain>` (config-only, no extra service). Private: `/admin/docs/**` with `requireAuth` + RBAC role gate, **no redirects anymore** (replaces the legacy `/admin/docs → /admin/help` redirects).
- Fuzzy search: extend server-side `searchDocs()` (already full-text) with scoring; Cmd+K palette styled with tokens. Pagefind rejected — it indexes prebuilt static HTML; our HTML is dynamic.

### Decision 2 — Segmentation & RBAC

| Corpus | Route | Auth | Content |
|---|---|---|---|
| Public | `/docs/**` + `docs.<domain>` | none | User guides, troubleshooting, API, tutorials |
| Private technical | `/admin/docs/**` | login + role ≥ admin | Programmer Manual, ERD, security, deployment, ADRs, runbooks |
| Private commercial | `/admin/docs/white-label/**` | login + owner/superadmin | White-Label manual (resale, branding, pricing, legal templates) |
| Chatbot | `/admin/docs/chat` + widget in `/docs` | same as host page | RAG over public corpus; public+private corpora for logged-in users, filtered by role |

### Decision 3 — Reuse table (nothing is rewritten that already works)

| Component | Reuse | Add |
|---|---|---|
| Docs browse/search | `src/docs.ts`, `src/help.ts` | ranking, Cmd+K palette, feedback storage |
| MD rendering | `src/markdown.ts` | Mermaid, syntax highlight, ToC, `![]` figures with captions |
| OpenAPI | `src/api-docs.ts` + `scripts/generate-api-docs.ts` | strict 3.1 output, live `/docs/api` renderer, zod schema export where present |
| Screenshots | `scripts/capture-help-screenshots.ts` + Playwright | annotation pass, per-release CI hook, screenshot freshness check in `validate-docs` |
| Videos | `scripts/e2e-video.ts`, `record-tests.ts`, ffmpeg (already required) | whisper subtitles ES/EN (local whisper.cpp via Ollama — **risk**, see Fase 4), 2–3 min cap, 1080p |
| ERD | `docs/developer/DATABASE_SCHEMA.md` (already Mermaid) | `generate-erd` from live `db.ts` schema, runs on migration changes |
| Chatbot | `src/llm.ts` router + `src/rag.ts` + `src/embeddings.ts` | docs corpus, chunker, RBAC filter, deep-link citations, read-only guard |
| Feedback | — | 👍/👎 table + admin dashboard (schema in Fase 1) |

### Decision 4 — Language strategy

ES is the primary language of all 123 guides. **ES-first, EN for the top tier** (Quick Start, Troubleshooting, API reference, top-10 guides) via `*.en.md` siblings; no machine-translation-at-runtime. Tutorials ship with ES/EN subtitles (spec requirement).

---

## 3. Migration plan (PASO 3)

Rule: **reuse and elevate, never rewrite; nothing is deleted.** Every doc gets one of: **Keep** (as-is in vault), **Migrate+Enrich** (move into new structure, add screenshots/callouts/cross-links), **Rewrite** (outdated/confusing/below bar), **Discard-from-site** (stays in vault for history, excluded from published corpora).

| Doc / group | Decision | Destination | Note |
|---|---|---|---|
| `docs/guides/*.md` (123, ES) | Migrate+Enrich | Public | Recent, consistent format. Enrich: screenshots where missing, cross-links, front-matter (audience, keywords, last-verified). |
| `docs/guides/GETTING_STARTED.md` | Rewrite → "Quick Start" | Public | Becomes the landing tutorial; restructure to 10-min path with verified screenshots. |
| `docs/guides/TROUBLESHOOTING.md` | Migrate+Enrich | Public | Already table-based and good; expand per-symptom deep links. |
| `docs/guides/API_REFERENCE.md` (50 KB, generated) | Keep (regenerated) | Public | Stays output of `generate-api-docs`; re-rendered live from spec in Fase 4. |
| `docs/guides/WHATSAPP_SETUP_RETIRED.md` | Discard-from-site | — | Explicitly retired; excluded from index and search. |
| `docs/guides/MISSING_GUIDES.md`, `docs/reference/MISSING_GUIDES.md` | Discard-from-site | — | Audit artifact, not user docs; superseded by this backlog's coverage matrix. |
| `docs/guides/INDEX.md` | Rewrite | Public | Current index duplicates `docs/INDEX.md` and both have numbering glitches; single generated sidebar replaces both. |
| `docs/developer/MANUAL.md` (31 KB) | Migrate+Enrich | Private | Excellent; add Mermaid architecture/C4 diagrams (currently plain), ADR index, link to live OpenAPI. |
| `docs/developer/DATABASE_SCHEMA.md` (115 KB) | Migrate+Enrich | Private | Already Mermaid; split into per-domain pages + auto-generated ERD overlay. |
| `docs/developer/SECURITY_ARCHITECTURE.md` | Migrate+Enrich | Private | Verify against current code in Fase 2 (golden rule: prove before documenting). |
| `docs/developer/MCP_INTEGRATION.md` (34 KB) | Migrate+Enrich | Private | Merge divergent root copy `docs/MCP_INTEGRATION.md`; single canonical file. |
| `docs/DEVELOPER_MANUAL.md`, `docs/DATABASE_SCHEMA.md` (root duplicates) | Discard-from-site | — | md5-identical to developer/ copies; kept in vault, removed from any index. |
| `docs/SECURITY_ARCHITECTURE.md` (root, divergent) | Rewrite → merge into developer/ | Private | Diverged from developer copy; merge, keep developer/ as canonical. |
| `docs/license-server/*` (6) | Migrate+Enrich | Private | Dev-facing; add deploy runbook + mermaid. |
| `docs/browser-extension/*` (4) + `browser-extension/README.md` | Migrate+Enrich | Public(dev section) + Private | Keep API+ARCHITECTURE private, README/DEVELOPMENT public for contributors. |
| `docs/knowledge/*` (4) | Migrate+Enrich | Public | User-facing module docs; promote USER_GUIDE to public corpus. |
| Root loose pages `docs/{x,linkedin,facebook,instagram,tiktok,pinterest,bluesky,audio,video,image,llm,security,deploy,crosspost,websites,prompts,research-advisor}.md` (~18) | Rewrite → consolidate | Public | Thin Aug 2–3 predecessors of `guides/*_SETUP.md`; merge any unique content into the SETUP guides, then exclude from site. |
| Root `docs/{MCP_SERVER,WEBHOOKS,INTELIGENCIA_SOCIAL,REDES_SOCIALES,CAMPANIAS_E_HILOS,BILLING_MENSUAL,CREDITOS_PROVEEDORES,SOTA_RESEARCH,quality-guardrails,OBSIDIAN_VAULT,MOC,README,INDEX}.md` | Case-by-case: MCP_SERVER → merge into developer/MCP_INTEGRATION; WEBHOOKS → merge into guides/WEBHOOKS_INBOUND; brand/billing/credits → Discard-from-site (internal); SOTA_RESEARCH → Discard-from-site (research); OBSIDIAN_VAULT/README/INDEX/MOC → Rewrite as vault meta-docs | Mixed | One canonical page per topic; no topic lives in two places. |
| `docs/man-pages/*` (~135, generated) | Keep | Private | Generated output of `generate-man-pages.ts`; never hand-edited; searchable in private corpus. |
| `docs/workflows/*` (5) | Discard-from-site | — | Internal process docs (cowork protocol); not product documentation. |
| `docs/project/*` (25: backlogs, skills, memory, plans) | Discard-from-site | — | Internal project management; stays in vault, excluded from corpora (contains sensitive ops detail). |
| `docs/reteia-brand/*` (6) | Keep | Private (owner) | Brand source for docs voice/tone. |
| `docs/socialcore-brand/*` (6) | Discard-from-site | — | Legacy naming; verify nothing unique, then archive flag. |
| `docs/investor/*`, `docs/marketing/*` (7) | Discard-from-site | — | Business material, not product docs. |
| `docs/websites/*` (3) | Discard-from-site | — | Internal notes about managed sites. |
| `docs/manuals/LXC2007_REFERENCE_MANUAL.md` | Keep | Private | Ops reference. |
| Root `panel/*.md` (BACKLOG 51 KB, MEMORY 48 KB, WORKFLOW, SECURITY, README, INSTALL, PORTABILITY, TEST_REPORT, KPI_FRAMEWORK, ADS_SCOPE_NOTE, LINKEDIN_ANALYTICS_GUIDE, INFORME_SESION) | Discard-from-site (internal) except README/INSTALL/PORTABILITY/SECURITY → Migrate+Enrich | Private | README/INSTALL become private "Deployment" chapter source; MEMORY/BACKLOG stay internal. |
| `research/*` (9), `.reteia/cowork/*` (7), `.kimi-code/skills/*` (11), mobile `test-kb` (8 build artifacts) | Discard-from-site | — | Research history, agent skills, build artifacts. Not product docs. |

**White-Label manual (Fase 3)**: does not exist yet → 100 % new writing, sourced only from verified features (billing ✅, system console ✅, license server, branding) per rule "document EXACTLY what the system already has."

---

## 4. Phases

---

### FASE 0 — Investigation & Engine Setup

**Goal:** recon complete, docs engine extensions landed, docs skill updated. **Investigation: ✅ DONE (2026-09-03, this file).**

- [x] **0.1 Engine extensions:** Mermaid rendering (vendored, `mermaid code blocks → <div class="mermaid">` + init on docs pages only), syntax highlight (vendored highlight.js 11.9.0), per-page ToC, sidebar from vault `INDEX.md` categories, breadcrumb. ✅ 2026-09-04 (commit `1371d4b`)
- [x] **0.2 Route split:** legacy `/admin/docs → /admin/help` redirects removed; real `/admin/docs/**` (auth) and public `/docs/**` (no auth) mounted on same engine; link rewrite público implementado. ✅ 2026-09-04 (`1371d4b`). *Pendiente (config-only, no-code): nginx vhost para `docs.<domain>` cuando se decida el subdominio.*
- [x] **0.3 Search upgrade:** ranking (título 10 / heading 5 / meta 3 / cuerpo 1 + bonus prefijo), snippet con contexto `<mark>`, paleta Cmd+K con tokens, scopes `/docs/search` (público) y `/admin/docs/search` (auth). ✅ 2026-09-04 (`1371d4b`)
- [x] **0.4 Docs skill update:** [`SKILL-reteia-docs.md`](./SKILL-reteia-docs.md) v2 (2026-09-04) con reglas inmutables: tono, callouts, regla de oro, segmentación, triggers de mantenimiento, front-matter obligatorio. ✅
- [x] **0.5 Front-matter convention:** `title, description, audience, tags, last_verified, status` parseado por `src/docs.ts` (parser propio, sin deps); baseline de 367 md sin front-matter en `docs/reference/NO_FRONTMATTER.md` (pass masivo Fase 1 en curso). ✅
- [x] **0.6 Coverage matrix:** `docs/reference/COVERAGE_MATRIX.md` — 95 rutas: 88 ✅ (92,6%), 2 ⚠️, 5 ❌ → guías en creación (Fase 1). ✅

**Acceptance criteria:**
- A Mermaid ERD block in `docs/developer/DATABASE_SCHEMA.md` renders as a diagram in both `/docs` and `/admin/docs`.
- `/docs/guides/TROUBLESHOOTING.md` is readable with no login; same URL under `/admin/docs` requires auth.
- Cmd+K finds "2FA" in under 300 ms on the vault.
- 🧑‍🤝‍🧑 A non-technical user navigates Quick Start from the public home without touching a raw `.md` file.

**Risks:** `markdown.ts` regex renderer breaks on nested constructs during Mermaid/highlight changes → mitigate with existing `src/*.test.ts` pattern, add `markdown.test.ts` cases before changing renderer.

---

### FASE 1 — Public Docs (user tier)

**Goal:** a stranger can install, connect a network, and publish a post using only public docs.

- [x] **1.1 Quick Start** (rewrite of `GETTING_STARTED.md`): 10-minute verified path: install → login → connect 1 network → generate 1 post → schedule. Every step screenshot-backed (Playwright-captured). ES + EN. ✅ 2026-09-04 (`2d88c4c`) — reescrito y verificado contra código; screenshots quedan como `<!-- screenshot: ... -->` placeholders hasta el batch de Fase 4; EN pendiente (follow-up).
- [x] **1.2 Guides migration pass:** ✅ 2026-09-04 (`2c82ca0` front-matter 367 docs + `2d88c4c` swarm A-Z de contenido). Screenshot audit: pendiente batch Fase 4.
- [x] **1.3 Troubleshooting hub:** ✅ 2026-09-04 (`2d88c4c` hub de síntomas; `0bf84b6` widget 👍/👎 en cada página pública, feedback en `docs/feedback.json`).
- [x] **1.4 API docs public page:** ✅ 2026-09-04 — `docs/api/README.md` renderizado en `/docs/api` (spec generado por script Fase 4, `3f85456`). Try-it forms: follow-up.
- [x] **1.5 Feedback + i18n plumbing:** ✅ parcial 2026-09-04 (`0bf84b6` widget 👍/👎 CSRF-safe, sin login); `*.en.md` resolution NO implementado → follow-up.
- [x] **1.6 Doc home + navigation:** ✅ 2026-09-04 (`1371d4b` home pública `/docs` con nav por categorías desde `INDEX.md`).

**Acceptance criteria:**
- 100 % of public pages: feedback widget, correct front-matter, at least one cross-link, zero orphan pages (check vs coverage matrix).
- Quick Start validated end-to-end by a non-technical tester on a clean install. 🧑‍🤝‍🧑
- ES/EN switch present on Quick Start, Troubleshooting, API.
- No login wall anywhere under `/docs`.

**Risks:** screenshot rot (guides change faster than captures) → Fase 4 automation is the fix; Fase 1 accepts a documented "screenshot pending" list rather than blocking.

---

### FASE 2 — Programmer Manual (private technical tier)

**Goal:** a senior developer can deploy, extend and debug the whole system from docs alone.

- [x] **2.1 Architecture:** ✅ 2026-09-04 (`2d88c4c` — manual verificado contra código, diagramas Mermaid C4/contexto; mapa de módulos enlazando man-pages).
- [x] **2.2 Database:** ✅ 2026-09-04 (`2d88c4c` split por dominio verificado; ERD generado por script en `3f85456` → `docs/developer/ERD.generated.md`).
- [x] **2.3 AI systems:** ✅ 2026-09-04 (`2d88c4c` — LLM router, privacy mode, cost caps, pipeline Knowledge/Prompt Factory, embeddings/RAG; diagramas de secuencia verificados contra `src/llm.ts`, `src/rag.ts`).
- [x] **2.4 Deployment & ops:** ✅ 2026-09-04 (`2d88c4c` runbooks desde README/INSTALL/PORTABILITY/DEPLOYMENT verificados).
- [x] **2.5 Security:** ✅ 2026-09-04 (`2d88c4c` — copia canónica en `docs/developer/SECURITY_ARCHITECTURE.md`, claims de auth/2FA/RBAC/licencia verificados contra código, threat model Mermaid).
- [x] **2.6 ADRs:** ✅ 2026-09-04 (`2d88c4c` — ADR-0001 + estructura en `docs/developer/adr/`).

**Acceptance criteria:**
- Every claim in the manual traceable to code or a test (spot-check 20 assertions).
- ERD regenerates deterministically (`bun run generate-erd` diff is empty after no schema change).
- 🧑‍🤝‍🧑 Deployment runbook executed by a non-dev following only the numbered steps, on a fresh VM.
- Private corpus invisible when logged out (curl checks, incl. direct `.md` URL guesses).

**Risks:** 115 KB schema split breaks Obsidian links → keep old file as generated aggregate; split pages generated, not hand-maintained.

---

### FASE 3 — White-Label Manual (private commercial tier)

**Goal:** an agency owner can rebrand, price and resell Reteia without asking engineering.

- [x] **3.1 Resale model:** ✅ 2026-09-04 — `docs/reseller/SETUP.md` + `CLIENTES.md` (single-tenant, licencia Ed25519, ops dashboard, billing manual sin cobro automático — verificado en código).
- [x] **3.2 Branding:** ✅ — cubierto en `SETUP.md` (brand wizard `/admin/brand`, 5 colores, logos PWA, dominio + Let's Encrypt, brand override remoto). Screenshots: pendiente Fase 4.
- [x] **3.3 Clients & pricing:** ✅ — `CLIENTES.md` + `PRICING.md` (modelo marcado ⚠️ sugerencia, sin cobro automático en código).
- [x] **3.4 Legal templates:** ✅ — `PLANTILLAS_LEGALES.md` con disclaimer ❗ obligatorio.
- [x] **3.5 Support playbook:** ✅ — `SOPORTE.md` (tickets, SLA, consola de sistemas, escalado como acuerdo comercial).

**Acceptance criteria:**
- Owner role can follow resale onboarding start-to-finish without terminal access. 🧑‍🤝‍🧑
- Every legal template carries the disclaimer and a "last reviewed" date.
- Manual states, per feature, the exact plan/version that introduced it (no speculation).

**Risks:** billing/pricing features still evolving → version-stamp every claim; manual regenerated per release.

---

### FASE 4 — Automation

**Goal:** docs self-maintain on every release; humans only write prose. **✅ COMPLETED 2026-09-04 (`3f85456`)** — 5 scripts operativos (`generate-erd`, `generate-openapi`, `capture-screenshots` vía Playwright, `validate-docs`, `update-ai-providers`), todos en `package.json`. **Follow-up: `record-tutorials` (videos ES/EN con subtítulos) — ✅ implementado 2026-09-06 (script + `--smoke` + tests + wiring `docs:record*`); queda la corrida real completa de flujos para refrescar videos en guías.** CI hooks/console one-click: follow-up.

| Script | Base | Work |
|---|---|---|
| `capture-screenshots` | exists | add annotation pass, route manifest, per-release CI hook, auto-PR with updated PNGs |
| `record-tutorials` | `e2e-video.ts`/`record-tests.ts` | 2–3 min flows, 1080p, ES/EN `.vtt` subtitles (whisper.cpp local via Ollama — **fallback: LLM transcript + timed .vtt from Playwright step trace**), no long intro |
| `generate-erd` | new | migrations/`db.ts` → Mermaid ERD into database doc; runs on schema-touching commits |
| `generate-openapi` | `api-docs.ts` | strict OpenAPI 3.1 + zod schemas; live `/docs/api` renderer with try-it |
| `reindex-chatbot` | Fase 5 | rebuilds docs RAG index; runs after every docs change |
| `validate-docs` | new | CI: broken links, missing screenshots, stale `last_verified` (>90 days), example-code smoke test |
| `update-ai-providers` | new | reads live config → updates AI-providers table doc when provider list changes |

**Acceptance criteria:**
- Merge to main with UI change → screenshot PR opens automatically; with schema change → ERD diff opens; with route change → OpenAPI diff opens.
- All 7 scripts runnable from package.json scripts; failures block release via CI.
- 🧑‍🤝‍🧑 Scripts are one-click from the system console (admin UI button), not CLI-only.

**Risks:** whisper subtitle quality ES → fallback path is mandatory, not optional; Playwright video flakiness in CI → retry + manual trigger in console.

---

### FASE 5 — Docs Chatbot

> ✅ 2026-09-04 COMPLETADO (`0bf84b6`) — scope acordado admin-only, sin embeddings: `src/docs-chat.ts` (chunker por secciones + retrieval por términos reutilizando scoring de `searchDocs` + fallback sin LLM), rutas POST `/admin/docs/chat{,/reindex,/feedback}`, widget flotante con design tokens en `/admin/docs`, feedback en `docs/chat-feedback.json`. Embeddings/vector top-k y widget público: follow-up post-rediseño.

**Goal:** ask anything, get an answer with a deep link, in the panel's own look.

- [x] **5.1 Corpus:** ✅ 2026-09-04 (`0bf84b6` — chunker por secciones front-matter-aware sobre docs públicas + privadas; scope acordado: sin embeddings, retrieval por términos). Embeddings vectoriales: follow-up.
- [x] **5.2 Retrieval:** ✅ 2026-09-04 (`0bf84b6` — reutiliza scoring de `searchDocs`; filtro RBAC antes del retrieval: rutas bajo `/admin/docs/**` con auth, verificado 403 sin login).
- [x] **5.3 Answer layer:** ✅ 2026-09-04 (`0bf84b6` — router `src/llm.ts`, respuesta con "Fuente: [doc](deep link)", read-only sin tool-use).
- [x] **5.4 UI:** ✅ 2026-09-04 (`0bf84b6` — widget flotante token-native en `/admin/docs` con mensaje de bienvenida y sugerencias; memoria solo de sesión). Widget en `/docs` público: follow-up post-rediseño.
- [x] **5.5 Self-update:** ✅ 2026-09-04 (`0bf84b6` — POST `/admin/docs/chat/reindex`, rebuild idempotente).

**Acceptance criteria:**
- 20-question golden set (10 public, 10 private): ≥ 85 % correct with source link; 0 private leaks to anonymous users (adversarial prompt test).
- Answer latency < 10 s with local Ollama provider.
- 🧑‍🤝‍🧑 Suggested questions shown on empty state ("¿Cómo conecto LinkedIn?").

**Risks:** RAG over stale docs amplifies errors → Fase 4 `validate-docs` gate feeds this phase; hallucinated deep links → citation checker validates links exist before rendering.

---

### FASE 6 — Final Validation

**Goal:** prove the system serves dummies, developers and resellers alike. **Ejecución técnica ✅ 2026-09-04** (validación e2e completa). Validación humana 🧑‍🤝‍🧑 y CI de 30 días: seguimiento permanente.

- [x] **6.1 Doc tests:** ✅ técnico 2026-09-04 — `bun scripts/validate-docs.ts` en verde (379 front-matter, 493 links, 65 mermaid, 0 errores); tests docs 30/30. *La métrica de 30 días consecutivos en CI queda como seguimiento.*
- [ ] **6.2 Non-technical validation:** pendiente — 3 scripted user tests con testers no técnicos (CM, agency owner, developer). 🧑‍🤝‍🧑 *Follow-up permanente; el usuario ya tiene tutorial de pruebas.*
- [ ] **6.3 Feedback review:** pendiente — dashboard 👍/👎 en producción; cada página < 70 % positivo genera ticket de rewrite. *Follow-up permanente (los datos ya se recolectan).*
- [x] **6.4 Segmentation audit:** ✅ 2026-09-04 — crawl sin auth de `/docs` sin contenido privado; `/admin/docs/**` redirige a login (302); chatbot sin auth → 403.
- [x] **6.5 Sign-off:** ✅ 2026-09-04 — skill [`SKILL-reteia-docs.md`](./SKILL-reteia-docs.md) actualizada, [`BACKLOG.md`](./BACKLOG.md) actualizado, este backlog cerrado. CI wiring: follow-up.

**Acceptance criteria:** all of the above green + user sign-off. Then update [`SKILL-reteia-docs.md`](./SKILL-reteia-docs.md), [`BACKLOG.md`](./BACKLOG.md), and close this backlog.

---

## 5. Explicitly out of scope

- Rewriting the 123 guides' prose in bulk (only below-bar pages are rewritten).
- Migrating internal project docs (backlogs/memory/skills) into any published corpus.
- Algolia or any paid search/docs SaaS.
- Replacing `markdown.ts` with a npm Markdown parser (current renderer + tests is sufficient).
- Starlight/Docusaurus adoption (evaluated and rejected, § Decision 1).

## 6. Stop rule

**This backlog is planning output. No phase starts without explicit user GO. After each phase: validated demo → user OK → next phase.**

---

## 7. Follow-ups abiertos (post-cierre 2026-09-04)

1. ~~`record-tutorials`~~ — ✅ implementado 2026-09-06 (feature/design-system-overhaul): `scripts/record-tutorials.ts` (flujos quick-start + connect-social, 1080p, ES/EN .vtt desde step trace + narración LLM Ollama→OpenRouter→labels; whisper no disponible en Ollama local — confirmado, fallback activo), `--smoke` y `--probe`, helpers puros testeables en `scripts/record-tutorials-lib.ts` (13 tests), wiring `docs:record` / `docs:record:smoke`. ✅ Corrida real completa 2026-09-06 contra dev local (`PANEL_URL=http://127.0.0.1:4322`): ambos flujos grabados en 1080p (`quick-start.mp4` 17 min, `connect-social.mp4` 1:36) con subtítulos ES/EN y metadata; guías `GETTING_STARTED.md`/`.en.md` actualizadas con los links (sección 🎥 con paridad ES/EN). Nota: el script usa `PANEL_URL` de `.env`, que apunta a la URL pública caída (27443) — para corridas locales hay que pasar `PANEL_URL` explícito.
2. ~~i18n `*.en.md` para top-10 páginas públicas~~ — ✅ implementado 2026-09-04 (commit `5486f58`): las 10 guías top tienen hermano `.en.md` (`lang: en`, `audience: public`) con selector ES/EN; script `scripts/translate-docs-en.ts`. Bonus 2026-09-06: corregidas las referencias de imágenes rotas en `GETTING_STARTED.en.md` (apuntaban a `/screenshots/quick-start-*.png` inexistentes).
3. ~~Try-it forms en `/docs/api`~~ — ✅ implementado 2026-09-04 (commit `5486f58`): `docsApiTryIt()` en `views.ts` con 3 forms (feedback, búsqueda, chat) sobre los endpoints públicos reales, renderizado en `/docs/api/README.md`.
4. ~~Batch de screenshots reales vía `capture-screenshots`~~ — ✅ corrido 2026-09-06: 9 capturas (`docs-*.png`, `panel-docs-*.png`) contra `http://127.0.0.1:4322` + 16 de `capture-help-screenshots.ts` (incluye `admin-login.png` y `panel-wizards.png` nuevos, targets agregados al script). Placeholders reemplazados en `GETTING_STARTED.md`/`.en.md`; queda solo `quick-start-install-terminal` (SSH manual, ver `docs/reference/SCREENSHOTS_PENDING.md`).
5. ~~Chatbot docs en `/docs` público + embeddings vectoriales~~ — ✅ implementado 2026-09-06 (feature/design-system-overhaul): widget flotante `docsPublicChatWidget()` en todas las páginas públicas de `/docs` (bienvenida, chips contextuales por guía, skeleton loader, citas con "Leer más" deep-link, feedback 👍/👎 persistido en `docs/chat-feedback.json`, `prefers-reduced-motion`); endpoints públicos `POST /docs/chat` y `/docs/chat/feedback` con rate-limit por IP; retrieval hard-filtrado a `audience: public` (`publicChunkCorpus`) con re-ranking opcional por embeddings (`rankPublicChunks`, caché en memoria invalidado en rebuild). Doc pública nueva: `docs/guides/ASISTENTE_DOCUMENTACION.md`. Tests en `src/docs-chat.test.ts`. *Pendiente: validación humana con testers no técnicos (permanente).*
6. ~~CI hooks + botón one-click en consola admin para los 5 scripts~~ — ✅ implementado 2026-09-06 (feature/design-system-overhaul): tareas one-click (ahora 6, incluye `reindex`) en Consola del sistema (`src/docs-automation.ts` + `src/system-console-routes.ts`), con captura de salida, timeout determinístico y guard de concurrencia (la 2ª corrida de la misma tarea se rechaza con 409 y mensaje humano); botones async con estados idle→running→done/error, toasts (éxito auto-cierra 4 s, error fijo con `role="alert"`) y salida resumida legible (`src/views.ts`); auth JSON-aware (401/403 con microcopy, redirect al login para navegadores). Tests: `src/docs-automation.test.ts` (14). CI hooks: no hay `.github/workflows` en el repo → activación **opt-in** documentada vía `scripts/install-git-hooks.sh` (pre-push con `docs:validate`; instrucciones en `docs/guides/ASISTENTE_DOCUMENTACION.md`). 🚧 **La activación del hook queda a cargo del humano** (correr `bash scripts/install-git-hooks.sh` y commitear/pushear lo decidido; si más adelante se crea CI remoto, migrar a workflow `docs.yml`).
7. Validación humana 6.2/6.3 con testers no técnicos (permanente).
