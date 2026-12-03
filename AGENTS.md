# AGENTS.md — Reteia

Entry point for any AI agent (Kimi Code, Claude Code, or other) working on this
repository. **Read this file first.** All paths below are relative to the repo
root, so they work on any machine.

## What this repo is

- **Reteia panel** — AI social media management platform (`panel/`):
  Bun + TypeScript + Hono + SQLite + server-side HTML, plus the full
  documentation vault (`panel/docs/`, Obsidian-format).
- **Comway website** — corporate site + Reteia landing (`src/`, Astro).
- **Installers** — `panel/install.sh` (idempotent), `panel/scripts/setup-ssl.sh`.

## Immutable rules (apply to every session)

Full text: [`panel/docs/project/RULES.md`](panel/docs/project/RULES.md).
Summary, in priority order when they conflict:

1. **Token saving** — prefer scripts, local file ops and local Ollama
   (`OLLAMA_BASE_URL`, default `http://192.168.200.2:11435`) for routine text
   tasks. Reserve the main assistant for architecture, complex debugging,
   user-facing decisions and final integration. Ollama first, max 2 failed
   attempts, then fall back.
2. **Backlog before work** — every task is recorded with a status (✅ 🚧 ⏳ ❌)
   in [`panel/docs/project/BACKLOG.md`](panel/docs/project/BACKLOG.md) *before*
   starting. Exception: critical hotfix — record it right after the first
   recovery action.
3. **Docs and tests after development** — never interrupt a development
   stream to write guides or run full QA. Order: implement → test (`bun run
   build`, `bunx tsc --noEmit`, `bun run test`, e2e per
   [`panel/docs/project/SKILL-reteia-test.md`](panel/docs/project/SKILL-reteia-test.md))
   → docs/memory update.
4. **If it is not committed, it does not exist** — knowledge learned in any
   session must land in this repo (docs/memory/backlog) and be pushed. Machine
  -local paths such as `~/.reteia/` or `~/.kimi/mem/` are legacy mirrors and
   may not exist on other machines; the repo is the single source of truth.
5. **Spanish UI, English code/docs** — user-facing UI text in Spanish;
   code, comments, commits and docs in English.
6. **Everything configurable via UI** — no required CLI configuration; every
   feature ships with a wizard-style UI usable by non-technical people.

## Working conventions

- **Git flow** — `main` is stable/production. Work happens on branches
  (`feat/…`, `fix/…`); merge to `main` when verified. Always `git pull`
  (rebase) before pushing. Code and docs travel together in the same commit.
- **Cowork** — large tasks (>3 files, new features, integrations) use the
  multi-agent workflow: [`panel/docs/project/SKILL-reteia-cowork.md`](panel/docs/project/SKILL-reteia-cowork.md)
  and [`panel/docs/workflows/COWORK_PROTOCOL.md`](panel/docs/workflows/COWORK_PROTOCOL.md).
- **Data never travels** — `panel/database/*.db`, `.env`, uploads and any
  `*.db*` files are local to each installation and gitignored. Differences
  between environments live only in `.env`.
- **Commit cadence** — commit when a work chunk is complete or roughly every
  3 days; push so other installations can sync.
- **Fix everywhere, not just where it broke** — when fixing a bug OR making any
  change (feature, UX improvement, copy change), audit the same pattern across
  the whole codebase and apply it to every similar place, not only the one
  that surfaced. Expect corrections to be larger than the reported spot —
  that upfront sweep is what prevents re-fixing the same thing elsewhere.
  Verify the pattern class is fully gone before closing the task.

## Orientation (read in this order)

1. [`panel/docs/project/MEMORY.md`](panel/docs/project/MEMORY.md) — current state.
2. [`panel/docs/project/BACKLOG.md`](panel/docs/project/BACKLOG.md) — what to do next.
3. [`panel/docs/INDEX.md`](panel/docs/INDEX.md) — documentation vault map.
4. [`ONBOARDING.md`](ONBOARDING.md) — first install on a fresh machine.
5. Skill canonical guides: [`panel/docs/project/SKILL-reteia-project.md`](panel/docs/project/SKILL-reteia-project.md)
   (master context) + the rest in [`panel/docs/project/`](panel/docs/project/).

## Default URLs

- Local dev: `http://localhost:4322` (`bun run dev` in `panel/`)
- Production install: `https://<your-domain>` via nginx + Let's Encrypt
