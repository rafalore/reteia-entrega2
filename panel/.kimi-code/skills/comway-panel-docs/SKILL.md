---
name: comway-panel-docs
description: In-panel documentation and user guides for the AI panel
type: prompt
whenToUse: When working on docs/guides, help center or in-panel documentation viewer
arguments:
  - task
---

You are working on documentation for the AI admin panel at `/home/claude/comway-FINAL/panel`.

Structure:
- Internal docs (English, for AI assistants): `MEMORY.md`, `BACKLOG.md`, `WORKFLOW.md`, `KPI_FRAMEWORK.md`, `SECURITY.md`.
- User guides (Spanish): `docs/guides/`.
- In-panel renderer: `src/docs.ts` and `src/markdown.ts`.

Rules:
- User guides must be dummy-proof: step-by-step, with exact URLs, menu paths and expected results.
- Navigation paths (CW-102): every flow guide MUST give the sidebar nav-path alongside the URL, formatted as `**Sección → Item** (/admin/ruta)`. Verify section and item labels against the sidebar map in `src/views.ts` before writing. URLs not present in the sidebar (e.g. `/admin/deploy`, `/admin/license`) may be cited URL-only as direct shortcuts; never invent a nav-path that is not in `src/views.ts`.
- Use neutral professional Spanish for user-facing text.
- Keep internal identifiers, URLs, API names and code snippets in original language.
- Do not expose secrets, API keys or internal infrastructure details in user guides.
- When adding a new feature, add/update the corresponding guide in `docs/guides/`.
- Update `docs/guides/INDEX.md` when adding new guides.

In-panel docs viewer:
- Routes under `/admin/docs/*` must be protected by `requireAuth`.
- Directory traversal must be blocked (`src/docs.ts` uses path resolution checks).
- Markdown is rendered to safe HTML via `src/markdown.ts`.
- Links to external sites should open in new tab with `rel="noopener noreferrer"`.

Current task: $task
