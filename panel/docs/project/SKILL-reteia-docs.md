---
title: Reteia Docs Skill — V2 (2026-09-04)
name: reteia-docs
description: Documentation workflow for Reteia. v2 incorpora las reglas inmutables del Sistema de Documentación Enterprise aprobado (antes en la sección "QUEUED SPEC" de…
version: 1.0.0
audience: internal
tags: [project, skill, reteia, docs, v2, 2026]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical guide for `reteia-docs`. See [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md) for the full skill/memory map.

# Reteia Docs Skill — v2 (2026-09-04)

Documentation workflow for Reteia.
**v2 incorpora las reglas inmutables del Sistema de Documentación Enterprise aprobado** (antes en la sección "QUEUED SPEC" de este archivo). Las reglas previas siguen vigentes; ante conflicto, esta sección manda.

## Purpose

Create and maintain complete, accessible documentation. Docs are not a final step; they are updated continuously.

## When to use

Use when creating or updating user guides, developer docs, integration guides, in-app help, or any documentation that accompanies a code change.

## How to use

1. Identify the audience and doc type from the table below.
2. Update the corresponding file in `panel/docs/`.
3. Add cross-references and update indexes (`docs/guides/INDEX.md`, `panel/docs/INDEX.md`).
4. Verify docs render from `/admin/help` and internal links are not broken.

## Documentation types

| Type | Audience | Language | Location |
|---|---|---|---|
| User guides | End users, community managers | Spanish | `comway-FINAL/panel/docs/guides/` |
| Developer docs | Developers, DevOps | English | `panel/docs/developer/MANUAL.md`, `panel/docs/developer/DATABASE_SCHEMA.md`, `panel/docs/developer/SECURITY_ARCHITECTURE.md`, `panel/docs/developer/MCP_INTEGRATION.md` |
| API reference | Integrators | English | Inline code + future OpenAPI |
| Integration guides | Admins connecting accounts | Spanish | `docs/guides/<NETWORK>_SETUP.md` |
| LLM guides | Admins | Spanish | `docs/guides/LLM_SETUP.md` |
| Master prompts | Admins | Spanish | `docs/guides/MASTER_PROMPT.md` |
| In-app help | All users | Spanish | `/admin/help` |
| Programmer manual | Developers | English | `panel/docs/developer/MANUAL.md` |
| Database schema | Developers, DevOps | English | `panel/docs/developer/DATABASE_SCHEMA.md` |
| Security architecture | Developers, security reviewers | English | `panel/docs/developer/SECURITY_ARCHITECTURE.md` |
| MCP integration | Developers, MCP/SgChat integrators | English | `panel/docs/developer/MCP_INTEGRATION.md` |
| Route map | Developers, support | Spanish / English | `panel/docs/reference/ROUTE_MAP.md` |

## Rules

1. **All documentation lives in the Obsidian vault at `comway-FINAL/panel/docs/`.** Any new doc, guide, manual or note must be created there, linked from `INDEX.md`, and use Obsidian `[[links]]` for cross-references.
2. Every feature must have user-facing documentation before integration.
3. Every integration must have a step-by-step connection guide.
4. Use official links and references where possible.
5. Keep developer docs in English; user docs in Spanish.
6. Update docs immediately when UI or behavior changes.
7. Host sensitive setup details behind authentication.
8. Use Obsidian-style `[[links]]` for cross-references.
9. Keep `INDEX.md` 1:1 with every `.md` file in the vault; no orphan docs.
10. **Official screenshots must be regenerated** when the UI changes materially. Use `scripts/capture-help-screenshots.ts` against a licensed local panel and embed the resulting images in user guides.

## Immutable rules — Enterprise Documentation System (v2, 2026-09-04)

These rules were approved with the enterprise documentation backlog and are now part of this skill. They extend — never replace — the rules above.

### 1. Identity and tone

- Language: **Spanish, tuteo**, professional but close.
- **Zero technical jargon on the surface** (public docs). A non-technical user must understand every public page.
- Every **error** message says **what happened + how to fix it**.
- Every **success** message says **what was done + next step**.

### 2. Mandatory callouts

Use the renderer's callout syntax (`src/markdown.ts` supports exactly these four). Write the semantic tag; the renderer applies the emoji/title:

| Tag | Renders as | Use for |
|---|---|---|
| `> [!IMPORTANT]` | ⚠️ Importante | Dato crítico que no se puede pasar por alto |
| `> [!TIP]` | 💡 Tip | Atajo, consejo de uso |
| `> [!WARNING]` | ❗ Advertencia | Riesgo de pérdida de datos, costos, acciones irreversibles |
| `> [!INFO]` | ℹ️ Info | Contexto adicional, notas de versión |

Aliases soportados por el renderer (desde 2026-09-04): `> [!NOTE]` renderiza como INFO y `> [!EXAMPLE]` como TIP. Escribí el tag semántico; no inventes tags nuevos sin extender `CALLOUT_ALIASES` en `src/markdown.ts`.

### 3. Golden rule

> **Probar antes de documentar. Investigar el codebase antes de escribir. Si un dummy no lo entiende, se reescribe.**

Zero speculative documentation: no page may describe a feature that wasn't functionally verified (tests or manual/Playwright validation).

### 4. Segmentation

| Segmento | Audiencia | Ubicación | Contenido |
|---|---|---|---|
| Pública | Usuario final | Accesible sin login en `/docs/**` | Guías de usuario, troubleshooting, API, tutoriales. Búsqueda fuzzy (Cmd+K). Widget 👍/👎 en cada página. ES/EN en top-10. |
| Privada | Técnico/admin | Solo `/admin/docs/**`, tras login + RBAC | Manual del Programador, White-Label, Runbooks. |

The docs chatbot indexes both segments but always respects RBAC (never leaks private docs to anonymous users).

**Contrato del chatbot de docs (UX inmutable):** estética nativa (hereda Design Tokens), botón flotante o panel lateral, mensaje de bienvenida cálido, chips de sugerencias contextuales, skeleton loader mientras "piensa", cada respuesta con cita + botón "Leer más", memoria mínima (solo contexto inmediato de la conversación), **solo responde preguntas y da deep links — jamás ejecuta acciones en el sistema**, feedback 👍/👎 en cada respuesta para detectar huecos en la docs.

### 5. Mandatory front-matter on every new page

```yaml
---
title: ...
description: ...
audience: public | private
tags: [...]
last_verified: YYYY-MM-DD
status: draft | verified | obsolete
---
```

### 6. Maintenance triggers

| Cambio en el PR | Acción de docs obligatoria | Script |
|---|---|---|
| Toca UI | Actualizar screenshots | `capture-screenshots` |
| Toca DB / migrations | Regenerar ERD | `generate-erd` |
| Toca rutas | Actualizar [`ROUTE_MAP.md`](../reference/ROUTE_MAP.md) + OpenAPI + [`COVERAGE_MATRIX.md`](../reference/COVERAGE_MATRIX.md) | `generate-openapi` |
| Cambio de proveedores IA | Actualizar tabla de "IA usada" | `update-ai-providers` |
| Cada cambio en docs | Reindexar chatbot de docs | `reindex-chatbot` (botón en consola admin) |
| Cada release / merge a main | Regenerar screenshots + videos tutoriales ES/EN | `capture-screenshots` + `record-tutorials` |
| Siempre (CI) | Validar links, screenshots, código de ejemplo | `validate-docs` |

### 7. Format

- Consistent headings across all pages.
- Real screenshots (regenerated via the screenshot workflow), not placeholders. Las capturas clave llevan flechas/anotaciones que guían la mirada del usuario no técnico.
- Code with syntax highlighting (highlight.js / hljs).
- Diagrams **only in Mermaid** (no raster diagrams, no external image diagrams).

### 8. Reuse and elevate, never rewrite

Existing docs are the base: audit → migrate → enrich. Nothing is deleted. Token savings: if a document covers the topic with acceptable quality, keep it and enrich it; only rewrite what is obsolete or confusing.

### 9. Tutorial videos (Fase 4, when applicable)

2–3 min max, 1080p, mandatory ES/EN subtitles, no long intro, recorded with Playwright.

### 10. Legal templates (obligatorio en toda plantilla legal)

- Alcance global, foco en América, GDPR compliant.
- **Disclaimer obligatorio, verbatim**: "Estas son sugerencias, consulte con su abogado."
- Toda plantilla lleva fecha de "last reviewed".
- Ver modelo: [`docs/reseller/PLANTILLAS_LEGALES.md`](../reseller/PLANTILLAS_LEGALES.md).

### 11. Reseller / white-label support

- Documentá **EXACTAMENTE** lo que el sistema ya tenga. Prohibido inventar procesos o features que no existan en código.
- Cada claim de pricing/plan lleva version-stamp (plan/versión que lo introdujo).
- Ver modelo: [`docs/reseller/`](../reseller/SETUP.md).

### 12. Navigation paths in flow guides (CW-102, 2026-09-17)

Toda guía o tutorial que describa un flujo de usuario MUST indicar el camino de menú lateral (nav-path) además de la URL, en el formato:

> Andá a **Configurar → Inteligencia artificial** (`/admin/settings/llm`).

- El mapa autoritativo de secciones e ítems está en `src/views.ts` (menú lateral). Antes de escribir un nav-path, verificá ahí la sección (`Panel`, `Plataforma`, `Crear`, `Community`, `Revisar`, `Administrar`, `Marketing`, `Agentes`, `Integraciones`, `Configurar`, `Operaciones`) y el label exacto del ítem.
- Las cards de una sección de settings cuentan como sub-nivel: `Configurar → Config. avanzada → Slack` (`/admin/settings/slack`).
- Las URLs que **no** están en el menú lateral (deep links como `/admin/deploy`, `/admin/license`, `/admin/audit-logs`) pueden citarse URL-only, marcadas como atajo directo; no inventes un nav-path que no exista en `src/views.ts`.

### 13. Vocabulario convergido con SgChat peer-review (CW-103, 2026-09-17)

Términos y convenciones acordados en el intercambio de peer-review con SgChat. Usalos con este significado exacto en docs, prompts y código:

- **Filtro de salida determinístico**: capa de validación programática (schema, reglas) sobre la salida del LLM, complementaria al prompt. No usar "guardrail del LLM" para referirse a esto; los guardrails son instrucciones al modelo, el filtro determinístico no falla por azar.
- **Registro del instruction vs registro del output**: el tuteo rioplatense hacia el LLM (system/instruction) es convención interna de prompts y NO define el registro del texto que el panel muestra al usuario, que es español neutro profesional. Documentarlos por separado; nunca mezclarlos.
- **Autonomía**: exactamente 3 niveles según el contrato de triggers (CW-93, `src/agents/triggers.ts`): `0 = el disparo queda esperando confirmación humana`; `1 (default) = dispara solo, pero todo paso sensible frena en humano (HITL)`; `2 = opt-in explícito, solo auto-aprueba acciones INTERNAS (publish y approval_gate quedan siempre humanos)`. No inventar niveles intermedios.
- **Planos de master copies**: todo master prompt vive en hasta 3 planos — **seed** (`scripts/migrate.ts`, installs nuevos), **fallback** (constante en `src/`, usado cuando la fila de la DB falta) y **KB-draft** (borrador reviewable generado por `src/knowledge/prompt-factory.ts`). Son fuentes paralelas a mantener coherentes entre sí (como dice el propio `prompt-factory.ts`: deseable, no obligatorio fusionarlas); al editar uno, evaluar el impacto en los otros dos y en la fila de producción.

## Quick actions

- New social network: create `docs/guides/<network>.md`
- New config area: create `docs/guides/<feature>.md`
- Update existing feature: edit the corresponding guide
- New AI/runtime feature user guide: follow the structure of [`docs/guides/AGENTIC_RUNTIME.md`](../guides/AGENTIC_RUNTIME.md) as the model (front-matter completo, callouts semánticos `!IMPORTANT|TIP|WARNING|INFO`, walkthrough "de cero a..." probado contra el código real, salvedades explícitas de UI pendiente)
- Add in-app help: update `src/help.ts`
- Generate official screenshots: run `PANEL_URL=http://127.0.0.1:4322 bun run scripts/capture-help-screenshots.ts` after ensuring the panel is running and the `helpadmin` user exists.

## Screenshot workflow

1. Asegurate de que el panel local esté corriendo (el sistema de licencias fue eliminado; ya no hace falta activar nada).
2. Ensure the screenshot user exists (`helpadmin` / `ComwayHelp2026!` / TOTP `JBSWY3DPEHPK3PXP`).
3. Run the capture script. It stores PNGs in `docs/screenshots/`.
4. Embed images in user guides with relative Markdown: `![Alt text](../screenshots/name.png)`.
5. Commit screenshots and updated docs together.

## Quality checklist

- [ ] Step-by-step instructions are clear
- [ ] Screenshots placeholders or real images are current
- [ ] Official links work
- [ ] Code examples are tested
- [ ] Troubleshooting section covers common errors
- [ ] In-app help links point to correct pages

## Link to canonical guide

> This is the canonical `reteia-docs` skill in `panel/docs/project/SKILL-reteia-docs.md`. The original `.kimi/skills/reteia-docs/SKILL.md` points here.

---

# QUEUED SPEC — Enterprise Documentation System (✅ EXECUTED 2026-09-04)

> Este spec fue ejecutado en su totalidad (fases 0-6). Backlog cerrado con follow-ups en [`BACKLOG-documentation.md`](./BACKLOG-documentation.md) §7. Se conserva para trazabilidad.

> Status: **PLANNING ONLY. Do NOT execute any phase until the user gives explicit GO.**
> Queued by user on 2026-09-03 to run **after** the design-system development finishes.
> Deliverable of the planning phase: `BACKLOG-documentation.md` in this folder, linked from `INDEX.md` and `BACKLOG.md`, at the same quality bar as `BACKLOG-design-system.md`.

## Unbreakable rules

1. **Planning/brainstorming mode first.** No code. Only investigate, propose stack, write backlog. Wait for explicit approval.
2. **Investigate before writing.** Full repo scan for existing docs (Markdown, JSDoc/TSDoc, generation scripts, README/wiki). Complete inventory before proposing anything.
3. **Reuse and elevate, never rewrite.** Existing docs are the base: audit → migrate to new standard → improve. Nothing is deleted.
4. **Token savings.** Keep docs that already meet the bar; only rewrite what is outdated, confusing or below standard.
5. **Prove before documenting.** No doc may describe a feature that wasn't functionally verified (tests + manual/Playwright validation). Zero speculative documentation.

## Objective

Segmented, automated, open-source documentation system with integrated chatbot:

- **Public** (no login): user guides, troubleshooting, API, tutorials.
- **Private** (only inside panel at `/admin/docs`, behind existing login + RBAC): Programmer Manual, White-Label manual, Runbooks.
- **Docs chatbot**: same system AI, RAG over docs (respecting RBAC), answers + deep links, never executes actions. Native look (inherits Design Tokens).
- **Full automation**: screenshots, videos, ERDs, OpenAPI, chatbot KB self-update on each release.

## Stack to validate during investigation

- Docs engine: Astro Starlight (alternatives: Docusaurus, MkDocs Material). Must support Mermaid natively + local search (Pagefind, no Algolia costs).
- Live diagrams: Mermaid.js (ERD, C4, sequence) as text in Markdown.
- Auto screenshots: Playwright walking real panel.
- Tutorial videos: Playwright recording + ffmpeg edit + whisper subtitles (ES/EN).
- API docs: OpenAPI generated from code (Hono + Zod or equivalent).
- Docs chatbot RAG: existing system AI, cheap model for doc queries, minimal memory.
- Segmentation: public on subdomain `docs.<domain>`, private at `/admin/docs`.

## Planning-phase steps (when GO is given)

- **PASO 1**: inventory all existing documentation (path, size, mtime, quality: obsolete/acceptable/excellent).
- **PASO 2**: justified open-source stack proposal based on real codebase.
- **PASO 3**: per-document migration plan (keep / migrate+enrich / rewrite / discard).
- **PASO 4**: write `BACKLOG-documentation.md` with phases:
  - FASE 0: investigation + docs engine setup + docs skill defined.
  - FASE 1: public docs migration/rewrite (Quick Start, guides, troubleshooting, API).
  - FASE 2: Programmer Manual (private: architecture, ERD, AI, deployment, ADRs).
  - FASE 3: White-Label manual (private: resale, branding, clients, pricing, legal templates, support).
  - FASE 4: automation (Playwright screenshots, videos, ERD, OpenAPI, chatbot reindex).
  - FASE 5: docs chatbot (RAG, native aesthetics, deep links).
  - FASE 6: final validation (👍/👎 feedback, doc tests, non-technical user validation).
  - Each phase: objective, detailed tasks, acceptance criteria, 🧑‍🤝‍🧑 marker where the "friendly for non-technical users" principle applies.
- **PASO 5**: stop and wait for approval. No phase executes without explicit OK.

## Public docs page requirements

Every public page: 👍/👎 feedback widget; ES/EN (videos with subtitles in both); fuzzy search (Cmd+K).

## Docs skill rules (folded into this skill at v2, 2026-09-04 — kept for traceability)

- Identity/tone: Spanish, tuteo, professional but close. Zero jargon on the surface. Every error says what happened + how to fix it. Every success says what was done + next step.
- Format: consistent headings; mandatory callouts (⚠️ Importante, 💡 Tip, ❗ Advertencia); real screenshots with annotations; syntax-highlighted code; diagrams only in Mermaid.
- Golden rule: "Probar antes de documentar. Investigar el codebase antes de escribir. Si un dummy no lo entiende, se reescribe."
- Segmentation: public = end user; private = technical/admin; chatbot indexes both respecting RBAC.
- Maintenance: PR touching UI → update screenshots; PR touching DB → update ERD; PR touching routes → update OpenAPI.
- Legal templates: global focus on America, GDPR compliant, mandatory disclaimer "Estas son sugerencias, consulte con su abogado."
- Tutorial videos: 2–3 min max, 1080p, mandatory ES/EN subtitles, no long intro, recorded automatically with Playwright.
- Reseller support: document EXACTLY what the system already has. No invented processes.

## Automation scripts (to define at GO)

| Script | What it does | When it runs |
|---|---|---|
| `generate-erd` | DB schema → Mermaid in database doc | every commit touching migrations/schema |
| `generate-openapi` | routes → OpenAPI spec | every commit touching routes |
| `capture-screenshots` | Playwright walks panel → replaces old screenshots | every release / merge to main |
| `record-tutorials` | Playwright records key flows → ES/EN videos + metadata | every release / merge to main |
| `reindex-chatbot` | rebuilds docs RAG index | after every docs change |
| `validate-docs` | verifies screenshots, links, example code | CI/CD |
| `update-ai-providers` | reads config → updates AI-providers table doc | when provider list changes |
