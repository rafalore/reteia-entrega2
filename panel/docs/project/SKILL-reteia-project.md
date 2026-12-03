---
title: Reteia Project Skill
name: reteia-project
description: Master skill for the Reteia AI social media management platform.
version: 1.0.0
audience: internal
tags: [project, skill, reteia]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical guide for `reteia-project`. See [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md) for the full skill/memory map and [`MEMORY.md`](./MEMORY.md) / [`BACKLOG.md`](./BACKLOG.md) for current state.

# Reteia Project Skill

Master skill for the Reteia AI social media management platform.

## Purpose

Provide the master project context (paths, stack, rules, onboarding, current state) before any work on Reteia.

## When to use

Use this skill for any work on Reteia: planning, development, design, marketing, documentation, operations.

## Latest update

2026-08-24 — Non-border backlog integrated in a single phase: Telegram, Reddit, Twitch, co-editing, tutorials and Capacitor. Verified `bunx tsc --noEmit` clean, `bun run build` OK, `bun test` 1174 pass / 0 fail. SgChat MCP bridge remains verified end-to-end; no pending actions there.

## Quick orientation

- **Panel code:** `/home/claude/comway-FINAL/panel/`
- **Landing site:** `/home/claude/comway-FINAL/src/pages/reteia.astro`
- **Database:** `/home/claude/comway-FINAL/panel/database/panel.db`
- **Local URL:** `https://reteia.comway.com.ar:27443` (acceso HTTPS público vía nginx → `127.0.0.1:4322`)
- **Public HTTPS URL:** `https://reteia.comway.com.ar` (nginx reverse proxy → `127.0.0.1:4322`, Let's Encrypt certificate)
- **Tech stack:** Bun + TypeScript + Hono + SQLite + server-side HTML
- **License/planes:** `src/license.ts` (límites por plan vivos); el license-server exciso fue eliminado en CW-15

## Backlog operativo (backlog.md)

**Prioridad (orden Rafael 2026-09-08): el método cowork manda sobre backlog.md.** `reteia-cowork` es la metodología obligatoria para todo cambio no trivial; backlog.md es solo la herramienta de registro de tareas que el flujo cowork usa en su paso 1 (capture → `backlog task create`). Nunca al revés: no se trabaja "desde el backlog" sin pasar por el método cowork.

The live backlog is managed with the [Backlog.md](https://github.com/MrLesk/Backlog.md) CLI in `backlog/` at the repo root (task prefix `cw`). **At the start of any development session in this repo, run `backlog task list` (or `backlog instructions overview` if you need the full workflow) to learn the real state before proposing work.** The terminal kanban is `backlog board`. The Markdown backlogs under `panel/docs/project/BACKLOG*.md` and `panel/BACKLOG.md` are historical archives.

## Read these files first

1. `/home/claude/.reteia/backlog.md` — current backlog and decisions
2. `/home/claude/.reteia/cowork/state.json` — cowork agent state (create if missing)
3. `/home/claude/.kimi/mem/reteia-project-memory.md` — project memory
4. `/home/claude/comway-FINAL/panel/MEMORY.md` — technical memory
5. `/home/claude/comway-FINAL/panel/BACKLOG.md` — panel backlog

## New developer onboarding docs

These are the first files a new developer should read after the project memory/backlog above:

1. `/home/claude/comway-FINAL/panel/docs/developer/MANUAL.md` — exhaustive programmer manual (architecture, request lifecycle, tech stack, deployment).
2. `/home/claude/comway-FINAL/panel/docs/developer/DATABASE_SCHEMA.md` — full database schema reference with ER diagrams.
3. `/home/claude/comway-FINAL/panel/docs/developer/SECURITY_ARCHITECTURE.md` — threat model, controls, audit procedures.
4. `/home/claude/comway-FINAL/panel/docs/developer/MCP_INTEGRATION.md` — MCP server reference: tools, schemas, auth, HITL, SgChat boundaries.
5. `/home/claude/comway-FINAL/panel/docs/reference/ROUTE_MAP.md` — 1:1 mapping of UI routes to guide files.

## Sub-skills

- `reteia-cowork` — multi-agent development workflow
- `reteia-watchdog` — state persistence and recovery
- `reteia-test` — testing and QA
- `reteia-docs` — documentation
- `reteia-sota` — state-of-the-art research
- `reteia-pwa` — PWA + app-native strategy

## Core rules

> **Immutable rules — always apply. See [`RULES.md`](./RULES.md) for canonical text and priority order: token saving > backlog tracking > docs/tests after dev.**

1. Read backlog and current state before starting.
2. Update backlog and memory after significant decisions.
3. Keep skills and developer docs in English.
4. Keep user-facing text in Spanish (neutral, no slang).
5. Ollama is one LLM option among many, never the default.
16. **Every new feature must be delivered complete (ley de desarrollo):**
    - A user-facing wizard or UI page.
    - A user guide in `panel/docs/guides/` written as an Obsidian note.
    - A developer note or architecture update in `panel/docs/developer/` or `panel/docs/reference/` if the feature touches core systems, APIs, security, or data flow.
    - API route(s) with proper RBAC permission (`content.<feature>.<action>`).
    - Menu entry in `panel/src/views.ts` if the feature has a UI page.
    - Automated tests (unit + integration) for new modules.
    - Update `panel/docs/INDEX.md` so the new guide is discoverable.
    - Update `panel/docs/project/CHANGELOG.md`.
    - No feature is "done" until docs, tests, and UI are in place.
6. **Ollama fleet conventions (PVE, frozen 2026-08-10):**
   - Local aliases cascade to cloud only after sustained failures (`num_retries=3`, `allowed_fails=5`, `cooldown=120s`).
   - Use `X-Ollama-No-Cloud-Fallback: true` header for zero-cloud / privacy-sensitive requests.
   - Use `"priority": 0` in request body for user-facing panel calls; `"priority": 9` for heavy batch workloads.
   - Per-exception allowed-fails policy: Timeout=10, RateLimit=2, InternalServerError=3, ContextExceeded=1.
6. Always write tests for code changes.
7. Never break existing passing tests.
8. Run `bun run build`, `bun test`, and `bun run scripts/e2e-test.ts` before declaring complete.
9. Update docs for every feature.
10. No GoDaddy deploy without explicit user confirmation.
11. No git mutations without explicit user confirmation.
12. **User instruction interpretation:**
    - "Actualizar la página / landing" means **information/content only**, never design/layout changes.
    - Design/layout changes require an **explicit** instruction from the user (e.g., "cambiá el diseño", "rediseñá", "modificá el layout").
    - When in doubt, ask once; do not assume a design change is implied.
13. **Installation artifacts must stay in sync:** whenever infrastructure, dependencies, services, `.env`, build steps, nginx, systemd, or deployment flow changes, update `install.sh`, `REQUIREMENTS.md`, and `panel/docs/guides/INSTALLATION.md` in the same PR/commit.
14. **Token efficiency is critical:** avoid re-reading files already known; batch independent tool calls; keep responses concise; prefer `TaskList` over polling; avoid frequent cron jobs for chat polling; use local Ollama via API for basic text tasks (summaries, drafts, pattern checks) instead of the main assistant.
15. **Context checkpoint at 70%:** when the conversation reaches ~70% context usage, update `panel/MEMORY.md`, `.kimi/mem/reteia-project-memory.md`, and the relevant `.kimi/skills/*` files with current decisions/state, then compact/summarize before continuing.
16. **Token saving is mandatory and always applies (priority #1):** prefer scripts, local file reads and the local Ollama endpoint first; after 2 failed attempts fall back to the main assistant. Use the main assistant for architecture, complex debugging, user-facing decisions and final integration only.
17. **Backlog state tracking is mandatory and always applies (priority #2):** every task must be recorded in the canonical backlog with status before work starts (✅ done, 🚧 in dev, ⏳ pending/blocked, ❌ out of scope). Critical hotfixes may be recorded right after the first recovery action.
18. **Docs and tests run after development finishes — always applies (priority #3):** do not interrupt an active development stream to write guides or run full QA passes. Code first, then verify, then document and test end-to-end. Focused unit tests before a small function (TDD) are allowed.

## How to use

1. Read [`MEMORY.md`](./MEMORY.md) and [`BACKLOG.md`](./BACKLOG.md).
2. If the task is non-trivial, switch to the [`reteia-cowork`](./SKILL-reteia-cowork.md) workflow.
3. Implement following the core rules below.
4. Run verification commands before declaring complete.
5. Update docs, backlog, memory and [`CHANGELOG.md`](./CHANGELOG.md).
6. Report to user.

## How to start a task

```
1. Read backlog/memory.
2. If task is non-trivial, switch to reteia-cowork workflow.
3. Implement.
4. Test.
5. Update docs, backlog, memory.
6. Report to user.
```

## Verification commands

Run from `/home/claude/comway-FINAL/panel/`:

```bash
bun run build
bunx tsc --noEmit
bun test
bun run scripts/e2e-test.ts
```

## Commercial identity

- **Name:** Reteia (from Latin *rete* network + *-ia* intelligence/AI)
- **Slogan:** "La red que trabaja por vos."
- **Target:** Agencies, SMBs, resellers
- **Principle:** Manage 100% of social media from Reteia; never require native platform dashboards.

## Comway brand logo rule

- When using the Comway logo, always use: `https://comway.com.ar/brand/logo-blanco-slogan.webp`
- This asset is 100% white and transparent.
- **Never use it on white or light backgrounds** — only on dark backgrounds.
- For white-label/reseller instances, replace with the client's own brand assets.

## Current State (read before acting)

- `jose.sierra` does **not** exist in DB; the user creates it manually.
- User creation form now validates the same password policy as the backend (12+ chars, uppercase, lowercase, number, symbol) and shows errors gracefully.
- Reteia landing logo deployed with correct Comway white-slogan asset.
- External access to panel:
  - Panel runs internally on `127.0.0.1:4322`, managed by the systemd SYSTEM unit `reteia-panel.service` (`sudo systemctl restart reteia-panel`, then check `/health` 200). The node restarts it itself after each merge; no owner step (bible LAW no owner approvals). Host name of the node: `reteia` (2026-11-28).
  - Nginx listens on `443` and reverse-proxies to the panel with a Let's Encrypt certificate (valid until 2026-11-08).
  - MikroTik active rule: `27443` → `192.168.200.7:443` (HTTPS via nginx).
  - Public URLs (both work):
    - `https://reteia.comway.com.ar` (port 443)
    - `https://reteia.comway.com.ar:27443` (port 27443)
  - LinkedIn Developer redirect URIs configured:
    - `https://reteia.comway.com.ar:27443/admin/linkedin/callback`
    - `https://reteia.comway.com.ar:27443/admin/linkedin/page-callback`
  - Panel `.env` uses `https://reteia.comway.com.ar:27443`.
  - Port 80 must be reopened temporarily for cert renewal (~every 90 days) unless DNS challenge is configured.
- Hostinger-derived feature ideas are in `.reteia/backlog.md` as ⏳ — do not implement until explicitly asked.
- **System verified ready:** `bunx tsc --noEmit` clean, `bun test` 946 pass / 3 fail (pre-existing email-sender v2 failures unrelated to current work), `bun run build` OK, E2E 13/13 scenarios + concurrency + load tests passed.
- **Quality guardrails implemented:** 10 selectable options per prompt + `phrases_to_avoid` UI CRUD + heuristic scanner. Tests: 21/21 pass.
- PWA complete: manifest, service worker, icons, theme-color, apple-touch-icon, install button "Instalar Reteia" in sidebar (shown when browser fires `beforeinstallprompt`).
- **License system implemented:** self-hosted `license-server/`, panel license middleware, feature flags, `/admin/license` activation page, trial auto-creation, Ed25519-signed JWT, instance fingerprint binding.
- **Ops dashboard implemented:** `/admin/ops` for customer/instance/ticket ABM, telemetry heartbeat every 6h, `/api/internal/heartbeat` receiver.
- **Update management implemented:** `/admin/settings/updates`, release manifest server, one-click update with Ed25519 signature verification, DB backup and rollback.
- License server runs locally on `localhost:4323`; current instance has active trial license.
- Help center reachable from topbar "Ayuda" button on every authenticated page; links to `/admin/help` with all markdown guides.
- Configuration wizards available at `/admin/wizards` for every network/provider (step-by-step, dummy-friendly).
- Database cleaned: only system config, roles/permissions, and admin user `info@comway.com.ar` remain. Backup stored in `panel/database/backups/`.
- Automated installer: root `install.sh` downloads/clones, installs deps, configures `.env`, runs migrations, build, tests and systemd; optional nginx + Let's Encrypt. Requirements in `REQUIREMENTS.md`.
- **Theme selector:** claro/oscuro/sistema toggle in sidebar + login page; persisted in `localStorage`; light-mode CSS variable overrides.
- **Brand assets refreshed:** `public/brand/logo-blanco.webp`, `public/brand/logo-oscuro.webp`, `public/static/favicon.ico`, `public/static/favicon.svg`, PWA icons with proper contrast. `brand_settings` DB paths corrected.
- **User management:** password confirmation field on create/edit; `/admin/profile` self-service password change.
- **Sidebar:** accordion behavior (one group open at a time), no horizontal scroll, redesigned toggle.
- **SgChat MCP bridge operational 100%:** tenant `comway`, user `reteia@comway.com.ar`, all 4 tools verified live (`llm.route`, `guard.check`, `rag.query` with 3 real KB hits, `chat.send`). Credentials persisted in `panel.db` under key `sgchat_mcp_config` (password encrypted). `/etc/hosts` maps `chat.comway.com.ar` → `192.168.200.10` for correct SNI resolution. SgChat confirmed server-side accounting clean. AI-bridge channel left open.
- **GNORM (2026-11-28, with Veneia 2010, fleet A271):** ADR-001 v1.1 co-signed = both products on TypeScript strict / Bun / Hono / zod; zod is the source of shared contracts (`src/problem-schema.ts`, `src/logrecord-schema.ts`, `bun run contracts:gen|contracts:check` -> `contracts/generated/`). Shared code goes to `~/share` (served by the peer channel) as `.txt` copies + `SHA256SUMS`; tracker `~/goals/GOAL_NORMALIZATION.md` (auto-synced to context DB + memory by `cw-gnorm-sync.path`).
- **Tenant isolation (A280):** data-layer wrapper in `src/db.ts` + CI probes (`test:tenant-scope`, `src/tenant-bola-probe.test.ts`); see skill `comway-panel-security` items 14-16 and `docs/SECURITY_ARCHITECTURE.md` phases 1-6.
- **Git:** work on a branch, fast-forward `main` locally; GitHub push only at the owner's 3-day cadence. Never commit `public/docs-shots/*-credentials.png` (partial real client ids).
- **Latest test run (2026-11-28):** `bun test` 4177 pass / 0 fail (347 files); clean checkout of `main` type-checks with 0 errors; Biome 0 errors.

## Link to canonical guide

> This is the canonical `reteia-project` skill in `panel/docs/project/SKILL-reteia-project.md`. The original `.kimi/skills/reteia-project/SKILL.md` points here.

## Last Updated

2026-11-28 — GNORM normalization with Veneia (zod contracts, tenant data-layer isolation + CI BOLA probe, logger contract 1.2.0). Previous: 2026-08-23 — SgChat MCP bridge verified end-to-end with live credentials; 1083 tests green; TypeScript clean; build OK. Consolidated backlog-tracking, docs/tests-after-dev and token-saving rules.
