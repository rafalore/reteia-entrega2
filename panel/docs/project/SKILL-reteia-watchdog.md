---
title: Reteia Watchdog Skill
name: reteia-watchdog
description: State persistence and runtime monitoring for long-running Reteia development sessions.
version: 1.0.0
audience: internal
tags: [project, skill, reteia, watchdog]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical guide for `reteia-watchdog`. See [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md) for the full skill/memory map.

# Reteia Watchdog Skill

State persistence and runtime monitoring for long-running Reteia development sessions.

## Purpose

Survive rate limits, crashes, session closures and production incidents without losing progress or leaving the panel down.

## When to use

Use in long-running sessions, when resuming after an interruption/rate limit, or when monitoring production panel health.

## Runtime watchdogs (production)

These are systemd user services, not files:

- `comway-panel.service` — main Bun panel. Restart with `systemctl --user restart comway-panel.service`.
- `comway-watchdog.service` — health watchdog hitting `http://localhost:4322/health`. Config in `/home/claude/.config/systemd/user/comway-watchdog.service`.
  - Uses `WATCHDOG_HEALTH_URL=http://localhost:4322/health` and `WATCHDOG_PANEL_SERVICE_NAME=comway-panel`.
  - Restarts the panel on real failures; enters cooldown on rate limits / quota errors.
- `backlog-watchdog` cron — runs every 5 minutes (`crontab -l`):
  - `bun run scripts/backlog-watchdog.ts`
  - Writes `/home/claude/comway-FINAL/panel/database/ops/backlog-watchdog.json`.
  - Tracks pending backlog items, panel service state and health.

Always reload systemd after editing a service file:
```bash
systemctl --user daemon-reload
systemctl --user restart comway-watchdog.service
```

## State files (development)

- `/home/claude/.reteia/watchdog/state.json` — create as `{"checkpoints":[],"pending":[],"rate_limited":false}` if missing
- `/home/claude/.reteia/cowork/state.json` — create as `{"agents":[]}` if missing
- `/home/claude/.reteia/backlog.md`

## What the watchdog does

1. Saves checkpoints of completed work.
2. Tracks pending tasks and subagent IDs.
3. On resume, reads state and continues from last pending task.
4. Retries automatically every 10 minutes when rate-limited.
5. Monitors production panel health and backlog progress via cron.

## How to use

```bash
# Check current state
cat /home/claude/.reteia/watchdog/state.json
cat /home/claude/.reteia/cowork/state.json
cat /home/claude/comway-FINAL/panel/database/ops/backlog-watchdog.json

# Check services
systemctl --user status comway-panel.service comway-watchdog.service
```

## Rules

1. Before a long task, read the state files and the backlog watchdog report.
2. After completing a subtask, update the state with checkpoint info.
3. When dispatching a background agent, record its ID in `cowork/state.json`.
4. On resume, skip completed checkpoints and continue from first pending task.
5. If a subagent stalls (>15 min without progress), try `Agent(resume="<agent_id>", prompt="continue")`.
6. Idempotency: before re-executing, verify files already reflect the expected change and tests pass.

## Rate limit recovery

1. Save checkpoint immediately.
2. Record `rate_limited` status.
3. Schedule retry in 10 minutes with `CronCreate` if needed.
4. On retry, verify API response and resume.
5. Offload documentation and translation tasks to local Ollama when possible to preserve API quota.

## Stalled subagent recovery

1. Try `Agent(resume="<agent_id>", prompt="continue")`.
2. If resume fails, inspect its output with `TaskOutput`.
3. If still stuck, re-dispatch the task to a new agent with clearer instructions.

## Resource management

To prevent session crashes from memory exhaustion:

1. On the 16 GB webdev LXC, limit concurrent heavy coder agents to **4-5 max**.
2. Prefer focused parallel agents over one giant agent.
3. Instruct background agents to save checkpoints frequently and release memory.
4. If multiple agents are lost simultaneously, resume them one by one, not all at once.
5. Monitor system with `free -h` before launching heavy parallel work.
6. Keep agent prompts focused; avoid giving an agent the entire codebase context unless necessary.
7. When the user asks for "100% backlog", first classify pending items into: (a) can close now, (b) needs credentials, (c) needs user decision, (d) belongs to SgChat. Do not promise to bypass external APIs or legal steps.
8. **Context checkpoint at 70%:** when the conversation reaches ~70% context usage, save a watchdog checkpoint, update `panel/MEMORY.md` and skills, then compact/summarize before continuing.

## Link to canonical guide

> This is the canonical `reteia-watchdog` skill in `panel/docs/project/SKILL-reteia-watchdog.md`. The original `.kimi/skills/reteia-watchdog/SKILL.md` points here.
