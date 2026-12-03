> [!INFO]
> This original Kimi skill now points to the canonical guide in `panel/docs/project/`. The canonical version is the source of truth; update it first, then keep this pointer in sync.

# Reteia Auto-Dev Skill

## Purpose

Auto-load Reteia project context and start development when the user triggers a build/implementation request.

## When to use

Activate on triggers like "ahora desarrolla", "desarrollá", "empezá a desarrollar", "implementá", "codeá", "hacelo", "now develop", "start development", "implement this".

## How to use

1. Read the canonical guide: `panel/docs/project/SKILL-reteia-auto-dev.md`.
2. Read `../../panel/docs/project/RULES.md`.
3. Read `../../panel/docs/project/BACKLOG.md`.
4. Read `../../panel/docs/project/STATE.md` for the latest session state.
5. Follow the fast path and constraints in the canonical guide.

## Standing law (ley vigente)

- **UX/UI law:** every user-facing change MUST apply `../../panel/docs/project/SKILL-design-system.md` (🧑‍🤝‍🧑 amigable para no técnicos, WCAG AA, tokens, human microcopy).
- **Docs law:** every development MUST finish with docs updated per `../../panel/docs/project/SKILL-reteia-docs.md`.
- Both are mandatory on every development task, no exceptions.
- **Modular system (2026-09-04):** every new feature MUST join the on/off module system — `MODULE_GROUPS` in `src/modules.ts`, `PATH_FEATURE_MAP` in `src/features.ts`, `hasFeatureSync` guards in schedulers, conditional menu item, friendly 403, guide + tests. Overrides only turn features OFF, never ON beyond the license tier. Core modules are untouchable. See `../../panel/docs/project/SKILL-reteia-auto-dev.md` §"Standing architecture".

## Link to canonical guide

**Canonical guide:** `../../panel/docs/project/SKILL-reteia-auto-dev.md`
