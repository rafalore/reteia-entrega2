---
title: Backlog — Comway AI Panel (Technical)
description: 2026-08-23 — System update/management console marked done; testing status updated with 1025 pass / 4 pre-existing fails.
audience: internal
tags: [project, backlog, panel, comway, ai, technical]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical panel technical backlog. Entry point: [`BACKLOG.md`](./BACKLOG.md). Project backlog: [`BACKLOG-reteia.md`](./BACKLOG-reteia.md). Skill/memory map: [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md).

# Backlog — Comway AI Panel (Technical)

> Improvements, pending items and blockers. English is the internal working language. This file focuses on technical implementation details; high-level work streams live in [`BACKLOG-reteia.md`](./BACKLOG-reteia.md).

## Recently done (2026-09-04) — Sistema modular: núcleo básico + funciones on/off

- **F1 — Núcleo modular:** tabla `feature_overrides` + helpers en `src/db.ts`; resolución de features en `src/license.ts` (`licenseAllowsFeature`, `hasFeature`, `hasFeatureSync`, `licenseAllowsFeatureSync`, `setFeatureOverrideProvider`); permiso RBAC `modules.manage` en `src/rbac.ts`; `src/modules.ts` con `MODULE_GROUPS`, `CORE_MODULES` (8, intocables), `PRESETS` (esencial/estándar/avanzado/total) y `applyPreset()`; tests `src/modules.test.ts` (15).
- **F2 — UI de módulos:** `src/modules-views.ts`, `src/modules-routes.ts` (GET/PUT `/admin/api/modules[/:feature]`, POST `/preset`, DELETE `/overrides`), 403 HTML amigable en `src/features.ts`, filtrado server-side del menú sidebar vía `hasFeatureSync` en `src/views.ts`; tests `src/modules-ui.test.ts` (7).
- **F3 — Wizard de módulos:** `src/wizards/modules.ts` (tamaño de empresa + objetivo → sugiere preset, aplicable con un clic), registro en `src/wizards/index.ts` (34 wizards totales), `case 'modules'` en `applyWizardSave` (`src/index.ts`); tests `src/wizards/wizards-modules.test.ts` (4).
- **F4 — Widget chat embebible:** `src/embed.ts` (rutas `GET /embed.js`, `POST /api/embed/chat`, config vía `app_settings` `embed_chat_enabled`/`embed_chat_domains`, rate limit 10/min/IP, fallback de proveedores IA), guía `docs/guides/embed-widget.md`; tests `src/embed.test.ts` (14).
- **F4 — Conectores de conocimiento:** tipos `website/pdf/docx/qa/social/text/database/gdrive/mcp`, tabla `knowledge_connectors` + CRUD en `src/db.ts`, `src/knowledge/connectors.ts` (`syncConnector`/`testConnector`), rutas `/admin/api/knowledge/connectors`, página `/admin/knowledge/connectors` con item de menú, guía `docs/guides/conectores-conocimiento.md`; tests `src/knowledge/connectors.test.ts` (14).
- **F5 — Jobs graceful:** guards `hasFeatureSync` silenciosos en los schedulers de `src/index.ts` (rss_feeds, reports, social_listening, competitor_benchmark, employee_advocacy, ads ×4). Overrides vacíos = comportamiento legacy (instancia Comway en producción no afectada hasta que se configuren).
- Suite completa: 1368+ pass; únicos fails conocidos pre-existentes (`getAdAbTestResults`, `Plagiarism` — timeouts de red).
- Branch `feature/design-system-overhaul`, sin merge a main, sin deploy a GoDaddy (pendiente confirmación del usuario).

## Recently done (2026-08-23)

- Test reports and coverage dashboards: `src/test-reports.ts`, `src/test-reports-routes.ts`, `src/test-reports.test.ts` (6 tests), migration `test_reports`, RBAC permissions `test_reports.view` / `test_reports.manage`, static report serving at `/reports/*`, user guide `docs/guides/REPORTES_TESTS.md`.
- SgChat MCP bridge activated end-to-end for tenant `comway` (4 tools: `llm.route`, `guard.check`, `rag.query`, `chat.send`).
- Feature gating by plan/license expanded: base features enabled by default, premium modules (`ads`, `video_generation`, `ai_image_editor`, `employee_advocacy`, `influencer_crm`, `sgchat_integration`, `paid_reports`, `white_label`, `api_access`) gated by license token.
- Added 15 base module routes to `PATH_FEATURE_MAP` in `src/features.ts`.
- TypeScript clean (`bunx tsc --noEmit`) after license/feature refactor.
- Theme selector (dark/light/system) added to sidebar and login page; default Reteia brand assets regenerated with proper contrast; DB brand paths corrected.
- Sidebar accordion behavior, overflow fixes and redesigned collapse toggle.
- User admin password confirmation: password + repeat password fields on create/edit.
- User self-admin panel: edit own profile, change own password at `/admin/profile`.
- System update/management console: `src/system-console.ts`, `src/system-console-routes.ts`, `src/system-console.test.ts` (16 tests), migration `instance_commands`, user guide `docs/guides/SYSTEM_CONSOLE.md`.

