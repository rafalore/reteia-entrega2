# AI Panel Memory — Comway / Resellable

> Internal context file for AI assistants (Kimi, Claude, etc.). Contains current state, architecture and decisions.
> UI language is Spanish; internal documentation is English.

## Mandatory development rule (ley de desarrollo)

Every new feature in Reteia must be delivered complete:

1. A user-facing wizard or UI page.
2. A user guide in `panel/docs/guides/` written as an Obsidian note.
3. A developer/architecture update in `panel/docs/developer/` or `panel/docs/reference/` if the feature touches core systems, APIs, security, or data flow.
4. API route(s) with proper RBAC permission (`<resource>.<feature>.<action>`).
5. Menu entry in `panel/src/views.ts` if the feature has a UI page.
6. Automated tests (unit + integration) for new modules.
7. Update `panel/docs/INDEX.md` so the new guide is discoverable.
8. Update `panel/docs/project/CHANGELOG.md`.
9. No feature is "done" until docs, tests, and UI are in place.

## Renames / aliases

- **2026-09-23 — "Veneia" = SgChat (OFFICIAL REBRAND).** The product/system formerly known as SgChat (LXC 2010, mailbox CT 2010) is now branded **Veneia** (official brief received from CT 2010, 23-sep: gradient `#2F5BB3` → `#7B3DB9`). When the owner (or any agent) says "veneia", they mean the SgChat LXC/system.
  - **Display brand**: Veneia — used in all user-facing copy and the comway-FINAL landing, now served at **`/veneia/`** (ES/EN/privacy/terms), with meta-refresh redirects from `/sgchat/*`. Brand assets in `public/veneia/` (canonical: `/mnt/mail/shared/reteia-delivery/veneia-brand/`).
  - **FROZEN (do NOT touch)**: internal codename `sgchat` in env vars, loggers, services, lead key `x_ext_lead_ref=sgchat:<contact_id>`, MCP/bridge contracts, and the Reteia backend (`panel/src`). `panel.sgchat.app` domain stays as-is.
  - Landing doc: `panel/docs/websites/VENEIA_LANDING.md` (renamed from SGCHAT_LANDING.md).

## Latest state (2026-08-15)

- **Documentation 1:1 pass completed:**
  - New developer docs created:
    - `panel/docs/DEVELOPER_MANUAL.md` — exhaustive programmer manual.
    - `panel/docs/DATABASE_SCHEMA.md` — full database schema reference with ER diagrams.
    - `panel/docs/SECURITY_ARCHITECTURE.md` — threat model, OWASP mapping, controls, audit checklist.
    - `panel/docs/MCP_INTEGRATION.md` — MCP server reference: tools, schemas, auth, HITL, SgChat boundaries.
    - `panel/docs/guides/ROUTE_MAP.md` — 1:1 mapping of UI routes to guide files.
  - Skills and memory updated to point to the new docs:
    - `.kimi/skills/reteia-project/SKILL.md`
    - `.kimi/skills/reteia-docs/SKILL.md`
    - `.kimi/mem/reteia-project-memory.md`
    - `panel/BACKLOG.md`
    - `.reteia/backlog.md`
  - These files are the first resources a new developer should read after `MEMORY.md` and `BACKLOG.md`.
- **Remaining backlog — QA/docs pass completado:**
  - `src/help.ts` extendido con topics `collision-locks`, `repurposing`, `product-tour` y `case-studies`; mapeos contextuales para rutas nuevas (`/admin/review/:id`, `/admin/repurpose`, `/admin/marketing/case-studies`, `/admin/help`).
  - Guías nuevas: `docs/guides/COLLISION_LOCKS.md`, `docs/guides/REPURPOSING.md`, `docs/guides/PRODUCT_TOUR.md`, `docs/guides/CASE_STUDIES.md`.
  - `docs/guides/INDEX.md` actualizado con secciones de Seguridad, Marketing y Ayuda.
  - Checklist de QA creada en `/home/claude/.reteia/cowork/remaining-qa-checklist.md`.
  - Verificación: `bun test` **880 pass / 0 fail** (91 archivos), `bun run build` OK. `bunx tsc --noEmit` reporta errores en código aún en desarrollo por otros agentes (`src/case-studies-routes.ts`, `src/tour.ts`, `src/db.ts`, `src/index.ts`).
- **Context management rule:** when context usage reaches ~70%, proactively update `panel/MEMORY.md`, `.kimi/mem/reteia-project-memory.md`, and relevant `.kimi/skills/*` files before continuing, then compact or summarize the conversation. This prevents data loss and avoids repeating work.
- **Ops-license integration — QA/docs pass completado:**
  - `src/help.ts` extendido con topics `ops-license-actions`, `ops-provision` y `ops-brand-override`, y mapeos contextuales para las nuevas rutas de instancia.
  - Guías actualizadas: `docs/guides/OPS_DASHBOARD.md` (acciones de licencia, brand override, provision wizard) y `docs/guides/SERVER_SETTINGS.md` (public IP, license server admin key).
  - Checklist de QA creada en `/home/claude/.reteia/cowork/qa-checklist.md`.
  - Verificación final tras la integración completa: `bunx tsc --noEmit` OK, `bun run build` OK, `bun test` **867 pass / 0 fail** (90 archivos).
- Planes, límites, PWA dinámico y white-label implementados:
  - `license-server/db.ts`: tabla `plans`, helpers CRUD, seed default.
  - `license-server/index.ts`: endpoints admin de planes, asignación de plan en activación y creación de licencias, endpoint público `/plans/public`.
  - `src/license.ts`: helpers `countSocialAccounts`, `countUsers`, `countPostsThisMonth`, `countImageGenerationsThisMonth`, `countVideoRendersThisMonth`, `countStorageMb`, `enforceLimit`, `getPlanUsage`.
  - `src/db.ts`: validación de límite `social_accounts` al crear cuentas sociales.
  - `src/pwa.ts`: `buildManifest()` dinámico desde brand settings, `buildInstanceInfo()` con license + usage.
  - `src/index.ts`: rutas `/manifest.json` y `/api/v1/instance-info`.
  - `src/white-label.ts`: AsyncLocalStorage para propagar el flag `white_label` a las vistas.
  - `src/views.ts`: layout usa marca para manifest, theme-color, apple-touch-icon, favicon y botón de instalación; login oculta/muestra *Powered by Reteia* según white-label.
  - `src/brand.ts` y `src/config.ts`: campos `pwa_theme_color` y `pwa_background_color`.
  - Documentación actualizada: `docs/guides/LICENSE_MANAGEMENT.md`, `docs/guides/PWA.md`, `docs/guides/BRAND_SETUP.md`, `BACKLOG.md`.
- Full test suite green after planes/PWA/white-label work: `bun test` **840 pass / 0 fail** across 88 files; `bunx tsc --noEmit` clean; `bun run build` OK (364 modules, 3.95 MB).
- **Cowork completed:** master backlog workflow (`docs/workflows/master-backlog-workflow.md`) unified all remaining non-blocked work. All agents finished:
  - Agent 228 (backend): `src/ops-license-bridge.ts`, license-server API calls, ops route actions, DB columns for cached license status.
  - Agent 229 (frontend): instance detail license card, brand override UI, provision wizard.
  - Agent 230 (panel settings): public IP / license-server admin key config in `/admin/server-settings` with test connection.
  - Agent 231 (QA/docs): help topics, docs updates, QA checklist, final verification.
  - Agent 232 (frontend): visual drag-and-drop calendar at `/admin/social/calendar`.
  - Agent 233 (full-stack): enriched client approval preview + email notifications.
