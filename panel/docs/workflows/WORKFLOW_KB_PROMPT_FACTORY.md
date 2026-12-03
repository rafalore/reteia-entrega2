---
title: Workflow: Brand Knowledge Base + Prompt Factory
description: Módulo que garantiza que los prompts del sistema nunca estén "mal": se construyen desde una Knowledge Base (KB) de marca única por empresa, alimentada por…
audience: developer
tags: [workflows, workflow, kb, prompt, factory, brand]
last_verified: 2026-09-04
status: draft
---
# Workflow: Brand Knowledge Base + Prompt Factory

> Fase única. Desarrollo completo + tests + docs. Cowork con agentes paralelos.
> UI en español. Código y comentarios en inglés. Todo configurable por UI con wizard.

## Objetivo

Módulo que garantiza que los prompts del sistema nunca estén "mal": se construyen
desde una **Knowledge Base (KB) de marca única por empresa**, alimentada por fuentes
reales (sitio web, PDF/DOCX, wizard de preguntas, posts propios), y se validan con
generación de prueba antes de activarse, con versionado completo.

## Decisiones de diseño (aprobadas)

1. KB **única por empresa** (una fila activa por empresa/marca).
2. Extracción/consolidación con **todas las LLMs activas** del sistema (`generateContent` de `src/llm.ts` respeta la config activa).
3. Alcance **completo**: wizard, PDF/DOCX, crawl multi-página, test/validación, versionado.

## Arquitectura

```
Fuentes (web crawl | PDF/DOCX | wizard Q&A | posts propios)
  → knowledge_sources (tabla, texto extraído)
  → Extractor LLM → brand_knowledge_base (JSON estructurado, única por empresa)
  → Prompt Factory (templates por ámbito + KB) → prompt_versions (versionado)
  → Validación (test gen + checklist) → aprobación humana → activación
```

## Tablas nuevas (db.ts)

- `knowledge_sources`: id, company_id, type (website|pdf|docx|qa|social), uri,
  extracted_text, status, created_at.
- `brand_knowledge_base`: id, company_id (UNIQUE), identity, audience, tone,
  differentiators, glossary, forbidden_phrases (JSON array), claims, visual_style,
  sources_summary, status (draft|active), created_at, updated_at.
- `prompt_versions`: id, company_id, scope, version (int), content, kb_checksum,
  test_score, test_report (JSON), status (draft|active|archived), created_at, created_by.

## Módulos nuevos (src/)

- `src/knowledge/ingest.ts` — crawl multi-página (reusa `src/scraper.ts`),
  extracción de texto PDF/DOCX (upload + parse), alta de fuentes QA.
- `src/knowledge/extract.ts` — consolidación de fuentes → KB vía `generateContent`.
- `src/knowledge/prompt-factory.ts` — templates por ámbito:
  system_master, image_master, image_edit_master, video_master, audio_master,
  community_master, por red (linkedin, x, instagram, tiktok, facebook, youtube,
  bluesky, pinterest, threads, mastodon, gbp), blog_seo, ads, inbox_reply,
  video_script, newsletter.
- `src/knowledge/validate.ts` — genera 2-3 contenidos de prueba con prompt candidato
  (sin activar), scorea contra KB (tono, claims, frases prohibidas, formato),
  devuelve checklist + score 0-100.
- `src/knowledge/routes.ts` — API REST + wiring en `src/index.ts`.
- `src/knowledge/views.ts` — UI wizard `/admin/knowledge`.

## API REST (contrato para UI)

- `GET/POST/PUT /admin/api/knowledge/base` — KB de la empresa.
- `GET/POST/DELETE /admin/api/knowledge/sources` — alta/listado/baja de fuentes.
- `POST /admin/api/knowledge/sources/:id/extract` — extrae texto (pdf/docx/web).
- `POST /admin/api/knowledge/build` — consolidar fuentes → KB (LLM).
- `POST /admin/api/knowledge/factory/generate` — body {scopes[]} → prompts propuestos.
- `POST /admin/api/knowledge/validate` — body {scope, content} → test + score.
- `GET /admin/api/knowledge/versions?scope=` — historial.
- `POST /admin/api/knowledge/versions/:id/activate` — activa (archiva anterior).
- `POST /admin/api/knowledge/versions/:id/rollback` — restaura versión.
- `GET /admin/api/knowledge/versions/diff?a=&b=` — diff.

## UI Wizard `/admin/knowledge` (español, dummies)

1. **Fuentes**: inputs web (crawl multi-página), upload PDF/DOCX, wizard de
   preguntas guiadas (audiencia, diferenciadores, qué jamás diría), toggle posts propios.
2. **Revisión KB**: formulario estructurado con todo lo extraído, editable,
   placeholders `[COMPLETAR]` visibles.
3. **Generar prompts**: checkboxes por ámbito → vista previa editable por prompt.
4. **Validar y activar**: botón Probar por prompt → muestra muestras + checklist +
   score; botón Activar guarda versión.

## Reglas

- No romper prompts existentes: la activación escribe en la tabla `prompts`
  existente (mismo mecanismo de hoy) Y guarda copia en `prompt_versions`.
- Frases prohibidas: ABM dentro de la KB, se inyectan en todos los prompts y se
  chequean en validación.
- Tests nuevos (`src/knowledge/*.test.ts`): extract (mock LLM), factory (render
  templates), validate (score/checklist), versionado (activate/rollback).
- Al finalizar: `bunx tsc --noEmit && bun run build && bun test`, docs en
  `panel/docs/knowledge/` + obsidian, actualizar MEMORY-panel.md, SKILL y BACKLOG.

## Ejecución cowork

- Agente 1 (backend): db.ts + ingest + extract + prompt-factory + validate + routes + tests.
- Agente 2 (frontend, paralelo contra contrato API): views.ts wizard + wiring menú.
- Al terminar ambos: build + tests + fix + docs + memoria + backlog.