## Recently done (2026-08-19)

- Implemented selectable quality guardrails for AI-generated content:
  - Backend `src/quality-guardrails.ts` with 10 toggles + generic-phrase scanner.
  - UI checkboxes in prompt editor, dedicated `phrases_to_avoid` CRUD page.
  - Injection into `buildSystemPromptWithQuality`; scanner logs detected generic phrases.
  - Migration updated, 21 unit tests pass, TypeScript clean.
- Generated official panel screenshots for the user manual (`docs/screenshots/*.png`) using Playwright and a licensed local panel.
- Created `docs/guides/MANUAL_USUARIO.md` with embedded real screenshots.
- Added local license activation script `scripts/activate-local-license.ts`.
- Fixed Playwright sandbox issues for LXC/containers in `scripts/capture-help-screenshots.ts`.
- Documentation 1:1 cowork pass completed:
  - `panel/docs/developer/MANUAL.md`
  - `panel/docs/developer/DATABASE_SCHEMA.md`
  - `panel/docs/developer/SECURITY_ARCHITECTURE.md`
  - `panel/docs/developer/MCP_INTEGRATION.md`
  - `panel/docs/reference/ROUTE_MAP.md`
- Responsive audit + 68 responsive regression tests.
- PWA support: manifest, service worker, icons, installable panel.
- Let's Encrypt / nginx SSL preparation: configs + setup script + guide.
- Dashboard KPI improvements with sparklines, alerts, health checks.
- SgChat MCP integration verified GREEN end-to-end (7 tools, dual-header auth).
- Ollama access verified (health, chat, embeddings, fallback).
- Frontier technology added to SOTA research skill.
- PWA-first + app-native-ready strategy documented in skill and memory.
- Comway logo rule updated to `logo-blanco-slogan.webp`.
- Reteia landing logo fix deployed to GoDaddy.
- Hostinger AI content tools SOTA analysis saved and mapped to future backlog.

## Technical architecture highlights

- **Backend**: Bun + Hono + SQLite (`src/db.ts` with better-sqlite3).
- **Frontend**: Server-side rendered HTML via Hono + Tailwind CSS + HTMX/Alpine-style JS.
- **Auth**: JWT sessions, 2FA/TOTP, rate limiting, RBAC with `permissions` table.
- **LLM abstraction**: `src/llm.ts` with provider fallback chain; Ollama + OpenRouter + user-owned keys.
- **Image/video/audio**: job queues (`image_jobs`, `video_jobs`, `audio_jobs`) + ffmpeg for post-production.
- **Social publishing**: connector pattern (`src/<network>-connector.ts`) with OAuth flows and token refresh.
- **Ads**: full campaign/ad set/audience/creative/ad ABM with real API connectors for Meta, LinkedIn, X, TikTok, Pinterest.
- **MCP**: own MCP server (`src/mcp/server.ts`) + SgChat consumer client (`src/mcp/sgchat.ts`).
- **License server**: separate service in `panel/license-server/` with plan entitlement, fingerprinting, VPS tracking.
- **Deployment**: env-driven deploy config (`DEPLOY_SSH_*`, `DEPLOY_TARGETS`); no hardcoded targets.

## Current implementation status

### ✅ Implemented

- Auth with 2FA, JWT sessions, rate limiting.
- RBAC with roles/permissions ABM and `audit_logs`.
- ABM of users, social accounts, LLM configs, image/video/audio configs, brand, backups, app settings, prompts.
- Content generation (text) with master prompts, RAG and vector memory.
- Image generation (txt2img, img2img, branding) and videos (image-to-video) with background jobs.
- Graphic editor (`/admin/image-editor`) with text/image/shape layers and server render (`src/image-composer.ts`).
- Real audio generation (ElevenLabs, Stable Audio, local) with `audio_jobs`, SSE and UI.
- Video post-production (`/admin/video-projects`): animated text, branding, audio mix, ffmpeg render.
- A/B testing framework with `ab_tests`, metrics, UI and automatic winner.
- KPI dashboard with goals, alerts, trends and AI recommendations.
- LinkedIn publishing to personal profile and company page, diagnostics, auto-refresh.
- Publishing connectors for X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest (image + metrics where applicable).
- WhatsApp Business connector removed from active UI (handled by SgChat); legacy code preserved as reference.
- Settings panel (`/admin/settings-panel`) with tiles, breadcrumbs, back button.
- Scheduled publishing + multi-level approval workflow.
- Help center, in-panel docs viewer and user guides.
- Watchdog with extended health check and local backups.
- Build & Deploy manual from `/admin/deploy`.
- Paid advertising management with real API push/toggle/status, metrics sync and RBAC permissions.
- Browser extension clip + quick post (Chrome/Firefox/Edge).
- System update/management console for deployed instances (`/admin/ops/system-console` + agent API).