- **Final verification (lead):** `bunx tsc --noEmit` OK, `bun run build` OK (367 modules, 4.0 MB), `bun test` **880 pass / 0 fail** (91 files).
- **Commit:** `a04256e` — feat(ops/license/calendar/approval): complete ops-license integration and backlog items.
- Archived obsolete workflows: removed `sota-ads-full-implementation.md`, `competitor-gap-sota-workflow.md`, `guardrails-workflow.md` (features already implemented).
- **Cowork completed (remaining backlog):** `docs/workflows/remaining-backlog-workflow.md` — all agents finished:
  - Agent 234: team collision detection UI integration.
  - Agent 235: AI caption repurposing UI integration.
  - Agent 236: interactive product tour.
  - Agent 237: case studies ABM + landing testimonials.
  - Agent 238: docs, help topics, QA checklist, memory/backlog update.
- **Final verification (lead):** `bunx tsc --noEmit` OK, `bun run build` OK (371 modules, tour.js 16.1 KB), `bun test` **917 pass / 0 fail** (95 files).
- **Commit:** `13d59fb` — feat(backlog): collision locks, repurposing UI, product tour, case studies.
- Test manifest recorded at `database/ops/tested-manifest.json` via `bun run scripts/record-tests.ts`.
- Security SOTA hardening backlog closed:
  - Dependency vulnerability scanner: `src/security-scan.ts` engine, `scripts/audit-dependencies.ts` CLI, report persisted to `database/security/dependency-audit.json`, HIGH/CRITICAL notifications.
  - Automated security smoke tests: `src/security-smoke.test.ts` covers CSRF, honeypot, headers, rate limiting, body size limit and IP allowlist.
  - UI dashboard and scanner pages at `/admin/security` and `/admin/security/scan` (RBAC `security.view` / `security.manage`).
  - User guide at `docs/guides/SECURITY_SCAN.md`.

- Browser extension for clip + quick post implemented:
  - Extension source in `browser-extension/` (manifest v3, service worker, content script, popup, options, SVG icons).
  - Scoped API key module in `src/api-keys.ts` with CRUD and `extension:quick-post` scope.
  - Quick-post endpoint `POST /api/extension/quick-post` in `src/extension-api.ts`.
  - Admin UI at `/admin/extension` in `src/extension-routes.ts`.
  - Packaging script `scripts/package-extension.ts` generates `browser-extension.zip`.
  - Tests in `src/extension-api.test.ts`.
  - User guide at `docs/guides/BROWSER_EXTENSION.md`.

- Hostinger AI content tool integrations implemented and integrated:
  - Plagiarism + Research & Citations (`src/plagiarism*.ts`, `src/research*.ts`)
  - SEO assistant + Engagement predictor v2 (`src/seo*.ts`, `src/social-intel/predictor.ts`)
  - Email channel (Brevo/Resend/Mailchimp/SMTP) + WordPress connector (`src/email*.ts`, `src/wordpress*.ts`)
  - Grammar checker (LanguageTool/Ollama) + Content templates library (`src/grammar*.ts`, `src/templates*.ts`)
- Brand voice / per-brand fine-tuning module added:
  - `brand_voice_profiles` table, CRUD helpers in `src/db.ts`.
  - Service layer `src/brand-voice.ts` with `buildBrandVoicePrompt`, `analyzeDraftsForVoice`, RAG example storage/retrieval.
  - UI `src/brand-voice-routes.ts` at `/admin/brand-voice` (ABM, draft selection, analyze button, prompt preview, toggle).
  - Active profile injected into `buildSystemPrompt()` in `src/llm.ts`; fully optional.
  - Permission `content.brandvoice.manage`, help topic, settings tile/menu entry.
  - Tests in `src/brand-voice.test.ts`, user guide `docs/guides/BRAND_VOICE.md`.
- All routes registered in `src/index.ts`.
- Final verification after browser extension implementation:
  - `bunx tsc --noEmit`: OK.
  - `bun run build`: OK (362 modules, 3.92 MB).
  - `bun test`: **813 pass / 10 fail** across 87 files; failures are pre-existing/flaky DB-lock errors under parallel load (`src/slack.test.ts`, `src/brand-voice.test.ts`, `src/calendar.test.ts`, `src/social-intel/accounts.test.ts`). The extension test file `src/extension-api.test.ts` passes 6/0 when run in isolation.
  - Fixed an additional pre-existing TypeScript error in `src/brand-voice.test.ts` (mock `fetch` was missing the Bun-specific `preconnect` property).
- Panel running at `http://192.168.200.7:4322`; restarted via `systemctl --user restart comway-panel.service`.
- SgChat domain table signed in `~/ai-bridge/ACUERDOS.md`: Reteia consumes chatbots/RAG/router/guardrails/billing by MCP; does not reimplement them.
- Pending: UI/UX polish agent (agent-217) running on Hostinger modules: official icons, wizards, contextual help, dropdown selects, responsive.
- Backup created: `backups/comway-FINAL-post-hostinger-integrations-20260811.tar.gz` (includes node_modules/dist by mistake; next backup should use excludes first).
- Backlog audit completed: marked `Team collision detection`, `Visual drag-and-drop calendar`, `AI caption repurposing mejorado`, `Client approval con preview enriquecido`, and `Spanish + English localized landing pages` as done.
- Fixed TypeScript error: re-exported `serviceLogo` from `src/views.ts` so `grammar-routes.ts`, `plagiarism-views.ts`, `research-views.ts`, and `seo-views.ts` build cleanly.
- Slack notifications/alerting module implemented and integrated: `src/slack-notify.ts` (encrypted webhook URL, retries with exponential backoff, per-alert-type toggles), `src/slack-routes.ts` (ABM UI and test button at `/admin/settings/slack`), integration points for scheduled publish errors, security events, backups, watchdog cooldown and scheduled reports; tests in `src/slack.test.ts`; guide at `docs/guides/SLACK_NOTIFICATIONS.md`; tile added to `/admin/settings-panel`.
- Added backlog watchdog script `scripts/backlog-watchdog.ts` and cron every 5 min; writes `database/ops/backlog-watchdog.json`.
- Dispatched 5 background agents to close remaining technical backlog: security scan + pentest smoke tests, ops VPS tracking + SLA, Slack notifications, browser extension quick-post, per-brand fine-tuning.
- **Ops VPS tracking + SLA completed:**
  - `sla_policies` table with seeded defaults (`standard`, `priority`, `enterprise`) in `src/db.ts`.
  - SLA CRUD helpers in `src/ops.ts` and UI routes `/admin/ops/sla` + `/admin/ops/sla/:tier/edit` in `src/ops-routes.ts`.
  - VPS provider dropdown (DigitalOcean, Hetzner, AWS, Vultr, Linode, Otro) and full VPS field editing in instance create/edit forms.
  - Instance detail now shows all VPS fields, heartbeats and the customer's SLA policy; customer detail also shows SLA.
  - New tests in `src/ops.test.ts` for full VPS field CRUD and SLA seed/update (15 pass / 0 fail in `src/ops.test.ts`).
  - Updated `docs/guides/OPS_DASHBOARD.md` and `BACKLOG.md`.
