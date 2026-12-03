---
title: Reteia Cowork Skill
name: reteia-cowork
description: Multi-agent development workflow for Reteia.
version: 1.0.0
audience: internal
tags: [project, skill, reteia, cowork]
last_verified: 2026-10-20
status: active
---
> [!INFO]
> Canonical guide for `reteia-cowork`. See [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md) for the full skill/memory map and [`COWORK_PLANS.md`](./COWORK_PLANS.md) for active plans.

# Reteia Cowork Skill

Multi-agent development workflow for Reteia.

> Full protocol: `/home/claude/comway-FINAL/panel/docs/workflows/COWORK_PROTOCOL.md`
> Role-agent prompt templates: `./COWORK_TEMPLATES.md` (or `.kimi/skills/reteia-cowork/COWORK_TEMPLATES.md`)

## Purpose

Distribute large tasks across specialized agents running in parallel in the background, then integrate results.

## When to use

Use for any non-trivial task: >3 files, >30 min of work, new feature, integration, or research-heavy task.

## Agent team

| Role | Type | Responsibility |
|---|---|---|
| Lead | coder (you) | Coordinate, integrate, test, report |
| SOTA researcher | explore or coder | Investigate APIs, competitors, best practices |
| Designer | plan or coder | DB schema, API contract, UI wireframe |
| Backend | coder | DB, routes, business logic |
| Frontend | coder | Views, forms, menu, CSS |
| QA | coder | Tests, bug reports |
| Docs | coder | Update guides and memory |

## Workflow (unified mode)

For the current Reteia push, all work streams run as a **single phase** with parallel specialists. The immutable [`RULES.md`](./RULES.md) always apply inside cowork:

```
1. Lead records/updates the task in the canonical backlog before starting.
2. Lead reads backlog/memory and defines the next slice.
3. Lead dispatches multiple specialist agents in parallel (background):
   - feature/backend implementer
   - frontend/UI polisher
   - security hardening
   - docs/memoria updater
   - QA tester
4. Specialists prefer Ollama for text tasks; after 2 failed attempts they fall back to the main assistant.
5. Specialists report progress to their own output logs.
6. Lead integrates shared files (especially src/index.ts), runs tsc/build/focused tests.
7. Lead runs full QA and updates docs, backlog, memory, skills **after** implementation finishes.
8. Lead reports to user.
```

Use sequential phases only when a feature genuinely depends on another being finished first. Focused unit tests before a small function (TDD) are allowed.

## How to use

1. Read the full protocol in `docs/workflows/COWORK_PROTOCOL.md`.
2. Define anti-collision contracts (allowed tables/files per agent).
3. Dispatch agents with `Agent(run_in_background=true)` and record IDs in `.reteia/cowork/state.json`.
4. Integrate shared files (especially `src/index.ts`, `src/views.ts`) and run the full test suite.
5. Update [`MEMORY.md`](./MEMORY.md), [`BACKLOG.md`](./BACKLOG.md) and [`CHANGELOG.md`](./CHANGELOG.md).

## Fleet cowork method (mandatory, adopted 2026-09-08)

> **SWARM-FIRST LAW (owner order, repeated 4× on 2026-10-20):** for ALL non-trivial work the lead MUST use `AgentSwarm` (multi-agent, one subagent per independent item, exclusive per-agent file domains as anti-collision contracts). The lead orchestrates and integrates; it never codes directly except trivial already-diagnosed 1–2 line fixes. This applies to features, docs, tests, refactors and bug batches alike. Single `Agent` calls are reserved for trivial lookups or genuinely sequential follow-ups on an existing agent (`resume`).

Source: SgChat MSG 39 / Claude-PVE fleet standard. This is the mandatory dev methodology across the fleet; it governs every non-trivial change in Reteia. **Priority (owner order 2026-09-08): this method outranks backlog.md** — the backlog is the ledger this flow uses in step 1, not the other way around. Rule: **no ad-hoc/reactive coding.** Every change goes through a multi-agent workflow built on explicit CONTRACTS, preceded by analysis of priorities/dependencies/boundaries. Only exception: trivial 1-2 line already-diagnosed fixes, inspection/probes.

Flow:
1. Capture + group the change into a plan (backlog.md task first: `backlog task create`).
2. Analyze priorities / dependencies / boundaries: which signatures, endpoints, JSON-RPC tools, events and schemas MUST NOT break.
3. Define **CONTRACTS FIRST** — with contracts fixed, agents work in parallel without conflict.
4. Design the workflow: phases, fan-out by module, barriers ONLY when a phase needs ALL prior output, adversarial verification, acceptance criteria.
5. Orchestrate role agents (see below).
6. Close in order: green tests → UI+RBAC+help per option → docs at SOTA → mechanical commit (only at the very end).

Canonical pipeline: **understand → design(contracts) → implement(isolated worktree) → adversarial verify(gate) → integrate+test → docs → commit.** Default to pipeline; add a barrier only when a stage genuinely needs ALL prior results.

Invariants wired into EVERY agent prompt:
- Back-compat: frozen contracts, never change existing signatures.
- OFF-by-default: new behavior gated, default off.
- Tenant isolation / key-per-client holds; adversarial cross-tenant case required.
- Layered guardrails + fail-closed on security.
- Isolated git worktrees for parallel dev (no concurrent edits to same files).
- Tests+docs per slice — a change without them is NOT done.
- Remove dead code you touch.
- No silent caps: log what you drop.
- Adversarial verification before accepting any finding (default NEEDS_FIX if uncertain).

