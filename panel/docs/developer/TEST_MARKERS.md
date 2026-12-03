---
title: Incremental Hash Marking — test convention (CW-102)
description: Sector-based incremental test skipping adapted from the SgChat convention. Same semantics as SgChat's INCREMENTAL HASH MARKING for twin parity.
audience: developer
tags: [developer, testing, cw-102, hash-marking]
last_verified: 2026-09-17
status: active
---

# Incremental Hash Marking (CW-102)

Convention adopted from SgChat ("INCREMENTAL HASH MARKING") and adapted to
this repo's Bun test stack. The semantics are intentionally identical to
SgChat's so both repos behave the same under the cross-review:

> sha256 per sector (`test-markers/<sector>.json`).
> hash match + last run green = **FRESH** (skip).
> hash mismatch / no marker = **STALE** (retest sector).
> core cross-cutting change = retest **ALL**.
> Never re-test unchanged code.

## Why

The suite is ~1750 tests across 159 files. Most commits touch one or two
modules; re-running everything every time wastes minutes per iteration. The
markers record "last green per sector" so a run only executes the sectors
whose code actually changed.

## Sector map

`scripts/test-sectors.ts` defines the sectors. Each sector owns:

- `tests` — root-level test files (`src/<name>.test.ts`), and
- `sourcePrefixes` — root-level source modules (`src/<name>.ts`), plus
- `sourceDirs` — sub-directories (`src/agents/`, `src/knowledge/`, …).

Current sectors: `core` (auth, tenants, security, RBAC, licensing, editing
collisions, shell), `llm`, `agents`, `agentic` (CW-156 agentic LLM attack
defenses: src/agentic + memory poisoning + error sanitization), `social`
(networks, inbox, campaigns), `social-intel`, `knowledge`, `mcp`, `wizards`,
`billing`, `reports`, `gauntlet`, `seo`, `connectors`, `routes`,
`repurposing`, `ads`, `media`, `deploy`, plus the implicit `misc` bucket.

Rules:

1. **Every `src/**/*.test.ts` must belong to exactly one sector.** The unit
   test `src/test-state.test.ts` enforces this — if you add a test file,
   add it to the sector map in the same commit or the suite fails.
2. Files nobody claims (e.g. orphaned sources) land in `misc`. A `misc`
   change retests nothing but is still hashed; `status` prints the unclaimed
   list as a warning so the map can be tightened.
3. `scripts/record-tutorials-lib.test.ts` is outside `bun test` root
   (`./src`) and is not part of the marker system.

## Core cross-cutting files

`CORE_CROSS_CUTTING` in `scripts/test-sectors.ts`: `src/db.ts`,
`src/index.ts`, `src/auth.ts`, `src/config.ts`, `src/logger.ts`,
`src/llm.ts`, `src/tenant.ts`, `src/tenants.ts`, `src/security.ts`,
`src/views.ts`, `test-setup.ts`, `scripts/migrate.ts`, `bunfig.toml`,
`package.json`, `tsconfig.json`. Any change to these invalidates **every**
sector (retest ALL) because everything depends on them.

## Commands

```bash
bun run test:state          # FRESH/STALE report per sector
bun run test:marked         # run only STALE sectors; update markers on green
bun run test:marked:all     # force full suite + update markers
bun run scripts/test-state.ts list    # sector summary + unclaimed warnings
bun run scripts/test-state.ts update  # write markers without running (rarely needed)
```

The wrapper (`scripts/run-tests-marked.ts`) runs `migrate` into the test DB,
then `bun test <stale test files>`, then writes markers **only if green**. A
red run leaves markers untouched so the next run retries the same sectors.

## Markers are committed

`test-markers/<sector>.json` + `test-markers/_core.json` are checked in.
They are shared "last green" state — that is what makes the skip decision
reproducible across machines and agents. This is the opposite of
`docs/chat-feedback.json`, which must **never** be committed.

When `test:marked` runs green, commit the updated markers together with the
code. A marker that says FRESH while the code changed is a bug in the sector
map (or someone edited code without running tests) — the unit tests cover
the resolution logic to catch map errors early.

## Edge cases

- A STALE sector with no test files (e.g. `misc` with only sources) refreshes
  its marker without running anything.
- First run on a fresh clone: no markers → everything STALE → full suite.
- `MARKERS_DIR` env overrides the markers location (used by the unit tests
  against a synthetic repo).