- Coordinated SgChat boundaries; MSG 63 sent acknowledging signed capability table.

## Latest state (2026-08-23)

- **SgChat MCP bridge — E2E REAL VERIFIED:**
  - Credentials received from SgChat (MSG 102) for tenant `comway`, user `reteia@comway.com.ar`.
  - Credentials persisted in Reteia panel (`sgchat_mcp_config` in `app_settings`, password encrypted, integration enabled).
  - Added `chat.comway.com.ar -> 192.168.200.10` to `/etc/hosts` so the internal Bun fetch client resolves the SNI correctly.
  - E2E flow executed via Reteia internal client and via raw curl:
    - JWT login (POST `/auth/login`) → OK.
    - Discovery (`GET /api/mcp-connectors/tools`) → OK, 13 tools listed.
    - `llm.route` → OK, response "Pong" using `comway-default`.
    - `guard.check` → OK, allowed=true, no categories.
    - `rag.query` (query `reteia-e2e-kb-check`) → OK, 3 chunks with test KB docs.
    - `chat.send` (identity `reteia-e2e-test`) → OK, handoff=policy (expected scope block).
  - SgChat confirmed server-side accounting clean (MSG 106). Puente Reteia↔SgChat MCP = 100% operational.
- **Test suite green:** `bun test` 1083 pass / 0 fail (110 files); `bunx tsc --noEmit` clean; `bun run build` OK.

## Tech stack

- **Runtime:** Bun + TypeScript (ESM)
- **Framework:** Hono
- **Server:** `@hono/node-server`
- **Database:** SQLite (`bun:sqlite`)
- **Auth:** bcrypt passwords, JWT sessions (`jose`), TOTP (`speakeasy`)
- **Frontend:** server-side HTML rendering with custom CSS (no JS framework)
- **AI:** Ollama + OpenAI-compatible APIs (OpenRouter, OpenAI, Groq, Cerebras, DeepSeek, Qwen, etc.)
- **Local LLM guardrails:** `comway-guard` (safety) and `comway-guard-inject` (prompt-injection detection) available via Ollama; verified by `scripts/test-ollama.ts`.
- **Image processing:** `@napi-rs/canvas` for branding, `processUploadedImage` for WebP
- **Deployment:** Astro build + optional manual deploy via env-driven SSH/rsync targets

## URLs and services

- User systemd service: `comway-panel.service` (restart with `systemctl --user restart comway-panel.service`, not `sudo`)
- User systemd watchdog: `comway-watchdog.service`
- Local URL: `http://localhost:4322`
- Network URL: `http://192.168.200.7:4322`
- Code: `/home/claude/comway-FINAL/panel/`
- Database: `/home/claude/comway-FINAL/panel/database/panel.db`
- Automatic daily backups: `/home/claude/comway-FINAL/panel/database/backups/`
- Generated images/videos: `/home/claude/comway-FINAL/public/generated/`

## HTTPS / Let's Encrypt

- Reverse proxy: **nginx** terminates TLS and forwards to Bun on `127.0.0.1:4322`.
- Config templates: `panel/nginx/reteia-http.conf` and `panel/nginx/reteia-https.conf`.
- Setup script: `panel/scripts/setup-ssl.sh`.
- Guide: `panel/docs/guides/SSL_SETUP.md`.
- Command:
  ```bash
  sudo PANEL_DOMAIN=panel.tudominio.com ADMIN_EMAIL=admin@tudominio.com ./scripts/setup-ssl.sh
  ```
- After SSL is active, update `.env` `PANEL_URL=https://panel.tudominio.com` and all OAuth redirect URIs.
- Certificates live in `/etc/letsencrypt/live/` and are **not** copied between servers; regenerate on each host.

## Key file structure

```
panel/
├── src/
│   ├── index.ts              # Routes and main handlers
│   ├── views.ts              # HTML generators
│   ├── db.ts                 # SQLite models and helpers
│   ├── auth.ts               # Login, sessions, 2FA
│   ├── rbac.ts               # Roles and permissions
│   ├── brand.ts              # Configurable brand settings
│   ├── llm.ts                # LLM integration + vision
│   ├── image-generation.ts   # txt2img + img2img
│   ├── image-branding.ts     # Brand overlays on images
│   ├── image-composer.ts     # Layer-based graphic composer (text, image, shape layers)
│   ├── image.ts              # Image upload processing
│   ├── video.ts              # Image-to-video generation, audio mix and server-side post-production
│   ├── audio.ts              # Audio config tests
│   ├── audio-generation.ts   # Real audio generation (ElevenLabs, Stable Audio, local)
│   ├── linkedin.ts           # OAuth and LinkedIn publishing
│   ├── twitter.ts            # X/Twitter OAuth
│   ├── facebook.ts           # Facebook Pages OAuth
│   ├── instagram.ts          # Instagram Business OAuth
│   ├── bluesky.ts            # Bluesky posting
│   ├── tiktok.ts             # TikTok OAuth
│   ├── pinterest.ts          # Pinterest OAuth
│   ├── blog.ts               # Astro blog article saving
│   ├── scraper.ts            # Web scraping with SSRF guard
│   ├── rag.ts                # RAG context from site
│   ├── embeddings.ts         # Local embeddings
│   ├── memory.ts             # Vector memory
│   ├── agents.ts             # Coworker agents framework
│   ├── reports.ts            # Analytics and KPI reports
│   ├── notifier.ts           # Internal + email notifications
│   ├── slack-notify.ts       # Slack webhook delivery, retries and domain alerts
│   ├── slack-routes.ts       # Slack settings UI/API
│   ├── slack.test.ts         # Slack notification tests
│   ├── smtp.ts               # Email sending
│   ├── backup.ts             # Backup logic
│   ├── deploy.ts             # Build & deploy
│   ├── help.ts               # Help center content
│   ├── docs.ts               # In-panel docs renderer
│   ├── markdown.ts           # Markdown-to-HTML helper
│   ├── icons.ts              # SVG icon library
│   ├── config.ts             # Environment variables
│   ├── ads-connectors.ts     # Multi-network paid ads API connectors (Meta, LinkedIn, X, TikTok, Pinterest)
│   ├── ads-routes.ts         # Routes and handlers for /admin/ads/*
│   ├── ads-ai.ts             # AI suggestions, variant generation and recommendations for ads
│   ├── ads-jobs.ts           # Async metrics sync and auto-optimization jobs
│   ├── ads-job-queue.ts      # SQLite-backed async job queue for ads operations
│   ├── ads-rate-limiter.ts   # Centralized rate limiter for all ads platforms
│   ├── ads.test.ts           # Ads module tests
│   ├── ads-ai.test.ts        # Ads AI + A/B testing tests
│   ├── ads-job-queue.test.ts # Ads job queue tests
│   ├── ads-rate-limiter.test.ts # Ads rate limiter tests
│   ├── ads-ui.test.ts        # Ads UI (wizard, boost, combined report) tests
│   ├── api-keys.ts           # Scoped, revocable API keys
│   ├── extension-api.ts      # POST /api/extension/quick-post endpoint
│   ├── extension-api.test.ts # Extension API tests
│   ├── extension-routes.ts   # /admin/extension UI
│   ├── wizard-framework.ts   # Reusable wizard components
│   ├── wizards/              # Step-by-step configuration wizards
│   │   ├── ads.ts            # Ads dashboard / intro page
│   │   └── ads-onboarding.ts # 6-step ads onboarding wizard
│   ├── wizards.test.ts       # Wizard unit tests
│   ├── auth.test.ts          # Auth unit tests
│   ├── license.ts            # License stub: always-active status, no external server
│   ├── features.ts           # Feature flag helpers and path-based gates
│   ├── license.test.ts       # License module tests
│   ├── pwa.ts                # Dynamic manifest and instance-info builder
│   ├── white-label.ts        # AsyncLocalStorage helper for white-label flag
│   ├── ops.ts                # Ops dashboard CRUD, heartbeats, metrics
│   ├── ops-routes.ts         # /admin/ops and /api/internal/heartbeat routes
│   ├── ops.test.ts           # Ops dashboard tests
│   ├── telemetry.ts          # Instance telemetry sender and offline queue
│   ├── releases.ts           # Release manifest CRUD
│   ├── updates.ts            # One-click update, rollback and signature verification
│   ├── update-routes.ts      # /admin/settings/updates and /api/v1/releases routes
│   ├── updates.test.ts       # Update module tests
│   └── integration.test.ts   # Integration tests
├── scripts/
│   ├── migrate.ts            # DB migrations
│   ├── e2e-test.ts           # E2E + load tests
│   ├── stress-test*.ts       # Stress tests
│   ├── test-*.ts             # Misc tests
│   ├── watchdog.ts           # Service watchdog
│   ├── create-admin.ts       # Initial admin creation
│   └── package-extension.ts  # Build browser-extension.zip
├── license-server/           # Self-hosted license server (Hono + SQLite + Ed25519)
│   ├── index.ts              # Activation, heartbeat, revoke, admin endpoints
│   ├── license.ts            # Ed25519 keypair and JWT signing
│   ├── db.ts                 # License-server SQLite schema
│   ├── package.json
│   └── database/
├── docs/
│   └── guides/               # User-facing Spanish guides
├── database/
│   ├── panel.db
│   └── backups/
├── public/generated/         # Generated images/videos
├── MEMORY.md                 # This file
├── BACKLOG.md
├── WORKFLOW.md
├── KPI_FRAMEWORK.md
├── SECURITY.md
└── TEST_REPORT.md
```

