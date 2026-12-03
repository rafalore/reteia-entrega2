---
title: Reteia Project Memory
description: Centralize creation, scheduling, and publishing of content across multiple social networks using AI while preserving brand voice.
audience: internal
tags: [project, memory, reteia]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical project memory copy. Entry point: [`MEMORY.md`](./MEMORY.md). Skill/memory map: [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md).

# Reteia Project Memory

## Brand

- **Name**: Reteia
- **Origin**: Latin *rete* (network/net) + *-ia* (intelligence/AI)
- **Meaning**: "Network with intelligence" / "The network that works for you"
- **Domain**: `reteia.com` (available)
- **Slogan**: "La red que trabaja por vos." (Spanish, user-facing)
- **Tagline**: Intelligent social media management for brands that want to grow without losing control.

## Target Audience

- Digital marketing agencies
- Freelance community managers
- Small and medium businesses without in-house content teams
- Companies that want to resell the platform to their clients

## Value Proposition

Centralize creation, scheduling, and publishing of content across multiple social networks using AI while preserving brand voice.

## Key Differentiators

- Local AI (Ollama) + OpenRouter fallback + user-owned API keys
- Multimodal generation: text, image, video, audio
- Multi-network publishing including LinkedIn, blog, Google Business, Facebook, Instagram, X, TikTok, Pinterest, YouTube, Threads, Bluesky, Mastodon
- LinkedIn ABM: personal profiles + company pages
- Configurable brand kit for white-label reselling
- Per-brand pricing (not per-seat)

## LLM Policy

- Ollama is **one option among many**, not the primary LLM.
- Supported providers: OpenAI, Anthropic Claude, Google Gemini, xAI Grok, DeepSeek, Qwen, Cerebras, Ollama, OpenRouter.
- Model selection via dropdown menus in UI (no typing).
- User-configurable fallback order.
- Each client pays their own API provider.
- Ollama URL configurable including `ollama.com` or local IP.
- Ollama cascade verified: local models (`comway-default`, `comway-fast`, `comway-fallback`, `comway-vision`) + cloud fallback aliases + guardrails (`comway-guard`, `comway-guard-inject`).

## Competitors Analyzed

- Agorapulse
- Metricool
- Buffer
- Later
- Sprout Social
- SocialBee
- Planable
- Hootsuite

## Development Skills

- `.kimi/skills/reteia-project/SKILL.md`
- `.kimi/skills/reteia-cowork/SKILL.md`
- `.kimi/skills/reteia-watchdog/SKILL.md`
- `.kimi/skills/reteia-test/SKILL.md`
- `.kimi/skills/reteia-docs/SKILL.md`
- `.kimi/skills/reteia-pwa/SKILL.md`

## PWA + App-Native Strategy

- **PWA-first:** every feature must work as a Progressive Web App before any native wrapper.
- **App-native ready:** same markup/CSS/JS will be wrapped later with Capacitor for iOS/Android stores.
- **No duplicate UI:** mobile-first responsive design, touch-ready, offline-capable.
- Required: `manifest.json`, service worker, 192/512 icons, theme-color meta, install prompt.

## SOTA + Frontier Technology

- `reteia-sota` skill covers APIs, competitors, best practices, emerging techniques, and **frontier technology**.
- Frontier tech includes: bleeding-edge AI models, experimental social platform APIs, autonomous agents, multimodal generation, edge/local AI, real-time sync, passkeys, confidential computing.
- Research must be cited with official URLs and saved to backlog or feature docs.

## Development Model

Single unified phase: **Reteia v1.0**. No sequential phases. Implementation, focused verification (`bunx tsc --noEmit`), full QA and docs are part of the same delivery, but docs and full test passes run **after** the implementation stream finishes. See [`RULES.md`](./RULES.md) for priority order and exceptions.

## Token Efficiency Policy — Priority #1

