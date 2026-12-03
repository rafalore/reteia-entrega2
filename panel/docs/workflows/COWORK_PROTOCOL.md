---
title: Reteia Cowork Protocol
description: Distribute large tasks across specialized background agents, let them work in parallel, then integrate their outputs, run the full test suite and report to the…
audience: developer
tags: [workflows, cowork, protocol, reteia]
last_verified: 2026-09-04
status: draft
---
# Reteia Cowork Protocol

> How to run multi-agent development for the Reteia panel without losing context, duplicating work or breaking the build.
> Internal working language: English. User-facing docs: Spanish.

---

## 1. Purpose

Distribute large tasks across specialized background agents, let them work in parallel, then integrate their outputs, run the full test suite and report to the user.

## 2. When to use cowork

Use cowork for any non-trivial task:
- New feature (>3 files or >30 min of work)
- Integration with external APIs
- Research-heavy task
- Bug that touches multiple layers
- Refactor that changes interfaces

Do **not** use cowork for:
- Single-line fixes
- Typo corrections
- Reading a file and answering a question
- Tasks that require only one tool call

## 3. Agent team

| Role | Type | Responsibility |
|---|---|---|
| Lead | parent coder (you) | Define task, dispatch agents, integrate, test, report |
| SOTA researcher | explore or coder | APIs, competitors, best practices, official URLs |
| Designer | plan or coder | DB schema, API contract, UI wireframe |
| Backend | coder | DB, routes, business logic, connectors |
| Frontend | coder | Views, forms, menu, CSS, client-side HTML |
| AI/ML | coder | Prompts, suggestions, predictions, optimization |
| Infra | coder | Rate limits, queues, cron, monitoring |
| QA / Docs | coder | Tests, docs, memory update, final verification |

## 4. Standard workflow

```
1. Lead reads backlog/memory/SOTA and defines the task in a workflow file.
2. Lead dispatches SOTA researcher + Designer in parallel (background).
3. When research+design are ready, Lead dispatches Backend + Frontend + AI/ML + Infra in parallel.
4. Lead monitors with TaskList; if an agent stalls or fails, resume it.
5. When all code agents finish, Lead dispatches QA/Docs.
6. Lead integrates results, runs build/tests/e2e, fixes conflicts.
7. Lead updates BACKLOG.md, MEMORY.md, skills and state.json.
8. Lead reports to user with what was done, test results and next steps.
```

## 5. Golden rules

1. **Investigate SOTA before coding.** Read `docs/SOTA_RESEARCH.md` or dispatch a researcher.
2. **Write a workflow file first.** Save it to `docs/workflows/<feature>-workflow.md`.
3. **Use background agents.** `Agent(run_in_background=true)` for parallel work.
4. **Do not poll.** Continue with other tasks; completions arrive via notifications.
5. **Record state.** Save agent IDs to `/home/claude/.reteia/cowork/state.json`.
6. **No deploy without explicit user confirmation.** This is a hard rule.
7. **No git mutations without explicit user confirmation.**
7a. **NEVER run destructive git ops in a dirty tree.** `git checkout -- <file>`, `git restore`, `git reset --hard`, `git stash` and `git clean` are PROHIBITED for agents unless the lead explicitly ordered it AND verified first with `git stash list`, `git diff <file> | wc -l` and `git log --oneline -1 -- <file>` that no uncommitted third-party work exists on that path. The panel tree is almost always dirty with uncommitted work from other agents/sessions; reverting "one file" can destroy thousands of lines that exist nowhere else (incident 2026-10-21: an agent ran `git checkout -- src/views.ts` and destroyed ~2.250 lines, recovered only partially from `dist/index.js`). If an agent believes a file needs reverting, it must STOP and report to the lead instead.
8. **Agents must read before editing.** Every agent prompt must list the files to read first.
9. **Agents must run tests.** Each agent should run at least `bunx tsc --noEmit` and the tests for the files it touched.
10. **Agents must save a summary.** Each agent writes a summary file to `/home/claude/.reteia/cowork/<agent>-summary.md`.
11. **Keep agents scoped.** Do not let two agents edit the same function at the same time. Split by file or by layer.
12. **Respect RAM limits.** Default: max 2 coder + 1 explore in parallel. With 8 GB+ RAM, up to 5 coder agents is safe. Monitor with `free -h` and `uptime`.

## 6. Agent prompt template