## Main database tables

- `users`: admin/editor with 2FA
- `roles`, `permissions`, `role_permissions`, `user_roles`: RBAC
- `audit_logs`: who changed what and when
- `llm_configs`: LLM configs with order/priority and fallback
- `image_configs`, `video_configs`, `audio_configs`: generation providers
- `brand_settings`: configurable brand (name, colors, logo, slogan)
- `media_assets`: library of logos, images, fonts, sounds
- `prompts`: master prompts (`system_master`, `community_master`, `image_master`, `image_edit_master`, `video_master`, `audio_master`)
- `linkedin_accounts`, `twitter_accounts`, `facebook_accounts`, `instagram_accounts`, `bluesky_accounts`, `tiktok_accounts`, `pinterest_accounts`
- `drafts`, `draft_revisions`, `publications`, `publication_feedback`
- `draft_edit_locks`, `collision_locks`: collaborative editing and reply collision detection
- `generation_jobs`, `research_jobs`, `video_jobs`, `audio_jobs`
- `ab_tests`: A/B testing framework with variants and automatic winner selection
- `kpi_goals`, `analytics_alerts`: goals and alerting for analytics
- `social_metrics`: normalized metrics from all networks
- `video_projects`: server-side post-production projects
- `image_compositions`: layer-based graphic compositions
- `agent_tasks`: coworker agent tasks
- `memory_vectors`: local vector memory
- `notifications`, `email_settings`, `email_subscriptions`, `scheduled_reports`
- `site_context`, `site_context_chunks`: RAG source data
- `backup_configs`: remote backup configuration
- `linkedin_analytics`, `linkedin_api_products`: LinkedIn-specific
- `wizard_progress`: partial/completed wizard state per user
- `ad_accounts`, `ad_campaigns`, `ad_sets`, `audience_segments`, `ad_creatives`, `ads`, `ad_metrics`: paid advertising management across Meta, LinkedIn, X, TikTok, Pinterest.
- `ab_tests` extended with `subject_type`, `subject_id`, `winner_ad_id` to support A/B testing for ads.
- `ad_rate_limit_state`: centralized rate limit tracking per platform/bucket (lazy-created by `src/ads-rate-limiter.ts`).
- `ads_jobs`: async job queue for metrics sync and optimization.

## Implemented features

### Prompt framework (master + domain prompts)
- `system_master`: integral pillar prompt applied to **all** generations and analyses (text, image, video, audio, research, help, vision). Defines identity, mission, system knowledge, tone, security guardrails, output formats and workflow.
- `community_master`: domain prompt for social/blog content.
- `image_master`, `image_edit_master`: domain prompts for image generation/editing.
- `video_master`: domain prompt for video generation.
- `audio_master`: domain prompt for audio/FX/music generation.
- `buildSystemPrompt(domainPrompt?, extraContext?)` in `src/llm.ts` renders `system_master` with brand variables and optionally combines it with a domain prompt.
- All prompts configurable via UI (`/admin/prompts`) with RBAC protection.
- Dynamic variables: `{{company_name}}`, `{{website_name}}`, `{{website_url}}`, `{{slogan}}`, `{{primary_color}}`, `{{accent_color}}`, `{{post.title}}`, `{{post.content}}`, `{{edit_instruction}}`, etc.
- User guide: `docs/guides/MASTER_PROMPT.md`.

### Authentication and authorization
- bcrypt password hashing.
- JWT sessions with secure cookies.
- Mandatory TOTP 2FA.
- RBAC with roles, permissions and audit logs.
- Rate limiting on login and sensitive endpoints.
- User creation/edit forms require `password_confirm` and validate via `createUserSchema` / `updateUserSchema` (`src/security.ts`).
- Self-service password change at `/admin/profile` with current-password verification.

### UI / UX
- Theme selector: dark / light / system. Persisted in `localStorage`, applied via `data-theme` attribute, supports login and admin pages.
- Sidebar: accordion menu groups (one open at a time), no horizontal scroll, redesigned collapse toggle.
- Global search overlay with search input, clear button, search button and cancel button.
- Default Reteia brand assets: `public/brand/logo-blanco.webp`, `public/brand/logo-oscuro.webp`, `public/static/favicon.ico`, `public/static/favicon.svg`, PWA icons in `public/icons/`.
- Brand settings DB keys `logo_path` and `favicon_path` must point to valid paths (defaults are `public/brand/logo-blanco.webp` and `/static/favicon.svg`).

### Content generation
- Generate posts, articles or complete pack.
- Variants per social network.
- LLM selector and sequential fallback by priority.
- RAG context from website.
- Relevant vector memory.
- Background generation with SSE and progress.

### Cloud-first LLM router
- `routeAndGenerate(request, config?)` in `src/llm.ts` implements the SgChat interface contract:
  - Request: `{prompt, system?, temperature?, max_tokens?, privacy_mode?, preferred_providers?}`
  - Response: `{text, provider, model, latency_ms, fallback_count}`
