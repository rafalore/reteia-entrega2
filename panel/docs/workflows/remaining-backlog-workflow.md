---
title: Remaining Backlog Workflow — Reteia
description: Documentación técnica de Reteia.
audience: developer
tags: [workflows, remaining, backlog, workflow, reteia]
last_verified: 2026-09-04
status: draft
---
# Remaining Backlog Workflow — Reteia

> Cowork run for the non-blocked items still pending from `master-backlog-workflow.md`.
> Internal working language: English. User-facing docs: Spanish.

## 1. Scope

### A. Team collision detection UI integration ✅
**Current state:** `src/db.ts` already has `acquireLock`, `releaseLock`, `refreshLock`, `isLocked`, `getActiveLocks`, `refreshLocksBySession` and `collision_locks` table. Tests exist in `src/collision.test.ts`.
**Gap:** the locks are not used in the draft/post/campaign editor UI.
**Deliverables:**
- Acquire lock when a user opens a draft/campaign for editing.
- Show "User X is editing" banner and block save/approve for others.
- Auto-release on save, cancel, or page unload (heartbeat + timeout).
- SSE or polling endpoint to broadcast active locks to other sessions.
- Tests in `src/collision-integration.test.ts`.

### B. AI caption repurposing v2 UI integration ✅
**Current state:** `src/repurposing.ts` has full service with chain-of-thought prompts, quality scoring, and parsing. Tests in `src/repurposing.test.ts`.
**Gap:** no UI flow to repurpose a long post into network variants.
**Deliverables:**
- "Repurpose" button in draft detail and review pages.
- Modal/wizard: select source draft, networks, tone, length.
- Generate variants, show quality score per variant, allow edit/approve/reject.
- Save approved variants as linked child drafts with `asset_relations`.
- Tests in `src/repurposing-integration.test.ts`.

### C. Interactive product tour ✅
**Current state:** none.
**Deliverables:**
- `tour_steps` config (DB `app_settings` or JSON file).
- First-login detection and tour auto-start.
- Step-by-step overlay highlighting UI elements (sidebar, composer, calendar, review).
- "Restart tour" button in Help menu.
- Spanish + English tour content.
- Tests in `src/tour.test.ts`.

### D. Case-study templates + testimonials ✅
**Current state:** landing has placeholder client logos.
**Deliverables:**
- `case_studies` table: title, client, industry, challenge, solution, results, quote, logo, url, featured flag.
- ABM UI at `/admin/marketing/case-studies`.
- Landing section component at `src/pages/reteia.astro` (or separate partial).
- Replace placeholder social proof with real case studies or hide until available.
- Tests in `src/case-studies.test.ts`.

### E. Replace placeholder social proof ✅
**Current state:** landing shows fake client names.
**Deliverables:**
- Remove or hide placeholder client logos section if no real testimonials exist.
- Add testimonials ABM linked to case studies.
- Optional: import testimonials from case_studies table.

## 2. Agent assignments

| Agent | Role | Scope | Files likely touched |
|---|---|---|---|
| collision | full-stack | Lock acquisition/release in editors, SSE/polling, UI banner | `src/db.ts`, `src/index.ts`, `src/views.ts`, `src/collision-integration.test.ts` |
| repurposing | full-stack | Repurpose wizard UI + save variants | `src/repurposing.ts`, `src/repurposing-routes.ts` (new), `src/views.ts`, `src/repurposing-integration.test.ts` |
| tour | frontend | Product tour overlay + config | `src/tour.ts` (new), `src/views.ts`, `src/index.ts`, `src/tour.test.ts` |
| marketing | full-stack | Case studies ABM + landing section | `src/case-studies.ts` (new), `src/case-studies-routes.ts` (new), `src/views.ts`, `src/pages/reteia.astro`, `src/case-studies.test.ts` |
| qa-docs | QA/docs | Help topics, docs, final verification, memory/backlog update | `src/help.ts`, `docs/guides/*`, `MEMORY.md`, `BACKLOG.md` |

## 3. Anti-collision contracts

- `src/index.ts`: collision agent registers `/api/collision/*`; repurposing agent registers `/admin/api/repurpose/*`; tour agent registers `/api/tour/*`; marketing agent registers `/admin/marketing/*`.
- `src/views.ts`: each agent adds helper functions; do not change layout/login without approval.
- `src/db.ts`: collision agent may add index/helper only; marketing agent adds `case_studies` table.
- `src/pages/reteia.astro`: marketing agent only.
- Docs/memory: qa-docs agent owns final update.

## 4. Verification

```bash
cd /home/claude/comway-FINAL/panel
bunx tsc --noEmit
bun run build
bun test
bun run scripts/e2e-test.ts
```

### Results (2026-08-23)

- `bunx tsc --noEmit` → ✅ no errors
- `bun run build` → ✅ success
- `bun test` → ✅ 972 pass / 0 fail
- `bun run scripts/e2e-test.ts` → ✅ 13 scenarios pass, concurrency OK, load 100/100
- `astro build` (landing) → ✅ 157 pages generated

## 5. State tracking

- `/home/claude/.reteia/cowork/state.json`
- Agent summaries: `/home/claude/.reteia/cowork/*-summary.md`
- Status: all 5 areas implemented and verified.