```
You are a <role> developer for the Reteia panel at /home/claude/comway-FINAL/panel/.

Read FIRST (do not edit until read):
- /home/claude/comway-FINAL/panel/docs/workflows/<workflow>.md
- <list of relevant files>

Task: <clear description>

What to implement:
1. ...
2. ...

Do NOT:
- Do not deploy to GoDaddy.
- Do not modify unrelated code.
- Do not hardcode secrets.

Acceptance:
- bunx tsc --noEmit passes.
- bun run build passes.
- <specific tests> pass.

Save your final summary to /home/claude/.reteia/cowork/<agent>-summary.md and report changed files.
```

## 7. Resuming failed agents

When an agent fails or is killed:
1. Read the failure notification.
2. Fix any infrastructure issue (RAM, quota, DB migration) first.
3. Call `Agent(resume="<agent_id>", prompt="Pick up where you left off...")`.
4. Do **not** pass `subagent_type` when resuming.
5. Update `state.json` with the new task ID after resume.

## 8. Integration checklist

After all agents finish:
- [ ] `bunx tsc --noEmit` passes.
- [ ] `bun run build` passes.
- [ ] `bun test` passes (or only pre-existing failures remain).
- [ ] `bun run scripts/e2e-test.ts` passes.
- [ ] Panel service restarts cleanly.
- [ ] No duplicate functions, exports or routes.
- [ ] No leftover `.bak` files.
- [ ] No conflicting table/column names between `src/db.ts` runtime schema and `scripts/migrate.ts`.
- [ ] No duplicate routes between `src/index.ts` and mounted routers (e.g. `/admin/ads/*`).
- [ ] BACKLOG.md updated.
- [ ] MEMORY.md updated.
- [ ] Skills updated if conventions changed.
- [ ] User-facing docs updated (`docs/guides/`).

## 9. State file format

`/home/claude/.reteia/cowork/state.json`:
```json
{
  "workflow": "feature-name",
  "workflow_file": "docs/workflows/feature-name-workflow.md",
  "started_at": "ISO date",
  "resumed_at": "ISO date",
  "agents": {
    "agent-role-name": {
      "agent_id": "agent-XXX",
      "task_id": "agent-YYYYYYYY",
      "role": "backend",
      "scope": "one-line description",
      "status": "running|completed|failed"
    }
  }
}
```

## 10. Example: Ads SOTA implementation

See `docs/workflows/sota-ads-full-implementation.md` and `/home/claude/.reteia/cowork/state.json` for a live example.

Agents used:
- `ads-backend-1` → Meta + LinkedIn Ads
- `ads-backend-2` → X + TikTok + Pinterest Ads
- `ads-frontend` → onboarding wizard + boost post + dashboard
- `ads-ai` → AI suggestions + A/B testing + auto-optimization
- `ads-infra` → rate limiter + async job queue
- `ads-qa` → final tests + docs (run after all code agents)

## 11. Lessons learned from `sota-ads-full-implementation`

- **Scope overlap is inevitable on shared files.** `src/ads-connectors.ts`, `src/ads-routes.ts`, `src/ads.test.ts`, `src/db.ts`, `src/index.ts` and `src/views.ts` were touched by multiple agents. The QA step must read all agent summaries and diff the shared files to catch merge conflicts or duplicated logic.
- **Delete `.bak` files immediately.** Agents left `src/ads-routes.ts.bak` and `src/ads.test.ts.bak`; the QA agent removed them before build.
- **DB schema consistency matters.** The AI agent added A/B columns via `ALTER TABLE` in both `src/db.ts` and `scripts/migrate.ts`; verify both places and check `CHECK` constraints / `REFERENCES` compatibility with SQLite `ALTER TABLE` limitations.
- **Route collisions are silent.** Multiple agents added routes under `/admin/ads/*`; the final router (`adsRoutes`) is mounted once in `src/index.ts`, so collisions must be checked with `grep` rather than relying on Hono runtime errors.
- **Pre-existing test failures must be documented.** `src/integration.test.ts` requires a running server; do not treat them as regressions, but do document them in the QA report and BACKLOG.md.
- **Rate-limiter tests are slow by design.** Tests that simulate 429 retries can add seconds; the full suite still passes within Bun's default timeout.
- **Destructive git ops on shared files are catastrophic (2026-10-21).** An agent ran `git checkout -- src/views.ts` in a dirty tree and destroyed ~2.250 lines of uncommitted work from other sessions. Recovery cost a full extra agent run (partial extraction from `dist/index.js` + re-implementation against tests). See golden rule 7a: agents never revert files; they report to the lead. `dist/index.js` is a useful recovery source (non-minified, `// src/*.ts` markers) but only for code older than its build timestamp.

## 12. Communication with user

- Tell the user which agents are running and their scopes.
- Report when agents complete.
- Report test results after integration.
- Flag blockers immediately (RAM, quotas, missing credentials).
- Never claim something is done until tests pass.