- **Ollama first, then fallback:** try the local Ollama endpoint for summaries, drafts, pattern checks and simple classifications. After **2 failed attempts**, fall back to the main assistant.
- **Context checkpoint rule:** when the conversation context reaches ~70% usage, pause to update `panel/MEMORY.md`, `.kimi/mem/reteia-project-memory.md`, and the relevant `.kimi/skills/*` files with the latest decisions, then trigger a compact/summary. This prevents lost state and duplicated work.
- Avoid re-reading files whose contents are already known.
- Batch independent tool calls in one response.
- Keep user-facing responses concise; no redundant narration.
- Prefer `TaskList` over active polling.
- Avoid frequent cron jobs for mailbox/chat polling; use on-demand checks instead.
- Summarize long outputs instead of dumping full logs.
- Reuse existing agent results instead of re-running probes.
- Reserve the main assistant for architecture, complex debugging, user-facing decisions and final integration.

### Work Streams
1. Foundation & Stability
2. Platform Integrations
3. Content Creation & AI
4. Publishing & Scheduling
5. Inbox & Engagement
6. Intelligence & Analytics
7. Automation & Workflows
8. Commercial & White-label
9. Security & Compliance
10. Testing & Quality Assurance
11. Documentation
12. License, Ops Dashboard and Update Management

## License, Ops and Update System

- El sistema de licencias fue eliminado del panel (2026-09): todas las funciones siempre habilitadas; planes y tenants en Odoo (ABM de empresas) con push MCP de entitlements (`tenant.*`) hacia `src/tenant.ts` + `src/entitlements.ts`.
- `src/license.ts` quedó como stub local que siempre reporta estado activo. Ya no hay `/admin/license` ni license server en uso (`license-server/` se conserva como legado).
- Panel modules: `src/license.ts`, `src/features.ts`, `src/ops.ts`, `src/ops-routes.ts`, `src/telemetry.ts`, `src/releases.ts`, `src/updates.ts`.
- Ops dashboard: `/admin/ops`.
- Updates page: `/admin/settings/updates`.
- User guides: `docs/guides/LICENSE_MANAGEMENT.md` (obsoleto), `docs/guides/OPS_DASHBOARD.md`, `docs/guides/UPDATES.md`.

## Workflow

> See [`RULES.md`](./RULES.md) for immutable rules that always apply.

1. Record/update the task in the canonical backlog before starting (critical hotfixes may be recorded right after the first recovery action).
2. Watchdog starts phase and initializes state.
3. Lead reads backlog + watchdog state.
4. Lead creates plan in `.reteia/cowork/plan.md`.
5. Lead dispatches AgentSwarm of specialists.
6. Specialists work in parallel and report progress.
7. Lead syncs results and resolves conflicts.
8. Run focused verification (`bunx tsc --noEmit`) during implementation.
9. Review + test + docs swarms verify everything **after** the implementation stream finishes.
10. Lead integrates, tests, commits.
11. Watchdog saves checkpoint.

## Design System

### Comway brand logo rule

- When using the Comway logo, always use: `https://comway.com.ar/brand/logo-blanco-slogan.webp`
- This asset is 100% white and transparent.
- **Never use it on white or light backgrounds** — only on dark backgrounds.
- For white-label/reseller instances, replace with the client's own brand assets.

- Primary: Electric blue `#2563EB`
- AI accent: Violet `#7C3AED`
- Dark: Night blue `#0F172A`
- Light: Cold white `#F8FAFC`
- Success: Green `#10B981`
- Warning: Orange `#F59E0B`
- Logo font: Sora or Outfit
- Headings: Plus Jakarta Sans
- Body: Inter
- Code/metrics: JetBrains Mono

## Communication Language

- User-facing communication: Spanish
- Skills, memory, code comments, documentation: English
- Generated content for end users: Spanish (neutral, no slang)

## User Instruction Interpretation Rules

- **"Actualizar la página / landing"** means **information/content only**. Never change design, layout, colors, fonts, spacing, or structure unless explicitly asked.
- **Design/layout changes** require an explicit instruction (e.g., "cambiá el diseño", "rediseñá", "modificá el layout", "hacé más grande/chico").
- When in doubt, ask once. Do not assume a design change is implied.
- **Installation artifacts sync rule:** whenever infrastructure, dependencies, services, `.env`, build steps, nginx, systemd, or deployment flow changes, update `install.sh`, `REQUIREMENTS.md`, and `panel/docs/guides/INSTALLATION.md` in the same commit.

