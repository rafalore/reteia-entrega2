---
title: Reteia Test Skill
name: reteia-test
description: Quality assurance and testing workflow for Reteia.
version: 1.0.0
audience: internal
tags: [project, skill, reteia, test]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical guide for `reteia-test`. See [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md) for the full skill/memory map.

# Reteia Test Skill

Quality assurance and testing workflow for Reteia.

## Purpose

Ensure every change to Reteia is verified through multiple test layers before integration. Testing is not a final step; it runs continuously alongside development.

## When to use

Use before integrating any code change, when adding a feature, after bug fixes, and before declaring a task complete.

## How to use

1. Write unit/integration tests alongside code changes.
2. Run the verification commands below.
3. If a test fails, fix the root cause; do not disable the test.
4. Add regression tests for every bug fix.
5. Report the final test line in your handoff.

## Test layers

| Layer | Scope | Tools |
|---|---|---|
| Unit | Functions, utilities, helpers | `bun test` |
| Integration | API endpoints, DB queries | `bun test` |
| E2E | Full user flows | `bun run scripts/e2e-test.ts` + Playwright |
| Type check | TypeScript correctness | `bunx tsc --noEmit` |
| Build | Bundle and compile | `bun run build` |
| Visual / UI | Responsive design | Manual + Playwright screenshots |
| Performance | Load, stress | `bun run scripts/stress-test*.ts` |
| Security | OWASP, auth, injection | Custom tests + `security.test.ts` |

## Rules

1. Every code change must include tests.
2. E2E tests must cover at least the happy path of every major feature.
3. All tests must pass before a task is marked complete.
4. If a test fails, fix the root cause; do not disable the test.
5. After any bug fix, add a regression test.
6. Run the full suite before integration.
7. Document flaky tests and fix them within the same phase.

## Verification commands

Run from `/home/claude/comway-FINAL/panel/`:

```bash
bun run build
bunx tsc --noEmit
bun test
bun run scripts/e2e-test.ts
```

## E2E critical paths

- Login with 2FA
- Create and configure LLM providers
- Generate content (text + image)
- Schedule and publish to LinkedIn
- Schedule and publish to blog
- Add and manage social accounts
- Create and manage users
- Build and deploy site
- View analytics dashboard

## Agentic gauntlet (CW-94)

The agentic runtime has a dedicated E2E gauntlet in `panel/src/gauntlet/`:

```bash
bun test src/gauntlet/   # ~150 ms, also part of the default `bun test` suite
```

- `agentic-gauntlet.test.ts` — happy path end to end (goal → plan → parallel
  fan-out → barrier → critic → HITL publish gate → human approval → goal
  done) plus a `pass^4` stability assertion via `runPassK`.
- `agentic-stress.test.ts` — FIFO queue drain order under a concurrency cap,
  tenant-budget pause + resume replay, in-flight abort semantics, and
  cross-tenant isolation (fail-closed reads).

Law of the gauntlet: run the real functions with a fake LLM/critic injected
through the public options seam of `goal-runner`/`orchestrator-v2`. No module
mocks — if a seam is missing, that is a bug, not a workaround. Stability
metrics live in `src/agents/agentic-metrics.ts` (`runPassK`,
`autoApprovalRate`); see MANUAL.md §9.4 (CW-94) for interpretation.

## Performance targets

- First Contentful Paint < 1.5s
- Time to Interactive < 3s
- API p95 response time < 500ms
- E2E critical path < 60s

## Accessibility targets

- WCAG 2.2 AA compliance
- Keyboard navigation for all interactive elements
- Screen reader labels for icons and images
- Color contrast ratio >= 4.5:1

## Landing page tests

Run from `/home/claude/comway-FINAL/`:

```bash
bun run build
PASSES=5 node tests/reteia-e2e.mjs
npx html-validate dist/reteia/index.html
node tests/reteia-axe-debug.mjs
```

## Recent fixes to keep tested

- Mobile drawer uses `inert` when closed.
- Decorative SVGs inside focusable controls use `focusable="false"`.
- Network marquee badges use high-contrast dark fill + brand border.
- Footer text uses `text-slate-400` on dark background for contrast.
- Page title kept under 70 characters.

## Link to canonical guide

> This is the canonical `reteia-test` skill in `panel/docs/project/SKILL-reteia-test.md`. The original `.kimi/skills/reteia-test/SKILL.md` points here.