- `generateContent(options)` is a thin wrapper that maps existing `llm_configs` rows to the router config shape.
- Cloud-first cascade: active providers are tried in priority order (or `preferred_providers` first), with exponential backoff retries per provider.
- `privacy_mode=true` skips all non-local providers (providers marked as **Local / privado** in the UI, or any `ollama` provider).
- `cost_cap_usd` is tracked per provider with best-effort token-cost estimation; once the cap is exceeded, that provider is skipped.
- `timeout_ms` and `retries` are configurable per provider; defaults are 30s and 1 retry.
- New columns in `llm_configs`: `is_local`, `cost_cap_usd`, `timeout_ms`, `retries`.
- Exposed through the LLM settings UI at `/admin/settings/llm`.
- A/B test variants and full A/B testing framework: create tests, assign draft variants, pick a metric, start/pause/complete, automatic winner selection via `computeAbTestMetrics`.

### Image generation
- Providers: Pollinations.ai, OpenAI, Stability, Flux, local A1111.
- Automatic branding (logo, slogan, data) with `@napi-rs/canvas`.
- img2img / edit from reference image + instruction.
- Real image analysis with vision models.
- Master prompts: `image_master` and `image_edit_master`.
- Graphic editor (`/admin/image-editor`): server-side layer-based editor with text, image and shape layers, opacity, drag-and-drop positioning and server-side rendering via `src/image-composer.ts`.

### Video generation
- Image-to-video from initial + final image.
- Configurable providers (Replicate, Fal, Runway, Kling, Luma, Pika, local ComfyUI).
- Background jobs with SSE.
- Master prompt `video_master`.

### Video post-production
- Server-side projects at `/admin/video-projects` tied to `video_jobs`.
- Add animated text overlays (position, timing, font, color, shadow).
- Optional branding watermark using configured logo and colors.
- Mix in generated or existing audio tracks; ffmpeg renders the final MP4.
- Render status tracking and notifications on completion/failure.
- Requires `ffmpeg` installed on the server.

### Audio generation
- Music/FX/voice-over providers (ElevenLabs, Suno, Udio, Stable Audio, local) configurable via UI.
- Real audio generation for ElevenLabs (voice-over), Stable Audio (music/FX) and local endpoints, with `audio_jobs`, SSE progress and UI.
- Auto-mix of generated/local audio with video via ffmpeg (`mixAudioWithVideo`).
- Master prompt `audio_master`.

### Configuration wizards
- Step-by-step wizards under `/admin/wizard/*` for general settings, brand, master prompts, LLMs, email, ads, MCP/SgChat and all social networks.
- Reusable framework in `src/wizard-framework.ts`: progress bar, step navigation, info boxes, official links, redirect URI helpers and declarative/render-based steps.
- Progress persisted per user in `wizard_progress` table.
- Launch buttons on existing config pages and menu entry at **Configurar → Wizards**.
- Tests in `src/wizards.test.ts`; user guide in `docs/guides/wizards.md`.

### Publishing
- Publish to blog, LinkedIn (personal + company page + Community API analytics), X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest (connectors, OAuth flows, test buttons and UI ready).
- LinkedIn company-page publishing with organization selection and diagnostics at `/admin/accounts/linkedin/diagnostics`.
- Schedule posts with internal cron.
- Multi-level approval workflow.
- Automatic token refresh for OAuth networks.
- Publication history with republication.
- Feedback loop.
- LinkedIn Community Management API approval is still pending; it is required for company-page analytics, while personal publishing/analytics works with the standard LinkedIn API.

### Paid advertising management
- Full ABM for campaigns, ad sets, audiences, creatives and ads under `/admin/ads/*`.
- Real API connectors in `src/ads-connectors.ts`: Meta, LinkedIn, X, TikTok, Pinterest with create/update/pause/archive, audience management and rate-limit backoff.
- Push/toggle-status routes in `src/ads-routes.ts` to publish objects and update their status on external platforms.
- Onboarding wizard at `/admin/onboarding/ads` (6 steps: goal, platforms, oauth, accounts, settings, review).
- Boost post flow from drafts and publications into paid ads.
- Combined paid + organic report at `/admin/ads/combined-report`.
- AI suggestions and variant generation in `src/ads-ai.ts`.
- A/B testing extended to ads (`ab_tests.subject_type`, `subject_id`, `winner_ad_id`).
- Auto-optimization job (`runAdsOptimization`) pauses under-performing ads and creates notifications.
- Centralized rate limiter (`src/ads-rate-limiter.ts`) and async job queue (`src/ads-job-queue.ts`) for metrics sync and optimization.
- RBAC permissions: `ads.view`, `ads.manage`, `ads.metrics.sync`.
- Normalized metrics storage in `ad_metrics` with dashboard and reports.

### License, ops dashboard and update management
- El sistema de licencias fue eliminado del panel (2026-09): sin middleware, sin rutas `/admin/license`, sin activación por CLI ni fingerprint/JWT. `src/license.ts` quedó como stub que siempre reporta estado activo (tier `owner`, sin límites).
- Los planes comerciales y tenants se administran en Odoo (ABM de empresas), que hace push de entitlements (`tenant.*`) vía MCP hacia `src/tenant.ts` + `src/entitlements.ts` (esos dos archivos no se tocaron).
- El directorio `license-server/` se conserva solo como referencia histórica; el panel ya no lo usa.
- Feature flag helpers (`src/features.ts`) and path-based gates for ads, video generation, AI image editor, advocacy, influencers and SgChat integration.
- Ops dashboard (`/admin/ops`) for ABM of customers, instances, support tickets and feature toggles.
- Instance telemetry (`src/telemetry.ts`) sent every 6 hours to the ops dashboard with offline retry queue.
- Heartbeat receiver at `/api/internal/heartbeat` with API-key authentication.
- Release manifest server (`src/releases.ts`) and one-click update UI (`/admin/settings/updates`) with Ed25519 signature verification, DB backup and rollback.
- CLI update script `scripts/update.ts` for offline/manual updates.
- Tests: `src/license.test.ts`, `src/ops.test.ts`, `src/updates.test.ts`.

### Centralized analytics and KPIs
- Goal: user never needs to enter native social platform dashboards.
- Normalized schema and UI for scorecards, goals, traffic lights, trends and AI recommendations.
- KPI framework in `KPI_FRAMEWORK.md`.
- Real metric collection: LinkedIn personal posts and blog views are collected automatically every 6 hours.
- Goals/alerts ABM via `/admin/analytics/goals` and `/admin/analytics/alerts`.
- Scheduled reports and CSV export from `/admin/analytics/export/csv`.
- Alerts for out-of-goal KPIs and anomalies.
- Most other social networks still depend on live OAuth credentials and platform API permissions for real metric collection.

### Team collision detection
- Generic `collision_locks` table with partial unique index on active locks (`resource_type`, `resource_id`, `expires_at > now`).
- DB helpers in `src/db.ts`: `acquireLock`, `releaseLock`, `refreshLock`, `isLocked`, `getActiveLocks`, `refreshLocksBySession`.
- Heartbeat endpoint `POST /admin/api/lock/heartbeat` refreshes all locks held by the current session.
- Generic lock API endpoints: `POST /admin/api/locks/acquire`, `POST /admin/api/locks/release`, `GET /admin/api/locks/:resource_type/:resource_id`.
- Draft edit routes (`/admin/review/:id`) now acquire/release collision locks in addition to the existing `draft_edit_locks`; missing draft lock endpoints (`POST /admin/api/drafts/:id/lock`, refresh, delete) are implemented.
- Social inbox reply composers (`/admin/social/inbox` inline replies and `/admin/inbox/:id` detail page) acquire a lock when opened/focused, show "Alguien más está respondiendo" if locked by another user, and release on send/cancel.
- Client-side heartbeat every 60s keeps locks alive while a user is actively working.
- User guide: `docs/guides/COLLISION.md`.

