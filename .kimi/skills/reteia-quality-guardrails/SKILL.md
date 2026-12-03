> [!INFO]
> This original Kimi skill now points to the canonical guide in `panel/docs/project/`. The canonical version is the source of truth; update it first, then keep this pointer in sync.

# Reteia Quality Guardrails Skill

## Purpose

Document the architecture, APIs and conventions of the quality guardrails system for AI-generated content in the Reteia panel.

## When to use

Use when adding, modifying or removing a quality option, changing how guardrails are injected into system prompts, updating the prompt-editor UI, or maintaining the `phrases_to_avoid` table and heuristic scanner.

## How to use

1. Read the canonical guide: `panel/docs/project/SKILL-reteia-quality-guardrails.md`.
2. Read the user guide: `panel/docs/quality-guardrails.md`.
3. Read the source module: `panel/src/quality-guardrails.ts`.
4. Run tests with `bun test src/quality-guardrails.test.ts` and verify the build with `bun run build`.

## Link to canonical guide

**Canonical guide:** `../../panel/docs/project/SKILL-reteia-quality-guardrails.md`

**Related canonical docs:**
- `../../panel/docs/quality-guardrails.md`
- `../../panel/docs/project/SKILLS_AND_MEMORY.md`
- `../../panel/docs/project/MEMORY.md`
- `../../panel/docs/project/CHANGELOG.md`
