---
title: Reteia Immutable Rules
description: Rules are applied in this order when they conflict:
audience: internal
tags: [project, rules, reteia, immutable]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Immutable development rules for Reteia. These apply to every session, agent and task. For project context see [`MEMORY.md`](./MEMORY.md) and [`BACKLOG.md`](./BACKLOG.md).

# Reteia Immutable Rules

## Priority order

Rules are applied in this order when they conflict:

1. **Token saving** — highest priority.
2. **Backlog state tracking** — mandatory before starting normal work.
3. **Docs/tests after development** — run only after the implementation stream finishes.

---

## 1. Token saving — always applies, priority #1

Prefer low-token tools for routine work:
- Scripts and local file operations.
- Local Ollama endpoint for summaries, drafts, pattern checks and simple classifications.

Reserve the main assistant for:
- Architecture decisions.
- Complex debugging.
- User-facing decisions.
- Final integration and reporting.

### Fallback rule
- Try Ollama first for any text task it can reasonably handle.
- After **2 failed attempts**, fall back to the main assistant.
- A "failed attempt" means: timeout, error, empty/bad response, or response that cannot be used without extra rounds.
- If Ollama is known to be down before starting, skip directly to the main assistant.

---

## 2. Backlog state tracking — always applies, priority #2

Every feature, fix, spike or research task must be recorded in the canonical backlog with a clear status **before** work starts.

Status markers:
- ✅ done
- 🚧 in development / partial
- ⏳ pending or blocked
- ❌ out of scope / backlog

### Exception: critical hotfix
- If the panel is down, a security issue is active, or a session is about to be lost, act immediately.
- Record the task in the backlog **right after** the first recovery action (within the same turn if possible).

### Why
The backlog is the recovery map. Without it, sessions repeat work, generate duplicate code and lose context.

---

## 3. Docs and tests run after development finishes — always applies, priority #3

Do not interrupt an active development stream to write user guides or run full QA passes.

Order of work:
1. Implement the feature/fix.
2. Verify with focused tests and `bunx tsc --noEmit`.
3. Run full QA and write/update docs.

### Exception: TDD unit tests
- Writing a focused unit test **before** a small function (TDD) is allowed.
- This exception does **not** apply to integration tests, E2E tests, user manuals or developer docs.

---

## Enforcement

These rules are referenced from:
- [`SKILL-reteia-project.md`](./SKILL-reteia-project.md) — core rules.
- [`MEMORY.md`](./MEMORY.md) — cowork conventions.
- [`BACKLOG-reteia.md`](./BACKLOG-reteia.md) — development rules.
- `.kimi/mem/reteia-project-memory.md` — memory pointer.
- `.reteia/backlog.md` — synced project backlog.

## Last Updated

2026-08-19 — Rules prioritized, hotfix exception added, Ollama fallback limited to 2 attempts, TDD unit tests allowed.