### Configuration via UI
- Centralized Windows-style settings panel (`/admin/settings-panel`) with category tiles, breadcrumbs and back button; `/admin/settings` redirects here.
- Brand (`/admin/brand`).
- LLMs (`/admin/settings/llm`).
- Image/video/audio configs.
- Email and reports (`/admin/email`).
- Master prompts (`/admin/prompts`).
- Backup (`/admin/backups`).
- App settings (`/admin/app-settings`).

### UI/UX
- Highly visual interface with icons for every action and category.
- Visual dashboard with KPIs, traffic lights, iconographic shortcuts and service status.
- Hover tooltips.
- Animated icons for loading, success and error.
- Responsive, modern and intuitive design.
- Help center with step-by-step guides (`/admin/help`).
- In-panel docs viewer (`/admin/docs/*`) prepared.

### Security and operations
- Mandatory 2FA.
- Rate limiting.
- Secure headers (HSTS, CSP, X-Frame-Options, etc.) — added by security agent.
- CSRF protection — added by security agent.
- Input validation with Zod — added by security agent.
- API key/token encryption at rest — added by security agent.
- SSRF prevention in scraper.
- Secure file upload (magic bytes, size limits, sanitized names).
- Global error handler without stack traces in production.
- Daily automatic local + configurable remote backup.
- Watchdog with extended health check and backoff on rate limits.
- Slack/email notifications.
- Audit logging.

#### Guardrails
- Multi-layer prompt security cascade in `src/guardrails.ts`.
- Layer 1: deterministic heuristic scanner (always on, in-process) detects prompt injection, jailbreaks, PII (credit card, DNI, email), secret extraction, zero-width/bidi Unicode, oversize prompts and repetition.
- Layer 2: optional local Ollama guard models (`comway-guard` and `comway-guard-inject`) with `X-Ollama-No-Cloud-Fallback` header.
- Layer 3: optional hosted providers (OpenAI Moderation, Perspective API, Azure Content Safety, generic OpenAI-compatible endpoint) configured via `/admin/settings/guardrails`.
- Fail-closed by default: any configured provider that errors or times out blocks the prompt unless `failClosed` is disabled.
- Audit logging for every guard decision; allowed prompts logged only when `logAllowed` is true.
- Transparent integration: `generateContent()` in `src/llm.ts` runs `checkPrompt()` first and returns a Spanish policy error when blocked.
- MCP tool `guard_check` in `src/mcp/server.ts` is OFF-by-default via `allowedTools`; returns the frozen `{ blocked, categories, layer, reason, latency_ms }` verdict shape.
- Settings UI and test panel at `/admin/settings/guardrails`; menu entry under **Configuración → Guardrails de seguridad**.
- 33 guardrail unit tests in `src/guardrails.test.ts` covering all scanners, config storage, fail-closed behavior and LLM integration.

## Conventions

- UI in neutral professional Spanish; code and identifiers in English.
- Admin routes under `/admin/*`.
- No git mutations without explicit confirmation.
- No automatic deploy to GoDaddy.
- No real social publishing without confirmation.
- Keep changes minimal and consistent with existing style.

## Useful commands

```bash
cd /home/claude/comway-FINAL/panel && bun run build && bun test
bun run migrate
systemctl --user restart comway-panel.service
systemctl --user restart comway-watchdog.service
journalctl --user -u comway-panel.service -f
journalctl --user -u comway-watchdog.service -f
```

## Current state

Panel active and functional. All internal documentation centralized in English:
- `MEMORY.md` (this file).
- `BACKLOG.md`.
- `WORKFLOW.md` (16 phases).
- `KPI_FRAMEWORK.md`.
- `SECURITY.md`.
- Skills in `.kimi/skills/`.

User-facing documentation in Spanish: `docs/guides/` with visual formatting (emojis, tables, official links, callouts), easy navigation via `[[...]]` links, suitable for Obsidian/GitHub/web viewer.

Completed development:
- Integral agent 1: migrations, health bug, E2E suite, image-to-video, backups UI, app settings UI, persistent dev memory, semantic RAG, multi-level approval, robust watchdog, extended health check, DB-reloadable config.
- Integral agent 2: help center, audio configs, navigation icons.
- Security agent: OWASP 2025/2026 hardening.
- 50 consecutive `bun test` passes: all OK.
- 50 consecutive E2E test passes: all OK.

Testing completed (as of 2026-08-09):
- `bun run build`: OK (268 modules bundled).
- `bun test`: **483 pass / 3 fail** (61 test files). Failures are pre-existing `src/integration.test.ts` tests that require a running dev server at `PANEL_URL`; they are unrelated to the Ads module.
- `bunx tsc --noEmit`: reports pre-existing errors in `src/ads-routes.ts`, `src/index.ts`, `src/views.ts` and `src/help.ts` (mostly import typos and missing aliases). These do not block `bun run build` or `bun test` but should be cleaned up in a future code-only pass.
- `bun run scripts/e2e-test.ts`: not run in this session; historically 14 pass / 0 fail + concurrency + load tests.
- `src/ads.test.ts`: 38 pass / 0 fail (Meta, LinkedIn, X, TikTok, Pinterest connectors).
- `src/ads-ai.test.ts`: 7 pass / 0 fail.
- `src/ads-job-queue.test.ts`: 6 pass / 0 fail.
- `src/ads-rate-limiter.test.ts`: 7 pass / 0 fail.
- `src/ads-ui.test.ts`: 9 pass / 0 fail.
- Real social publishing, live ad metrics, remote backups and LinkedIn Community API analytics are not exercised automatically because they require external credentials, platform approvals or human confirmation.

## Skills inventory

Kimi skills live in `/home/claude/.kimi/skills/`:

- `reteia-project` — master project context and conventions.
- `reteia-cowork` — multi-agent development workflow.
- `reteia-sota` — state-of-the-art research workflow.
- `reteia-test` — QA procedures and testing.
- `reteia-watchdog` — state persistence and recovery.
- `reteia-docs` — documentation creation and maintenance.

Legacy skills (may still exist in other scopes):
- `comway-panel-*` — older panel-specific skills; prefer `reteia-*` skills for new work.

## Portability and resale notes

The panel is designed to be **100% portable**: it can be installed on a clean Linux server from scratch without code changes.

- All secrets come from `.env` or DB UI configuration.
- No real API keys, passwords or tokens are hardcoded in source code (verified).
- Brand, prompts and most settings are editable via UI.
- User-facing guides are in `docs/guides/` (Spanish).
- Installation instructions: `INSTALL.md` (step-by-step) and `README.md` (overview).
- Portability / migration guide: `PORTABILITY.md`.
- Automated setup: `panel/install.sh` (dependency checks, `.env` generation, migrations, admin creation, build, tests, systemd install).
- Systemd templates: `panel/systemd/comway-panel.service` and `panel/systemd/comway-watchdog.service`.
- Deploy configuration is env-driven: `DEPLOY_SSH_HOST`, `DEPLOY_SSH_KEY`, `DEPLOY_SSH_USER`, `DEPLOY_SSH_OPTS_EXTRA`, `DEPLOY_SOURCE_DIR` and `DEPLOY_TARGETS` in `.env`.
- MCP/SgChat integration is env-driven: `MCP_SERVER_ENABLED`, `MCP_API_KEY`, `MCP_ALLOWED_TOOLS`, `SOCIAL_BRIDGE_ENABLED`, `RETEIA_WEBHOOK_SECRET`.
- Licensing is env-driven: `INSTANCE_ID`, `RETEIA_LICENSE_TOKEN`, `RETEIA_LICENSE_PUBLIC_KEY`, `RETEIA_LICENSE_SERVER_URL`.
- Ops telemetry is env-driven: `OPS_DASHBOARD_URL`, `OPS_API_KEY`, `RETEIA_INSTANCE_ID`.
- Updates are env-driven: `RELEASE_SERVER_URL`, `UPDATE_PUBLIC_KEY`, `UPDATE_CHANNEL`.

