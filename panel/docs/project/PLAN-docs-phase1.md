---
title: Plan: Reteia Documentation 1:1 + Programmer Manual
description: Lead integrates and commits after Round 3.
audience: internal
tags: [project, plan, docs, phase1, reteia, documentation]
last_verified: 2026-09-04
status: draft
---
# Plan: Reteia Documentation 1:1 + Programmer Manual

## Goal
Create exhaustive, 1:1 documentation and inline code comments so any developer can pick up the project and understand everything.

## Deliverables
1. **User docs audit & organization** — ensure every existing guide is discoverable, cross-linked, and indexed 1:1 with UI routes.
2. **Programmer Manual** — exhaustive developer-oriented document (English) covering **every possible detail** a new developer needs:
   - All programming languages used (TypeScript, JavaScript, SQL, Bash, Python, CSS/HTML, Mermaid, Markdown) and why each one is used where it is.
   - Exact runtime and framework versions where relevant (Bun, Hono, Astro, SQLite, jose, Zod, etc.).
   - Architecture overview with UML/C4 diagrams (Mermaid): context, containers, components, deployment.
   - Request lifecycle from nginx → Bun → Hono middleware → route handler → DB → response.
   - Project structure: `panel/`, `src/pages/reteia.astro`, `license-server/`, `browser-extension/`, `docs/`, `scripts/`, `.kimi/skills/`, `.reteia/`, `ai-bridge/`.
   - Complete file tree of important directories.
   - Database schema with ER diagram; every table, column, index, trigger, view explained.
   - Auth, sessions, JWT, TOTP 2FA, RBAC permissions/roles, audit logs.
   - Security model: headers, CSP, CSRF, rate limiting, IP allowlist, guardrails, license enforcement, dependency scanning, smoke tests.
   - MCP server architecture, all exposed tools, auth, HITL gate, SgChat boundaries.
   - LLM integration: providers, fallback cascade, system prompts, vision, embeddings, guardrails.
   - Image/video/audio generation pipelines and post-production.
   - Social network connectors: OAuth flows, token storage/refresh, publishing, metrics.
   - Ads module: connectors, rate limiter, job queue, AI suggestions, A/B testing.
   - License server, ops dashboard, updates, telemetry, white-label.
   - Notification system (email, Slack, in-app).
   - Browser extension architecture.
   - Testing strategy: unit, integration, E2E, load, security smoke.
   - Deployment: local systemd, nginx, Let's Encrypt, GoDaddy rsync.
   - Environment variables reference table.
   - Skills and memory files reference (where they live and what they contain).
3. **Security deep-dive manual** — detailed security architecture, threat model, STRIDE, OWASP mapping, audit procedures, incident response.
4. **MCP integration manual** — exhaustive reference: all tools, JSON schemas, auth, HITL, webhooks, SgChat boundaries.
5. **Inline code comments** — Linux-kernel style file headers and JSDoc/TSDoc for public functions in core files, explaining purpose, parameters, return values, side effects, examples.
6. **Skills & memory update** — update every `.kimi/skills/*` file, `panel/MEMORY.md`, `.kimi/mem/reteia-project-memory.md`, `panel/BACKLOG.md`, `.reteia/backlog.md` so any future developer/AI knows where docs live.

## Anti-collision rules
- Each agent owns specific files; no agent edits another agent's primary files.
- `src/index.ts`, `src/views.ts`, `src/help.ts`, `docs/guides/INDEX.md` are shared and must be updated only by the integration/QA agent at the end.
- New files use unique names; never overwrite another agent's output.
- Code-comment agents must only ADD comments/docs; no logic changes.

## Agent assignments

### Agent A — docs-audit
- Reads all `panel/docs/guides/*.md` and `docs/guides/INDEX.md`.
- Creates a 1:1 mapping of UI route → guide file.
- Updates `docs/guides/INDEX.md` with a complete, organized index.
- Creates missing cross-links and a `docs/guides/ROUTE_MAP.md`.
- Does not edit panel source code.

### Agent B — programmer-manual
- Creates `panel/docs/DEVELOPER_MANUAL.md` (the main programmer manual).
- Uses Mermaid diagrams for architecture, DB ER, auth flow, request lifecycle.
- Covers all sections listed in deliverable 2.
- Reads `panel/MEMORY.md`, `panel/BACKLOG.md`, DB schema, key source files.
- Also creates `panel/docs/DATABASE_SCHEMA.md` with full table reference.

### Agent C — security-manual
- Updates `panel/docs/guides/SECURITY.md` (user-facing).
- Creates `panel/docs/SECURITY_ARCHITECTURE.md` (developer-facing) with threat model, OWASP 2021/2026 mapping, controls, audit checklist.
- Reads `panel/src/security.ts`, `panel/src/rbac.ts`, `panel/src/auth.ts`, `panel/src/guardrails.ts`, `panel/src/license-middleware.ts`.

### Agent D — mcp-manual
- Updates `panel/docs/guides/mcp-sgchat.md`.
- Creates `panel/docs/MCP_INTEGRATION.md` (developer reference) with all tools, schemas, auth, HITL flow.
- Reads `panel/src/mcp/`, `panel/src/integration.ts`, `panel/src/mcp.test.ts`.

### Agent E — core-code-comments
- Adds file headers and JSDoc to:
  - `panel/src/db.ts`
  - `panel/src/auth.ts`
  - `panel/src/rbac.ts`
  - `panel/src/security.ts`
  - `panel/src/config.ts`
  - `panel/src/brand.ts`
- No logic changes.

### Agent F — llm-content-comments
- Adds file headers and JSDoc to:
  - `panel/src/llm.ts`
  - `panel/src/guardrails.ts`
  - `panel/src/image-generation.ts`
  - `panel/src/video.ts`
  - `panel/src/audio-generation.ts`
  - `panel/src/image-composer.ts`
- No logic changes.

### Agent G — social-ops-comments
- Adds file headers and JSDoc to:
  - `panel/src/linkedin.ts`
  - `panel/src/twitter.ts`
  - `panel/src/facebook.ts`
  - `panel/src/instagram.ts`
  - `panel/src/bluesky.ts`
  - `panel/src/tiktok.ts`
  - `panel/src/pinterest.ts`
  - `panel/src/license.ts`
  - `panel/src/ops.ts`
  - `panel/src/ads-connectors.ts`
- No logic changes.

### Agent H — skills-backlog-integration
- Updates `.kimi/skills/reteia-project/SKILL.md` with new docs locations.
- Updates `.kimi/skills/reteia-docs/SKILL.md` with programmer manual reference.
- Updates `panel/MEMORY.md` and `.kimi/mem/reteia-project-memory.md` with docs completion status.
- Updates `panel/BACKLOG.md` and `.reteia/backlog.md` to mark docs 1:1 as done and list new assets.
- Integrates any cross-links into `docs/guides/INDEX.md` only if safe (coordinate with Agent A).

### Agent I — qa-docs-final
- Runs `bunx tsc --noEmit`, `bun run build`, `bun test`, `bun run scripts/e2e-test.ts`.
- Verifies all new docs render correctly from `/admin/docs`.
- Checks that no logic was broken by comments-only agents.
- Produces final summary report.

## Execution order
Round 1 (parallel): A, B, C, D  
Round 2 (parallel): E, F, G  
Round 3 (parallel): H, I  

Lead integrates and commits after Round 3.

## Success criteria
- `bun test` still passes (917/917 or current green count).
- `bun run build` OK.
- `bunx tsc --noEmit` OK.
- E2E 14/14.
- All docs accessible via `/admin/docs`.
- No logic changes; only docs and comments added.
