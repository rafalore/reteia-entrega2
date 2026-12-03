# Cowork Plan — Non-border backlog sprint

## Objective
Implement the remaining non-frontera backlog items in a single unified phase:
1. Telegram connector (Bot API publishing + inbox)
2. Reddit connector (app + API publishing + inbox)
3. Twitch connector (EventSub + Clip API publishing + inbox)
4. Real-time co-editing (expand collision locks to shared cursor/field sync)
5. Video tutorials system (guided tours + recorded walkthrough player)
6. Native mobile wrapper (Capacitor config + plugins)

## Rules (immutable)
- UI text in Spanish; code, comments, docs in English.
- Everything configurable via UI with wizard + docs.
- Do not touch functions belonging to SgChat (WhatsApp stays out).
- Token saving: prefer Ollama/scripts; fall back to main assistant after 2 failures.
- Tests/docs after implementation finishes.

## Anti-collision contracts

### Allowed tables per agent
| Agent | Tables they may create/modify |
|---|---|
| telegram | `telegram_accounts`, `telegram_inbox_items` (reuse `social_inbox_items` with channel='telegram' if possible) |
| reddit | `reddit_accounts`, `reddit_inbox_items` (reuse `social_inbox_items` with channel='reddit' if possible) |
| twitch | `twitch_accounts`, `twitch_inbox_items` (reuse `social_inbox_items` with channel='twitch' if possible) |
| co-editing | `draft_edit_locks`, `collision_locks`, `draft_cursor_positions`, `draft_field_edits` |
| tutorials | `video_tutorials`, `tutorial_progress` |
| capacitor | none (config + native bridge files only) |

### Shared hot files — NO direct edits unless assigned
- `src/index.ts` — Lead integrates routes at the end.
- `src/views.ts` — Lead integrates menu/pages at the end.
- `src/help.ts` — Docs agent updates at the end.
- `src/features.ts` — Lead registers new PATH_FEATURE_MAP entries at the end.
- `docs/guides/INDEX.md` — Docs agent updates at the end.

### Required new files (each agent owns their prefix)
- `src/telegram.ts`, `src/telegram-routes.ts`, `src/telegram-views.ts`, `src/wizards/telegram.ts`, `src/telegram.test.ts`, `docs/guides/TELEGRAM.md`
- `src/reddit.ts`, `src/reddit-routes.ts`, `src/reddit-views.ts`, `src/wizards/reddit.ts`, `src/reddit.test.ts`, `docs/guides/REDDIT.md`
- `src/twitch.ts`, `src/twitch-routes.ts`, `src/twitch-views.ts`, `src/wizards/twitch.ts`, `src/twitch.test.ts`, `docs/guides/TWITCH.md`
- `src/coediting.ts`, `src/coediting-routes.ts`, `src/coediting-views.ts` (or extend `collision.ts`), `src/coediting.test.ts`, `docs/guides/COEDITING.md`
- `src/tutorials.ts`, `src/tutorials-routes.ts`, `src/tutorials-views.ts`, `src/wizards/tutorials.ts`, `src/tutorials.test.ts`, `docs/guides/VIDEO_TUTORIALS.md`
- `capacitor.config.ts`, `android/` and `ios/` placeholders, `src/native-bridge.ts`, `docs/guides/CAPACITOR.md`

## Patterns to follow
- Social connectors: copy the Mastodon/Bluesky pattern in `src/db.ts` (account CRUD), add routes in `src/<network>-routes.ts`, add wizard in `src/wizards/<network>.ts`, add views in `src/<network>-views.ts`.
- Publishing flow: implement `publishTo<Network>` returning `{ success, postUrl?, externalId?, error? }` and register in the composer/deploy selector.
- Inbox flow: insert into `social_inbox_items` with `channel=<network>`; replies via network-specific API.
- Co-editing: extend existing `collision_locks` SSE stream (`/admin/api/collision/stream`) to also emit cursor positions and field edits. Add `draft_cursor_positions` table and `draft_field_edits` table.
- Tutorials: store tutorial metadata in `video_tutorials`, track progress per user in `tutorial_progress`, render a player UI and checklist in the help center.
- Capacitor: add `@capacitor/core`, `@capacitor/android`, `@capacitor/ios`, `capacitor.config.ts`, and a build script that copies `dist/` to `www/`. Add native plugin stubs only where web API is insufficient.

## Integration checkpoints
1. Each agent reports completion and files changed.
2. Lead resolves conflicts in `src/index.ts`, `src/views.ts`, `src/features.ts`.
3. Lead runs `bunx tsc --noEmit` and fixes type errors.
4. Lead runs `bun test` for new/updated test files.
5. Docs agent updates `BACKLOG-reteia.md`, `MEMORY.md`, skills.

## Success criteria
- `bunx tsc --noEmit` clean.
- New test files pass.
- Telegram/Reddit/Twitch account UI, wizard, and publish flow exist (live API calls mocked in tests).
- Co-editing shows shared cursor and field sync in the composer.
- Video tutorials page lists tutorials and tracks progress.
- Capacitor wrapper builds without errors.
