> [!INFO]
> This original Kimi skill now points to the canonical guide in `panel/docs/project/`. The canonical version is the source of truth; update it first, then keep this pointer in sync.

# Reteia Watchdog Skill

## Purpose

Survive rate limits, crashes, session closures and production incidents without losing progress or leaving the panel down.

## When to use

Use in long-running sessions, when resuming after an interruption/rate limit, or when monitoring production panel health.

## How to use

1. Read the canonical guide: `panel/docs/project/SKILL-reteia-watchdog.md`.
2. Check state files (`~/.reteia/watchdog/state.json`, `~/.reteia/cowork/state.json`) before a long task.
3. Update checkpoints after completing subtasks and record background agent IDs.
4. On resume, skip completed checkpoints and continue from the first pending task.

## Link to canonical guide

**Canonical guide:** `../../panel/docs/project/SKILL-reteia-watchdog.md`

**Related canonical docs:**
- `../../panel/docs/project/SKILLS_AND_MEMORY.md`
- `../../panel/docs/project/MEMORY.md`
- `../../panel/docs/project/BACKLOG.md`
