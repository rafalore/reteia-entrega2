> [!INFO]
> This original Kimi skill now points to the canonical guide in `panel/docs/project/`. The canonical version is the source of truth; update it first, then keep this pointer in sync.

# Reteia Test Skill

## Purpose

Ensure every change to Reteia is verified through multiple test layers before integration.

## When to use

Use before integrating any code change, when adding a feature, after bug fixes, and before declaring a task complete.

## How to use

1. Read the canonical guide: `panel/docs/project/SKILL-reteia-test.md`.
2. Write unit/integration tests alongside code changes.
3. Run `bun run build`, `bunx tsc --noEmit`, `bun test` and `bun run scripts/e2e-test.ts`.
4. If a test fails, fix the root cause; do not disable the test. Add regression tests for bug fixes.

## Link to canonical guide

**Canonical guide:** `../../panel/docs/project/SKILL-reteia-test.md`

**Related canonical docs:**
- `../../panel/docs/project/SKILLS_AND_MEMORY.md`
- `../../panel/docs/project/MEMORY.md`
- `../../panel/docs/project/BACKLOG.md`
