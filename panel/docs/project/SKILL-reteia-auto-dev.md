---
title: Reteia Auto-Dev Skill
name: reteia-auto-dev
description: Auto-load Reteia project context and start development when the user triggers a build/implementation request. Prevents lost state and duplicated work by…
version: 1.0.0
audience: internal
tags: [project, skill, reteia, auto, dev]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical skill for the "ahora desarrolla" trigger. Automatic entry point that loads rules, backlog and state before writing code.

# Reteia Auto-Dev Skill

## Purpose

Auto-load Reteia project context and start development when the user triggers a build/implementation request. Prevents lost state and duplicated work by reading rules, backlog and memory before any code change.

## When to use

Activate when the user says any of these triggers (or close variants in Spanish/English):

- "ahora desarrolla"
- "desarrollá"
- "empezá a desarrollar"
- "implementá"
- "codeá"
- "hacelo"
- "now develop"
- "start development"
- "implement this"

Also activate after a context compaction/resume when the user asks to continue building a feature.

## How to use — fast path

Before writing or changing any code, load the minimum context needed and expand only when necessary:

1. **Always read the immutable rules (short)**
   - `/home/claude/comway-FINAL/panel/docs/project/RULES.md`

2. **Read the backlog entry point (short index)**
   - `/home/claude/comway-FINAL/panel/docs/project/BACKLOG.md`
   - This tells you which canonical backlog (`BACKLOG-reteia.md` or `BACKLOG-panel.md`) contains the active work.

3. **Read only the relevant backlog section**
   - Skim `BACKLOG-reteia.md` or `BACKLOG-panel.md` for the specific work stream or task.
   - Do not read the full file unless the task spans multiple work streams.

4. **Read state only if resuming work**
   - If `.reteia/cowork/state.json` exists, read it.
   - If `.reteia/cowork/plan.md` exists and the task is non-trivial, read it.
   - Read recent progress files in `.reteia/cowork/progress/` only when resuming a multi-agent session.

5. **Read memory/project skill only when needed**
   - `MEMORY.md` / `MEMORY-reteia-project.md`: read when the task touches architecture, new integrations, security or deployment.
   - `SKILL-reteia-project.md`: read when onboarding a new major task or when the canonical skill may have changed.

6. **Record the task in the backlog if missing**
   - Add or update the item in the canonical backlog with status 🚧 before coding.

7. **Choose execution mode**
   - If the task is non-trivial (>3 files, >30 min, new feature, integration, research), switch to the `reteia-cowork` workflow.
   - Otherwise, implement directly.

8. **Apply token-saving rule**
   - Use Ollama first for summaries, drafts, pattern checks and simple text work.
   - Fall back to the main assistant after 2 failed attempts.

9. **Develop with the UX/UI and docs law applied — MANDATORY (ley, no opcional)**
   - **Toda** funcionalidad con superficie de usuario (página, formulario, email, toast, error, wizard, widget) DEBE aplicar las reglas de `SKILL-design-system.md` (principio rector 🧑‍🤝‍🧑 amigable para no técnicos, WCAG AA, tokens, microcopy humano, empty states educativos, confirmación en acciones destructivas). Sin excepciones.
   - **Todo** desarrollo DEBE dejar su documentación al día según `SKILL-reteia-docs.md` (probar antes de documentar, ES/tuteo, callouts, guías en `panel/docs/guides/`).
   - Si una tarea "no tiene UI", igual aplica la ley de docs. Si tiene UI, aplican ambas leyes.
   - Implement the feature/fix.
   - Run `bunx tsc --noEmit` during implementation.
   - After implementation finishes, run `bun run build`, `bun test` and `bun run scripts/e2e-test.ts`.

10. **Update docs and backlog after development**
    - Mark the backlog item as ✅.
    - Update `CHANGELOG.md` if the change is significant.
    - Update relevant guides in `panel/docs/guides/` and developer docs if needed.

## Standing architecture — Sistema modular on/off (2026-09-04)

Toda funcionalidad nueva debe integrarse al sistema modular (F1–F5, branch `feature/design-system-overhaul`):

- **Regla de oro:** "puedo tener el total y usar lo básico". Los presets son punto de partida; un override local SOLO puede apagar (`enabled=0`), nunca abrir features que la licencia no incluya.
- **Núcleo intocable:** los `CORE_MODULES` (8) nunca se apagan: posts/composer, calendario, conexiones de redes, conocimiento base, analíticas básicas, usuarios, panel, wizard de módulos.
- **Para agregar una feature nueva:** sumarla a `MODULE_GROUPS` en `src/modules.ts`, mapear sus rutas en `PATH_FEATURE_MAP` (`src/features.ts`) para el gate y agregar guards `hasFeatureSync('<feature>')` en sus schedulers/jobs (`src/index.ts`, skip silencioso).
- **Resolución de features:** `feature_overrides` (DB) → tier de licencia → default. Overrides vacíos = comportamiento legacy.
- **Superficies obligatorias de toda feature:** item de menú condicionado por `menuFeatureAllowed`, 403 HTML amigable si se accede por URL directa, guía en `panel/docs/guides/`, tests.
- **Entry points del sistema:** `/admin/modules` (ABM + presets), wizard `modules` (onboarding sugiere preset por tamaño/objetivo), widget embebible (`/embed.js`, config en `app_settings`), conectores de conocimiento (`/admin/knowledge/connectors`: website/pdf/docx/qa/social/text/database/gdrive/mcp).
- Detalle completo: [`BACKLOG-panel.md`](./BACKLOG-panel.md) §"Recently done (2026-09-04)".

## Constraints

- Do not start coding before reading `RULES.md`.
- Do not ship any user-facing change without applying `SKILL-design-system.md` (UX/UI law).
- Do not consider any development finished without docs updated per `SKILL-reteia-docs.md` (docs law).
- Do not skip backlog recording for normal tasks.
- Do not run full QA or write docs until the implementation stream finishes.
- No GoDaddy deploy or git mutations without explicit user confirmation.

## Link to canonical rules

- `/home/claude/comway-FINAL/panel/docs/project/RULES.md`