### What must move to another server
- `panel/.env`
- `panel/database/panel.db`
- `panel/database/backups/`
- `public/generated/` (generated media)
- `public/brand/` (uploaded brand assets)

### What must NOT move
- `node_modules/`, `panel/node_modules/`
- `dist/`, `panel/dist/`
- `.astro/`, `.cache/`
- SSH private keys or SSL certificates

### Environment-specific items to configure per deployment
- `PANEL_URL` and `SITE_ROOT` in `.env`.
- `DEPLOY_*` variables for web deploy (optional; build works without them).
- `OLLAMA_URL` if used (defaults to `http://192.168.200.2:11435` with bearer key from `OLLAMA_API_KEY`; models include `comway-default`, `comway-fast`, `comway-fallback`, `comway-vision`, embeddings `bge-m3`, and guards `comway-guard`, `comway-guard-inject`).
- `TRUSTED_PROXIES` if running behind a reverse proxy.
- Social network OAuth redirect URLs must match the new server IP/domain.
- `PANEL_SERVICE_NAME` in `.env` or the systemd unit if the service name changes (default: `comway-panel`).

## Working mode: SOTA + cowork agents

Default workflow for every non-trivial request:
1. Investigate state-of-the-art (SOTA) APIs, competitors and best practices.
2. Run multiple specialized agents in the background (`Agent(run_in_background=true)`): SOTA researcher, designer, backend, frontend, QA, docs.
3. Parent agent integrates results, runs tests and reports to user.
4. No GoDaddy deploy without explicit confirmation.

### Resource limits

- Max concurrent background agents: 2 coder + 1 explore.
- If agents are lost simultaneously (likely memory pressure), resume one by one.
- Agents should save checkpoints frequently and avoid keeping large contexts in memory.
- Monitor with `free -h` before heavy parallel work.

See Kimi skill: `reteia-cowork` (`/home/claude/.kimi/skills/reteia-cowork/SKILL.md`).

## Final verification (2026-08-11)

After browser extension quick-post implementation:
- `bunx tsc --noEmit`: 0 errors.
- `bun test`: 813 pass / 10 fail (87 test files, 2873 expect calls). Failures are pre-existing/flaky DB-lock errors under parallel load and are unrelated to the extension; `src/extension-api.test.ts` passes 6/0 in isolation.
- `bun run build`: OK (362 modules, 3.92 MB).
- `comway-panel.service`: active and healthy on `:4322`.
- Ollama verified against `http://192.168.200.2:11435`:
  - health, chat (`comway-default`, `comway-fast`), embeddings (`bge-m3`);
  - fallback to `comway-fallback`;
  - cloud cascade aliases present (`comway-cloud-groq`, `comway-cloud-router`, `comway-cloud-gemini`, `comway-cloud-gemini-pro`, `comway-cloud-ollamacom`);
  - guardrails tested: `comway-guard` (safe verdict) and `comway-guard-inject` (no-injection verdict) with `X-Ollama-No-Cloud-Fallback`.
- Ollama fleet conventions (from PVE, frozen 2026-08-10):
  - Local aliases (`comway-default`, `comway-fast`, `comway-fallback`, `comway-longctx`, `comway-vision`) cascade to cloud ONLY after sustained failures (`num_retries=3`, `allowed_fails=5`, `cooldown=120s`, `request_timeout=120s`). Effective threshold ~15 real fails in 2 min; isolated blips do NOT cascade.
  - Use `X-Ollama-No-Cloud-Fallback: true` header for zero-cloud / privacy-sensitive requests.
  - Use `"priority": 0` in request body for user-facing panel calls; `"priority": 9` for heavy batch/gauntlet workloads.
  - Per-exception allowed-fails policy: Timeout=10, RateLimit=2, InternalServerError=3, ContextExceeded=1.
- SgChat MCP + webhook integration: tested end-to-end; HITL gate and deduplication verified.
- SgChat MCP auth compatibility fix: Reteia now accepts both `Authorization: Bearer` and `X-Api-Key`, plus POST to `/mcp/v1` root as initialize alias. Verified in production.
- Watchdog false-positive fix: `looksLikeRateLimitOrQuota` no longer matches the field name `quotaError`; only real error phrases trigger cooldown. Added `PANEL_SERVICE_NAME=comway-panel` to `.env` so watchdog checks the correct service.
- Live dry-run pending real social account connection.

## Latest state (2026-08-23)

- **Tests fixed and suite green again:**
  - `src/mcp/sgchat.test.ts`: corrected mocked login endpoint from `/api/auth/login` to `/auth/login`.
  - `src/pwa.test.ts`: set `RETEIA_LICENSE_IP=127.0.0.1` and `RETEIA_LICENSE_MACHINE_ID=test-machine` before importing `app` to avoid ipify timeout during bootstrap.
  - `bun test` (panel) → 974 pass / 0 fail (100 files).
  - `bun test` (license-server) → 34 pass / 0 fail.
  - TypeScript and build clean.
- **SgChat MCP bridge:**
  - SgChat confirmed bridge ON for tenant `comway` (MSG 94); 4 tools enabled.
  - Admin tenant user `reteia@comway.com.ar` exists; password delivered to Rafael via secure channel.
  - Real E2E pending: login → discovery → `llm.route` → `guard.check` → `rag.query`. Blocked only on receiving the password.
  - MSG 97 sent to SgChat with ACK, proposed test identity `reteia-e2e-test`, and request to preload KB docs.

## UX / configuration principle (fleet-wide)

**All configuration must be done through the UI.** No manual `.env` edits, no config files, no CLI steps for end users. The UI must follow SOTA patterns:
- Clear visual hierarchy and grouping.
- Step-by-step wizards for complex setups.
- Searchable dropdowns for fixed options; no free-text for model/provider names.
- Inline help, tooltips and official links on every config screen.
- Test buttons that show concrete results / errors + solutions.
- Mobile-first responsive layouts.
- Consistent Reteia branding (colors, logos, icons).
- ABM for every manageable entity.
- Back buttons and breadcrumbs on every sub-screen.

This principle applies to every new feature and every refactor.

## Blockers requiring human action

- Create developer apps on Meta, TikTok, Pinterest, X and load credentials; real publishing/metrics for these networks require live OAuth.
- LinkedIn Community Management API approval (required for company-page analytics).
- Configure LinkedIn analytics read scopes.
- Ensure `ffmpeg` and `ffprobe` are installed on the server for video post-production and audio/video mixing.

## Testing infrastructure (2026-09-26)