## Recent Fixes & State

- `jose.sierra` does **not** exist in DB; user will create it manually.
- User creation bug fixed: `createUserSchema` now uses `passwordSchema` (12 chars + symbol) and the endpoint catches errors gracefully.
- Reteia landing logo deployed with correct Comway white-slogan logo.
- External access to panel:
  - Panel corre interno en `127.0.0.1:4322` y está manejado por systemd (`comway-panel.service`).
  - Nginx escucha en `443` y hace proxy inverso al panel con certificado Let's Encrypt válido hasta 2026-11-08.
  - MikroTik activo: `27443` → `192.168.200.7:443` (HTTPS vía nginx).
  - URLs públicas de Reteia (ambas funcionan):
    - `https://reteia.comway.com.ar` (puerto 443)
    - `https://reteia.comway.com.ar:27443` (puerto 27443)
  - LinkedIn Developer redirect URIs configuradas:
    - `https://reteia.comway.com.ar:27443/admin/linkedin/callback`
    - `https://reteia.comway.com.ar:27443/admin/linkedin/page-callback`
  - El `.env` del panel apunta a `https://reteia.comway.com.ar:27443`.
  - Port 80 must be reopened temporarily every ~90 days for Let's Encrypt renewal, or switch to DNS challenge.
- PWA completo: manifest, service worker, icons 192/512 + maskable, theme-color, apple-touch-icon, registro de SW y botón "Instalar Reteia" en el sidebar (aparece cuando el navegador dispara beforeinstallprompt). Tests PWA 9/9 pass.
- Help center accesible desde el topbar con botón "Ayuda" en todas las páginas autenticadas; enlaza a `/admin/help` con todas las guías markdown.
- Wizards de configuración disponibles en `/admin/wizards` para todas las redes y proveedores (paso a paso para dummies).
- Base de datos limpia: solo quedan config del sistema, roles/permisos y el usuario admin `info@comway.com.ar`. Backup guardado en `panel/database/backups/`.
- Instalador automático: `install.sh` en raíz descarga/clona, instala dependencias, configura `.env`, corre migraciones, build, tests y systemd; opcionalmente nginx + Let's Encrypt. Requisitos documentados en `REQUIREMENTS.md`.
- Future Hostinger-derived features are in `.reteia/backlog.md` as ⏳ (not under development).
- **System ready for testing:** `bunx tsc --noEmit` clean, `bun test` 674 pass / 0 fail, `bun run build` OK, E2E 13/13 scenarios + concurrency + load tests passed.

## Commercial / Licensing Research (2026-08-10)

- Self-hosted subscription model under research. Proposed hybrid approach:
  - Ed2559-signed license JWT per instance, bound to domain/IP/machine fingerprint.
  - Lightweight license server (`license.reteia.com`) for activation, heartbeat, revocation and tier/feature flags.
  - Offline grace period using cached token expiry.
  - Enforcement in middleware, background jobs and critical routes.
  - Superadmin ABM of customer instances.
- Full proposal and references added to `panel/BACKLOG.md` under "Subscription & license management for self-hosted Reteia".
- Decisions made 2026-08-10:
  - License server: **Keygate** self-hosted (AGPL v3, free, single Go binary + PostgreSQL).
  - All features available, tiered by usage limits.
  - 7-day automatic trial on first install.
  - Payments: deferred; Keygate has built-in Stripe when ready.
  - White-label: premium tier; attribution can be removed via Keygate commercial license or custom server later.

## Latest UI/UX Fixes (2026-08-10)