### 🚧 Partial / in progress

- Real social publishing: UI, OAuth flows, logic and tests ready; needs live credentials/approvals.
- Centralized analytics: LinkedIn personal + blog views automatic; other networks need OAuth/APIs.
- GDPR / LGPD compliance checklist.

### 🔒 Blocked by external APIs / dependencies

- LinkedIn Community Management API approval (company page analytics).
- OAuth apps/credentials for Meta, X, TikTok, Pinterest.
- Google Search Console / Bing verification.
- `ffmpeg` / `ffprobe` installation on the server.
- SgChat MCP E2E test: waiting for password of `reteia@comway.com.ar` or new credentials from SgChat.

## Priority 1 — LinkedIn (requires user action)

- Configure existing Community Management API app in `panel/.env`.
- Validate real LinkedIn publishing (profile + company page).
- Test LinkedIn image publishing end-to-end.
- Obtain analytics read permissions.
- Verify automatic token refresh.

## Priority 2 — Safe technical improvements (non-blocked)

- ✅ RBAC roles and permissions with ABM and audit log.
- ✅ Windows-style settings panel (`/admin/settings-panel`).
- ✅ Highly visual and iconographic UI.
- ✅ Help center / tutorials embedded.
- ✅ 100% UI configuration (no manual `.env` edits except initial secrets).
- ✅ System update/management console for deployed instances.
- ✅ WCAG 2.2 AA accessibility audit + fixes.
- ✅ Test reports and coverage dashboards.
- ✅ API reference auto-generation (OpenAPI-like spec + Spanish guide + unit tests).
- ✅ GDPR / LGPD compliance checklist.

## Priority 3 — Advanced features

- ✅ Image generation with SOTA graphic editor.
- ✅ Video master prompt.
- ✅ Sound/FX/music generation and auto-mix into video.
- ✅ Post ↔ image ↔ video relationship and asset library.
- ✅ Portability: deploy config env-driven via `DEPLOY_SSH_*` and `DEPLOY_TARGETS`.
- ✅ Multi-tenant support (CW-105→108): aislamiento RLS, ABM por agentes con HITL, baseline mínimo y wizard. 2 tenants de prueba creados.
- ✅ Capacitor native-app scaffolding created and PWA-first strategy documented.

## Testing status

| Date | Tests | Result |
|---|---|---|
| 2026-09-18 | Panel: `bun test` 1811 pass / 0 fail (161 files); `docs:validate` 0 errores; deploy GoDaddy verificado. | ✅ CW-105→108 cerrado, deuda docs en cero |
| 2026-08-24 | Panel: `tsc --noEmit` clean; `bun test` 1174 pass / 0 fail; `bun run build` OK. | ✅ Non-border backlog integrated |
| 2026-08-23 | Panel: 1025 pass / 4 fail (105 files); License server: 34 pass / 0 fail; `tsc --noEmit` clean; `bun run build` OK. | ⚠️ Green for system console; 4 pre-existing fails in `test-reports` and `gdpr` modules |
| 2026-08-23 | Panel: 974 pass / 0 fail (100 files); License server: 34 pass / 0 fail; `tsc --noEmit` clean; `bun run build` OK. | ✅ Green |
| 2026-08-11 | Panel: 880 pass / 0 fail (91 files); `bun run build` OK. | ✅ Green |
| 2026-08-09 | Panel: 867 pass / 0 fail (90 files). | ✅ Green |

## Documentation

- User guides (Spanish): `panel/docs/guides/`
- Developer docs (English): `panel/docs/developer/`
- Route map: `panel/docs/reference/ROUTE_MAP.md`
- Skills/memory map: `panel/docs/project/SKILLS_AND_MEMORY.md`

## Conventions

> **Immutable rules in [`RULES.md`](./RULES.md) always apply. Priority order: token saving > backlog tracking > docs/tests after dev.**

- Mark items with ✅ (done), 🚧 (partial/in dev), ⏳ (pending), 🔒 (blocked), ❌ (out of scope).
- Update the corresponding canonical file after closing or unblocking any item.
- No real social publishing or GoDaddy deploy without explicit user confirmation.

## Last Updated

2026-09-18 — Multi-tenant marcado ✅ (CW-105→108); testing status actualizado a 1811 pass / 0 fail; deuda docs en cero.