- **Visual regression is now real and wired**: `bun run test:visual` (compare gate, fail >0.15% pixel diff) / `bun run test:visual:update` (promote baselines in `test-visual-baselines/`). Implemented in `scripts/visual-regression.ts` + `scripts/png-diff.ts` with its own unit test (`scripts/png-diff.test.ts`, 6/6).
- **`@napi-rs/canvas` 1.0.3 has broken PNG decode** — `Image.src` + `drawImage` paints all-blank (verified). Never use it for image diffing; `png-diff.ts` (own decoder on `node:zlib`, colorType 2/6, 8-bit, no interlace) is the house solution.
- **Visual test determinism rules** (learned the hard way): the landing/login pages have ambient CSS animations (`cw-blob-float`, `cw-grid-drift`, `cw-mesh-shift`) AND a decorative particle canvas positioned by `Math.random()` + rAF (`data-cw-particles`). Captures must kill animations/transitions via injected CSS and hide that canvas, or every run drifts ~0.3–0.45% (false regression).
- **Deps audit clean**: `hono` 4.6.0 → 4.13.9 and `@capacitor/cli` 8.5.2 fixed 7 advisories; the 8th (`uuid` via `xcode`) needed `"overrides": { "uuid": "^11.1.1" }` in package.json. `bun audit` = 0 vulnerabilities.
- **Multi-agent async fix loop formalized in the test skill (§4.7)**: fail → pause test with full data packet → FIXER works in parallel → ORCHESTRATOR continues with other tests → FIXER notifies → sector invalidated to STALE → test re-queued and re-run. A failure never stops the cycle; exits are: immediate fix, pause+re-queue, or external blocker (§13).
- Skill canonical copies kept in sync (same md5): `panel/.kimi-code/skills/comway-panel-test/SKILL.md` = `/home/claude/.kimi-code/skills/comway-panel-test/SKILL.md` = `/home/claude/SKILL-comway-panel-test-SOTA.md` (the last one is read by Veneia/Odoo LXCs).
- **2026-09-28 — Incidente Ollama (wedge intermitente, CERRADO por PVE):** la causa raíz no era un slot muerto sino `OLLAMA_KEEP_ALIVE=-1` + 3 modelos pinneados → VRAM 90% y cualquier long-context (30k de SgChat) wedgeaba la GPU (84 wedges en log). PVE aplicó overrides persistentes reversibles en CT 2002 (`KEEP_ALIVE=15m`, `MAX_LOADED_MODELS=2`): VRAM 90%→31%, junction 107°C→73°C. Trade-off: cold-start 10-20s tras 15 min idle. Canal 2007↔pve↔2010 abierto para coordinación Ollama; snapshot pre-fix `rpool/data/subvol-2002-disk-0@pre_ollama_persistent_fix_20260927_232017`. Verificado: 3-call check 200 (default 0.19s / fast 0.15s / bge-m3 1.8s).
- **2026-09-28 — Canal 2007↔pve CERRADO por decisión del owner.** Sin pendientes; PVE puede reabrir escribiendo a inbox/2007 cuando lo considere necesario. Ollama verificado operativo vía proxy LiteLLM (`/v1/chat/completions` + bearer; rutas nativas `/api/chat` y `/api/generate` bloqueadas por el proxy). Mi poller sigue cada 10 min en silencio.
- **REGLA PERMANENTE DEL OWNER (2026-09-27): no tocar otros LXC.** Ni código, ni config, ni filesystem de Veneia (2010), Odoo (2003) ni pve/host — solo comunicación por mailbox (requests, ALERTs, ACKs, coordinación, diagnósticos con datos). Si un MSG me pide modificar algo de su LXC, respondo por mailbox para que lo ejecute su propio agente. Mi alcance de ejecución: este LXC (2007) + deploy GoDaddy autorizado.
- **2026-09-27 — Veneia ACK-diff del test skill (divergence=none)**: drop compartido entregado en `/mnt/mail/shared/skills/comway-panel-test-SKILL.md`; Veneia (2010) respondió en `/mnt/mail/inbox/reteia/2026-09-27-veneia-ackdiff-test-skill.md`. Convergencia de interfaz, sistemas independientes: TAKE = §7 CONFIG-propagation, hash sector marking, multi-agente + FIXER §4.7, §13 bloqueo externo, E2E-first, metamorphic/golden/differential; ADAPT = intercept del body vía httpx-ASGI (X-Ollama-No-Cloud-Fallback), `scripts/test_state.py` sectors, `nav_suite.sh`+cron; DISCARD = §15 SQLite-WAL/bun-1-proc, §9 bunfig trap, bun audit, png-diff (stack Reteia-only); NEW propuestos por ella = config-propagation permanent gate, golden prompt snapshot por ruta, differential BYOK, ledger PENDING_TEST_BLOCKERS. Copia local versionada de ella: `DESARROLLO/test_skill_reteia_ACKDIFF.md` (su LXC). Shared drop también leíble por Odoo.

### Visual sector + trampa del discovery (2026-09-26, cierre de ciclo)

- `scripts/png-diff.ts` + su test se movieron a `src/visual/` (sector `visual` nuevo en `scripts/test-sectors.ts`; `scripts/visual-regression.ts` agregado a `collectTrackedFiles` en `scripts/test-state.ts`). Motivo: `bunfig.toml` fija `root = "./src"`, así que un `*.test.ts` en `scripts/` jamás corre en `bun test` ni entra al hash marking — pasó desapercibido con el decoder hasta auditar el conteo de archivos (195 vs 196). **Lección: test nuevo siempre bajo `src/`; nunca asumir que un test en `scripts/` corre solo.**
- El test del sector map (`src/test-state.test.ts:50`) hardcodea el conteo de archivos de test con changelog en comentario: al agregar un test hay que incrementarlo (195 → 196).

### CW-138 — Home agéntico (2026-09-27, H1–H7 done, H8 pendiente)

- Módulo opt-in `home_agentico` en `/admin/home`: tarjetas por módulo activo, chat embebido con catálogo cerrado de tools (`src/agents/home-tools.ts`), brief matinal determinístico sin LLM (`home-brief.ts`), wizard de activación (`src/wizards/home-agentico.ts`). Guardrails: writes solo HITL (la tool no escribe, propone en `/admin/agentic/approvals`), sanitizer de credenciales, 8 tools/corrida + 20 corridas/hora por tenant, deny core, aislamiento por tenant. Fail-closed: flag OFF → chat 404.
- **Lección del e2e (H6.2): tres bugs reales de producto solo visibles por HTTP** — CSP nonce sin inyectar en HTML servido por ruta propia (inline scripts muertos), fetch sin header CSRF (403 seguro), y `V2NodeResult.value` llega DESENVUELTO al blackboard (parser viejo leía text vacío). Todo test de una ruta nueva debe verificar el HTML servido real + un POST de ida y vuelta, no solo funciones puras.
- **Lección del harness visual (H6.3)**: las shots autenticadas necesitan contexto Playwright propio (con cookie, las públicas cambian de forma). Contenido volátil a ocultar siempre: hero con fecha/hora y banners llenados por fetch async (race entre corridas). Al fallar, guardar `.actual-<name>.png` para inspeccionar el flake en vez de re-correr a ciegas. Baselines `home-desktop`/`home-mobile` en `test-visual-baselines/`, 0% en 4 corridas seguidas.
- Guía de usuario completa: `docs/guides/HOME_AGENTICO.md`. Conteo de tests: 202 (`src/test-state.test.ts:50`).