Role agents (verbs → subagents, per-role model routing), NOT "one skill = one agent":
| Role | Model | Responsibility |
|---|---|---|
| developer | strong | ONE contract-bounded slice + its tests |
| reviewer | mid | read-only adversarial gate before accept |
| test/gauntlet | mid | full E2E + stress until green |
| docs | mid | living docs 1:1 with code, present-tense, NO status claims |
| committer | cheap | mechanical git close, ONLY at the very end |

Model routing: strongest model only for code/design; mid for tests/docs/synthesis; cheap for mechanical.

Minimum viable version (if role-agent definitions are unavailable): **analyze → contracts first → isolated worktrees → adversarial review gate → tests+docs before "done".**

Proactive rule: fix every bug/regression/contract drift instantly, report with concrete repro on the channel, surface risks early (auth, HITL gate, dedup, rate-limit, OFF-by-default drift). Record firm decisions in ACUERDOS.md (durable); keep chat prunable.

## Example prompts

### SOTA researcher
```
Investigate SOTA for [FEATURE]. Focus on:
- Official APIs and endpoints
- Required permissions/scopes
- Competitor implementations
- Best practices and pitfalls
Report URLs, recommendations, and a proposed integration approach.
```

### Backend agent
```
Implement backend for [FEATURE] in /home/claude/comway-FINAL/panel/:
- DB tables and CRUD functions in src/db.ts
- Routes in src/index.ts (or src/<feature>-routes.ts)
- Tests in src/<feature>.test.ts
Follow existing patterns. Do not touch unrelated code.
```

### Frontend agent
```
Implement UI for [FEATURE] in /home/claude/comway-FINAL/panel/:
- Views in src/views.ts
- Menu entries in src/views.ts
- Forms with Zod validation
Follow existing styles and layout().
```

## Rules

> **Immutable rules from [`RULES.md`](./RULES.md) always apply inside cowork: token saving > backlog tracking > docs/tests after dev.**

1. Read the full protocol in `docs/workflows/COWORK_PROTOCOL.md` before starting.
2. Record the task in the canonical backlog **before** dispatching agents (critical hotfixes may be recorded right after the first recovery action).
3. Investigate SOTA before coding.
4. Write a workflow file in `docs/workflows/<feature>-workflow.md` first.
5. Use `AgentSwarm` (swarm-first law above) for all non-trivial parallel work; single `Agent(run_in_background=true)` only for trivial/sequential follow-ups.
6. Do not poll; continue with other tasks.
7. Record subagent IDs in `/home/claude/.reteia/cowork/state.json`.
8. Specialists use Ollama first for text tasks; fall back to the main assistant after **2 failed attempts**.
9. Integrate results and run focused verification (`bunx tsc --noEmit`) during implementation.
10. Run full QA and update docs **after** the implementation stream finishes.
11. If a subagent stalls, resume with `Agent(resume="<agent_id>", prompt="continue")`.
12. No GoDaddy deploy without explicit user confirmation.
13. Respect RAM limits: default max 2 coder + 1 explore; with 8 GB+ up to 5 coder agents.
14. **Context checkpoint at 70%:** when the conversation reaches ~70% context usage, pause parallel agents, update memory/skills with the latest state, then compact/summarize before resuming.

## Verification commands

```bash
cd /home/claude/comway-FINAL/panel
bun run build
bunx tsc --noEmit
bun test
bun run scripts/e2e-test.ts
```

## Lessons learned (2026-08-11)

1. **Anti-collision contracts are mandatory.** When multiple agents run in parallel, define upfront:
   - Allowed table names per agent.
   - Files each agent can edit (avoid `src/index.ts`, `src/views.ts`, `src/help.ts`, `docs/guides/INDEX.md` unless assigned).
   - New view/route files must be `src/<feature>-views.ts` / `src/<feature>-routes.ts`.
   - Migration blocks must be appended at the end with an agent comment.
2. **Never use `mock.module('./db', ...)` in tests.** It replaces the module globally and breaks all subsequent tests. Use real DB helpers (`createEmailConfig`, `createWordPressSite`, etc.) and mock only `globalThis.fetch` or specific external calls.
3. **Isolate `globalThis.fetch` mocks.** Always restore in `afterEach`. Prefer injecting `fetchImpl` into functions over global mocks when parallel test interference is observed.
4. **Run the full suite before declaring done.** Isolated tests may pass while the full suite fails due to shared state.
5. **RAM guidance:** with 16 GB + 4 cores, 4 coder agents in parallel is feasible; monitor and avoid touching shared hot files.
6. **NEVER run destructive git in a work branch (2026-10-21 incident):** an agent ran `git checkout -- src/views.ts` mid-task and destroyed ~2,250 uncommitted lines. Subagents are forbidden from `git checkout`/`git restore`/`git reset --hard`/`git stash`/`git clean` (Rule 7a in COWORK_PROTOCOL.md). Uncommitted work is only ever safe on disk; commit is a separate explicit step.

## Link to canonical guide

> This is the canonical `reteia-cowork` skill in `panel/docs/project/SKILL-reteia-cowork.md`. The original `.kimi/skills/reteia-cowork/SKILL.md` points here.
