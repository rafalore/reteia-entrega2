---
title: Master Backlog Workflow — Reteia
description: Documentación técnica de Reteia.
audience: developer
tags: [workflows, master, backlog, workflow, reteia]
last_verified: 2026-09-04
status: draft
---
# Master Backlog Workflow — Reteia

> Unified cowork workflow for all remaining non-blocked backlog items.
> Internal working language: English. User-facing docs: Spanish.
> Source: consolidated from `BACKLOG.md`, `MEMORY.md`, and archived workflows.

## 1. What is already done (do not rebuild)

- Planes, limits, PWA dynamic manifest, white-label.
- License server with plans, licenses, instances, subscriptions, heartbeat.
- Ops dashboard customer/instance CRUD with VPS fields and SLA.
- Ads module (campaigns, ad sets, audiences, creatives, ads, metrics, AI, A/B, jobs, rate limiter).
- Guardrails system (heuristic + Ollama + hosted providers, MCP tool, UI, tests).
- SgChat MCP + webhook integration (social_list_inbound, social_reply).
- Hostinger AI content tools integration (plagiarism, research, SEO, email, WordPress, grammar, templates).
- Browser extension for clip + quick post.
- Brand voice / per-brand fine-tuning.
- Slack notifications.
- Unified inbox with manual reply and SgChat toggle.
- Rich WYSIWYG editor, image/video/audio generation, post-production.
- Social connectors UI/logic (real OAuth publishing blocked by platform approvals).
- Analytics/KPI dashboard.

## 2. Remaining work (non-blocked)

### A. Ops seller panel — finish integration
**Goal:** provision and track customer VPS instances from a central Reteia instance.
**Status:** in progress via `ops-license-integration-workflow.md` (agents 228-231).
**Deliverables:**
- Live license status synced from license-server in ops dashboard.
- Actions: change plan, revoke license, renew subscription, regenerate token.
- Instance brand override UI (logo, colors, favicon, email from name) for white-label instances.
- Provision wizard: create customer → select plan → VPS provider/IP/SSH → generate license key → activation link.
- Server settings UI: public IP for fingerprint, license-server admin key, test connection.

### B. Team collision detection
**Goal:** prevent two team members from editing the same draft/post/campaign at the same time.
**Deliverables:**
- `draft_locks` table or in-memory lock with SSE.
- Lock acquired on edit, released on save/timeout.
- UI shows "User X is editing" and blocks conflicting actions.
- Tests in `src/collision.test.ts`.

### C. Visual drag-and-drop calendar (complete)
**Goal:** full accessible drag-and-drop calendar for scheduled content.
**Deliverables:**
- Calendar grid view with drag handles.
- Drop to reschedule with conflict detection.
- Keyboard navigation and screen-reader labels.
- Mobile-friendly layout.

### D. AI caption repurposing v2
**Goal:** generate network-optimized variants from a master long-form post.
**Deliverables:**
- Chain-of-thought prompt for repurposing.
- Quality scoring per variant.
- One-click approve all / edit individually.
- Save variants as linked drafts.

### E. Client approval with enriched preview
**Goal:** send clients a branded preview link with approve/reject/comment.
**Deliverables:**
- HMAC-signed preview URLs.
- Public preview page showing rendered post, image, scheduled time, network.
- Approve / reject / request changes buttons.
- Email notification on decision.

### F. Demo video / interactive product tour
**Goal:** in-app guided tour for first-time users.
**Deliverables:**
- `tour_steps` table or JSON config.
- Shepherd.js or custom step-by-step overlay.
- Tour triggered on first login and from Help menu.
- Spanish + English tours.

### G. Case-study templates and testimonials
**Goal:** marketing section on landing with real customer stories.
**Deliverables:**
- `case_studies` table and ABM in panel.
- Landing section component.
- Template for metrics, quote, logo, CTA.

### H. Replace placeholder social proof
**Goal:** remove fake client logos on landing.
**Deliverables:**
- Replace placeholders with real testimonials or hide section until we have them.
- UI to manage testimonials from panel.

### I. Security / hardening (continuous)
**Goal:** OWASP 2026 alignment.
**Deliverables:**
- Dependency scan automation (already partial).
- Security smoke tests (already partial).
- Pen-test checklist completion.

### J. Docs / memory / skills maintenance
**Goal:** keep docs 1:1 with code.
**Deliverables:**
- Update `OPS_DASHBOARD.md`, `LICENSE_MANAGEMENT.md`, `SERVER_SETTINGS.md` after ops integration.
- Update landing copy if features change.
- Update skills if conventions change.

## 3. Blocked by third parties (do NOT develop until unblocked)

- LinkedIn Community Management API approval.
- OAuth apps/credentials for X, Facebook, Instagram, Bluesky, TikTok, Pinterest.
- Google Search Console / Bing verification status.
- Server-side `ffmpeg`/`ffprobe` installation (infrastructure, not code).
- Legal review of terms/privacy.

## 4. Agent assignments

| Agent | Role | Scope | Priority |
|---|---|---|---|
| ops-integration | lead backend | Finish ops-license bridge + actions | P0 (running) |
| ops-frontend | frontend | Instance license UI + brand override + provision wizard | P0 (running) |
| panel-settings | frontend/backend | Server-settings IP/license key config | P0 (running) |
| qa-docs | QA/docs | Help topics, docs, checklist | P0 (running) |
| collision | backend/frontend | Team collision detection | P1 |
| calendar | frontend | Visual drag-and-drop calendar | P1 |
| repurposing | AI/backend | Caption repurposing v2 | P1 |
| approval | backend/frontend | Client approval enriched preview | P1 |
| tour | frontend | Interactive product tour | P2 |
| marketing | frontend/docs | Case studies + testimonials + landing social proof | P2 |

## 5. Anti-collision contracts

- `src/index.ts` — only agents assigned to route registration may edit.
- `src/views.ts` — layout/login changes forbidden without explicit approval; new views in `src/<feature>-views.ts` or `src/views.ts` helper sections only.
- `src/db.ts` — append migrations at the end; announce new tables in agent summaries.
- `docs/guides/*` — docs agent owns; others add notes only.
- `BACKLOG.md` / `MEMORY.md` — lead updates after each batch.

## 6. Verification

```bash
cd /home/claude/comway-FINAL/panel
bunx tsc --noEmit
bun run build
bun test
bun run scripts/e2e-test.ts
```

## 7. State tracking

- Current state: `/home/claude/.reteia/cowork/state.json`
- Agent summaries: `/home/claude/.reteia/cowork/*-summary.md`