- **Community menu icon:** replaced the 3D box/suitcase icon for "Kit de lanzamiento" with a rocket icon to avoid visual confusion and oversized appearance.
- **Brand assets regenerated:** created `public/brand/logo-blanco.webp`, `public/brand/logo-oscuro.webp`, `public/static/favicon.ico`, `public/static/favicon.svg`, and refreshed PWA icons (`public/icons/reteia-*.png`) with proper contrast: light background + colored logo for `purpose: any`, dark brand background for `purpose: maskable`.
- **Brand DB paths corrected:** `brand_settings.logo_path` = `public/brand/logo-blanco.webp`, `brand_settings.favicon_path` = `/static/favicon.svg` so favicon and sidebar/login logos render everywhere.
- **Theme selector:** added claro/oscuro/sistema toggle in the sidebar (and a floating toggle on the login page). Preference persisted in `localStorage`; `data-theme` attribute drives CSS variable overrides for a harmonious light mode.
- **User admin password confirmation:** user creation/edition forms now require `password_confirm`; mismatches are validated server-side via `createUserSchema` / `updateUserSchema`.
- **Self-admin profile page:** new `/admin/profile` route lets any authenticated user change their own password after verifying the current one.
- **Sidebar refinements:** menu groups behave as an accordion (only one open at a time), horizontal overflow is forcibly hidden, and the toggle is repositioned/redesigned.

## Files and Conventions

- Backlog: `.reteia/backlog.md`
- Cowork state: `.reteia/cowork/state.json`
- Cowork plan: `.reteia/cowork/plan.md`
- Progress: `.reteia/cowork/progress/<role>.md`
- Deliverables: `.reteia/cowork/deliverables/`
- Mailbox: `.reteia/cowork/mailbox/`
- Watchdog state: `.reteia/watchdog/state.json`
- Heartbeats: `.reteia/watchdog/heartbeats/`

## Documentation 1:1 pass

A full documentation 1:1 cowork pass was completed to make the project self-documenting for new developers and maintainers.

### New developer-oriented docs

| File | Purpose |
|---|---|
| `comway-FINAL/panel/docs/developer/MANUAL.md` | Exhaustive programmer manual: languages, versions, architecture diagrams, request lifecycle, project structure, DB overview, auth, security model, MCP, LLM, media pipelines, social connectors, ads, license/ops, browser extension, testing, deployment, env vars, skills/memory reference. |
| `comway-FINAL/panel/docs/developer/DATABASE_SCHEMA.md` | Complete database schema reference with ER diagram, every table/column/index/trigger/view explained. |
| `comway-FINAL/panel/docs/developer/SECURITY_ARCHITECTURE.md` | Threat model, STRIDE, OWASP 2021/2026 mapping, controls, audit checklist, incident response. |
| `comway-FINAL/panel/docs/developer/MCP_INTEGRATION.md` | MCP server architecture, all exposed tools, JSON schemas, auth, HITL gate, SgChat boundaries. |
| `comway-FINAL/panel/docs/reference/ROUTE_MAP.md` | 1:1 mapping of UI routes to guide files. |

### Updated skills and memory

- `.kimi/skills/reteia-project/SKILL.md` — added "New developer onboarding docs" section.
- `.kimi/skills/reteia-docs/SKILL.md` — added programmer manual, DB schema, security architecture, MCP integration, and route map doc types.
- `.kimi/mem/reteia-project-memory.md` — added this section.
- `comway-FINAL/panel/MEMORY.md` — added "Documentation 1:1 pass completed" entry under Latest state.
- `comway-FINAL/panel/BACKLOG.md` — added docs 1:1 pass to Recently done.
- `.reteia/backlog.md` — added Documentation 1:1 entry to recently completed.

## Latest state (2026-08-23)

- **Test suite green:**
  - Panel: 1083 pass / 0 fail (110 files); license-server: 34 pass / 0 fail; TypeScript (`bunx tsc --noEmit`) and build (`bun run build`) clean.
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
  - MSG 103 sent to SgChat reporting green E2E.
- **Billing / license server:** VPS tracking ABM + license-server hardening done.

## Last Updated

2026-08-23 — SgChat MCP E2E verified with live credentials; memory and backlog updated.
