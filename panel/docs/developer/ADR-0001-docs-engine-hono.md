---
title: ADR-0001 — Custom Hono docs engine (Starlight/Docusaurus rejected)
description: Architecture Decision Record explaining why Reteia renders its documentation vault with a custom in-app engine (src/docs.ts + src/markdown.ts) instead of adopting a static site generator.
audience: developer
tags: [developer, adr, docs, architecture]
last_verified: 2026-09-04
status: verified
---
# ADR-0001: Custom Hono docs engine (Starlight/Docusaurus rejected)

> **Status:** Accepted · **Date:** 2026-09-04 · **Deciders:** Reteia dev team

---

## Context

Reteia maintains its documentation as an Obsidian-format vault in `panel/docs/` (user guides in Spanish, developer docs in English). The same content must be readable in three contexts:

1. **In-app help center** — authenticated users browse guides at `/admin/help` with per-user reading progress.
2. **In-app docs area** — authenticated `/admin/docs` for developer/project docs.
3. **Public site** — selected guides render without auth at `/docs` (links rewritten from `/admin/docs/` to `/docs/`).

A docs-only build pipeline (Starlight, Docusaurus, VitePress) was evaluated first, since those tools are the default answer for "markdown docs site".

Constraints that shaped the decision:

- **Single source of truth:** the vault is edited in place (Obsidian, agents, git) and must render immediately, with no build/commit step between an edit and the panel showing it.
- **Auth integration:** help pages must sit behind session auth, RBAC and the license middleware, and need per-user progress tracking (`help_progress`) stored in SQLite.
- **Runtime features:** full-text search over the vault, front-matter parsing (title, audience, tags), callout blocks (`> [!TIP]`, `> [!WARNING]`, `> [!IMPORTANT]`, `> [!INFO]`), and an AI chat over the docs (`src/docs-chat.ts`).
- **Token/time budget:** the project rule of minimizing build tooling and dependencies (see `docs/project/RULES.md`); the docs surface is server-rendered HTML like the rest of the panel.
- **Co-evolution:** docs ship in the same repo and deploy as the panel itself; a separate site would need its own versioning, hosting and sync story.

## Decision

Implement a small custom docs engine inside the panel:

- `src/docs.ts` — vault registry (categories, listing, full-text `searchDocs`), `renderDoc(filePath)` with path-traversal protection, front-matter parsing, and reading-progress helpers.
- `src/markdown.ts` — `markdownToHtml()`: markdown to sanitized server-side HTML, including the callout syntax (`> [!TIP|WARNING|IMPORTANT|INFO]`).
- Routes in `src/index.ts` — `/admin/help`, `/admin/help/*`, `/admin/docs`, `/admin/docs/*` (authenticated) and public `/docs/*` with link rewriting.
- Content stays as plain `.md` files under `panel/docs/`, linked internally with `/admin/docs/<ruta>.md` so links work both in Obsidian and in-app.

**Rejected alternatives:**

| Alternative | Why rejected |
|---|---|
| **Starlight (Astro)** | Excellent docs UX, but introduces an Astro build step and a second site to host/version. The panel already renders all its own HTML; a parallel site duplicates auth, theming and deployment. |
| **Docusaurus** | Heavier React-based toolchain with the same build/hosting duplication, plus theming friction with the panel's custom CSS/design tokens. |
| **VitePress / MkDocs** | Same class of problem: external build pipeline decoupled from the panel runtime and its auth model. |

## Consequences

**Positive:**

- Zero build step: edit a `.md` file, refresh `/admin/docs` — done. Docs and code travel in the same commit and deploy.
- Auth, RBAC, license gating and design tokens come for free because docs render inside the panel.
- Search, reading progress and `docs-chat` are plain TypeScript against the same SQLite store.
- No new dependencies; the whole engine is ~two small modules.

**Negative / accepted trade-offs:**

- The markdown renderer is custom and intentionally limited (no plugin ecosystem like MDX); exotic markdown features must be added by hand to `src/markdown.ts`.
- No static SEO-optimized docs site: public `/docs` pages are server-rendered on demand, fine for a help center but not a marketing docs portal.
- Callout/front-matter conventions are project-specific; doc writers must follow `docs/project/SKILL-reteia-docs.md` for the syntax to render correctly.

**Follow-up:**

- If a public, SEO-critical documentation portal is ever needed, revisit Starlight as a *separate* site consuming the same vault, rather than replacing the in-app engine.
