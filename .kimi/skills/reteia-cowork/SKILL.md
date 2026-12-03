> [!INFO]
> This original Kimi skill now points to the canonical guide in `panel/docs/project/`. The canonical version is the source of truth; update it first, then keep this pointer in sync.

# Reteia Cowork Skill

## Purpose

Define the multi-agent development workflow for Reteia: distribute large tasks across specialized agents running in parallel, then integrate results.

## When to use

Use for any non-trivial task: >3 files, >30 min of work, new feature, integration, or research-heavy task.

## How to use

1. Read the canonical guide: `panel/docs/project/SKILL-reteia-cowork.md`.
2. Read the full protocol at `panel/docs/workflows/COWORK_PROTOCOL.md`.
3. Define anti-collision contracts and dispatch agents with `Agent(run_in_background=true)`.
4. Integrate results and run the full test suite before reporting.

## Link to canonical guide

**Canonical guide:** `../../panel/docs/project/SKILL-reteia-cowork.md`

**Role-agent prompt templates:** `./COWORK_TEMPLATES.md` (kept here for convenience; process-only, no shared code).

**Related canonical docs:**
- `../../panel/docs/project/COWORK_PLANS.md`
- `../../panel/docs/project/SKILLS_AND_MEMORY.md`
