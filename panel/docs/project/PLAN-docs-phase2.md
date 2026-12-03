---
title: Plan: Reteia Documentation 100 % 1:1 + Unified Folder
description: Documentación técnica de Reteia.
audience: internal
tags: [project, plan, docs, phase2, reteia, documentation]
last_verified: 2026-09-04
status: draft
---
# Plan: Reteia Documentation 100 % 1:1 + Unified Folder

## Goal
Make `panel/docs/` the single source of truth for ALL documentation, complete every missing user guide, comment every remaining source file, and document license-server / browser-extension so any developer can understand everything.

## Unified structure (single root: panel/docs/)

```
panel/docs/
├── INDEX.md                      # master index
├── README.md                     # what each subfolder contains
├── guides/                       # user-facing Spanish guides (existing)
├── developer/                    # programmer docs
│   ├── MANUAL.md
│   ├── DATABASE_SCHEMA.md
│   ├── SECURITY_ARCHITECTURE.md
│   └── MCP_INTEGRATION.md
├── reference/                    # route maps, API ref, env vars
│   ├── ROUTE_MAP.md
│   ├── MISSING_GUIDES.md
│   └── ENV_VARS.md
├── project/                      # project memory, backlog, plans
│   ├── MEMORY.md                 # copy/entry point to panel/MEMORY.md
│   ├── BACKLOG.md                # copy/entry point to panel/BACKLOG.md
│   ├── SKILLS_AND_MEMORY.md      # where .kimi/ files live
│   └── COWORK_PLANS.md
├── license-server/               # license server developer docs
│   ├── README.md
│   └── ARCHITECTURE.md
├── browser-extension/            # browser extension docs
│   ├── README.md
│   └── ARCHITECTURE.md
└── workflows/                    # existing workflow files
```

## Deliverables

1. **Unified index and links**
   - Rewrite `panel/docs/INDEX.md` to list all sections.
   - Fix every internal link after the move to `developer/` and `reference/`.
   - Create `panel/docs/README.md` explaining the folder layout.
   - Create `panel/docs/project/SKILLS_AND_MEMORY.md` mapping `.kimi/` files.

2. **Missing user guides (16 from MISSING_GUIDES.md)**
   - `/admin/settings` → `SETTINGS_PANEL.md`
   - `/admin/review` → `REVIEW_WORKFLOW.md`
   - `/admin/accounts` → `SOCIAL_ACCOUNTS.md`
   - `/admin/community` → `COMMUNITY_ENGAGEMENT.md`
   - `/admin/agents` → `AI_AGENTS.md`
   - `/admin/campaigns` → `CAMPAIGNS.md`
   - `/admin/blog` → `BLOG_MANAGER.md`
   - `/admin/websites` → `WEBSITES_CONNECTOR.md`
   - `/admin/listening` → `SOCIAL_LISTENING.md`
   - `/admin/webhooks` → `WEBHOOKS_INBOUND.md`
   - `/admin/extension` → `BROWSER_EXTENSION.md` (user guide)
   - `/admin/ads` → split/expand from ads.md if needed
   - `/admin/analytics` → `ANALYTICS_DASHBOARD.md`
   - `/admin/calendar` → `EDITORIAL_CALENDAR.md`
   - `/admin/inbox` → `UNIFIED_INBOX_REPLY.md`
   - `/admin/deploy` → `BUILD_AND_DEPLOY.md`

3. **Remaining source-file comments**
   - Add Linux-style headers + JSDoc to every remaining `.ts` file in `panel/src/` that is not already commented.
   - Priority: `index.ts`, `views.ts`, `reports.ts`, `notifier.ts`, `smtp.ts`, `backup.ts`, `deploy.ts`, `help.ts`, `docs.ts`, `markdown.ts`, `icons.ts`, `agents.ts`, `rag.ts`, `embeddings.ts`, `memory.ts`, `scraper.ts`, `blog.ts`, `extension-api.ts`, `api-keys.ts`, `wizard-framework.ts`, `wizards/*.ts`, `*-routes.ts`, `*-views.ts`.
   - Also comment `license-server/*.ts` and `browser-extension/` JS/TS files.

4. **License server & browser extension docs**
   - `panel/docs/license-server/README.md` and `ARCHITECTURE.md`.
   - `panel/docs/browser-extension/README.md` and `ARCHITECTURE.md`.

5. **Skills/memory sync**
   - Update `.kimi/skills/reteia-project/SKILL.md` to point to the new unified paths.
   - Update `panel/MEMORY.md` and `.kimi/mem/reteia-project-memory.md`.
   - Update `panel/BACKLOG.md` and `.reteia/backlog.md`.

6. **QA final**
   - `bunx tsc --noEmit`, `bun run build`, `bun test`, E2E.
   - Verify every `/admin/help/*` path resolves.
   - Verify no broken internal markdown links.

## Anti-collision rules
- Docs agents only touch `.md` files.
- Code-comment agents only add comments; no logic changes.
- Only one agent edits `docs.ts` / `INDEX.md` (Agent J).
- Subdivide source files among comment agents by folder/prefix.

## Execution order
Round 1: Agent J (unify index + links) in parallel with Agent K (missing guides)  
Round 2: Agent L (remaining panel src comments) in parallel with Agent M (license-server + browser-extension docs)  
Round 3: Agent O (skills/backlog sync) in parallel with Agent N (QA final)
