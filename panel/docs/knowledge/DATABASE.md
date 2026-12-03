---
title: Base De Datos — Knowledge Base + Prompt Factory
description: Conocimiento crudo por fuente.
audience: user
tags: [knowledge, database, base, datos, prompt, factory]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Tablas del módulo Knowledge Base + Prompt Factory, definidas al final de `src/db.ts` (SQLite). Ver también [[knowledge/README]] y [[knowledge/API]].

# 🗄️ Base de datos — Knowledge Base + Prompt Factory

## Diagrama

```
knowledge_sources ──(consolidación LLM)──▶ brand_knowledge_base ──(prompt factory)──▶ prompt_versions
   (N fuentes por empresa)                  (1 fila única por empresa)                 (N versiones por scope)
                                                                                            │ activar
                                                                                            ▼
                                                                                     tabla `prompts` (existente)
```

## `knowledge_sources`

Conocimiento crudo por fuente.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | |
| `company_id` | INTEGER NOT NULL DEFAULT 1 | |
| `type` | TEXT NOT NULL | CHECK: `website` \| `pdf` \| `docx` \| `qa` \| `social` |
| `uri` | TEXT | URL, nombre de archivo, `draft:<id>:<título>` o la pregunta (QA) |
| `extracted_text` | TEXT | Hasta ~20 000 chars por fuente |
| `status` | TEXT NOT NULL DEFAULT `pending` | CHECK: `pending` \| `ready` \| `error` |
| `created_at` | TEXT | `datetime('now')` |

**Índices:** `idx_knowledge_sources_company(company_id)`, `idx_knowledge_sources_status(status)`.

## `brand_knowledge_base`

KB estructurada de marca — **una sola fila por empresa**.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | |
| `company_id` | INTEGER NOT NULL **UNIQUE** DEFAULT 1 | CONSTRAINT UNIQUE: garantiza la KB única por empresa |
| `identity` | TEXT | Quién es la empresa, qué hace, historia, misión |
| `audience` | TEXT | Público objetivo, segmentos, buyer persona |
| `tone` | TEXT | Registro, personalidad, ritmo |
| `differentiators` | TEXT | Qué la diferencia de la competencia |
| `glossary` | TEXT | JSON `{término: definición}` (tolera texto plano) |
| `forbidden_phrases` | TEXT | **JSON array de strings** (el API lo expone como array; tolera texto plano, una por línea) |
| `claims` | TEXT | JSON array de afirmaciones verificables |
| `visual_style` | TEXT | Colores, fotografía, composición |
| `sources_summary` | TEXT | Resumen de las fuentes usadas (máx ~8000 chars) |
| `status` | TEXT NOT NULL DEFAULT `draft` | CHECK: `draft` \| `active` |
| `created_at` / `updated_at` | TEXT | `datetime('now')` |

## `prompt_versions`

Versionado de prompts generados por la factory.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | |
| `company_id` | INTEGER NOT NULL DEFAULT 1 | |
| `scope` | TEXT NOT NULL | Uno de los 21 ámbitos (ver [[knowledge/API]]) |
| `version` | INTEGER NOT NULL | max+1 por scope+company |
| `content` | TEXT NOT NULL | Prompt completo |
| `kb_checksum` | TEXT | SHA-256 de los campos de la KB al guardar |
| `test_score` | REAL | Score 0-100 de validación (opcional) |
| `test_report` | TEXT | Reporte JSON de validación (opcional) |
| `status` | TEXT NOT NULL DEFAULT `draft` | CHECK: `draft` \| `active` \| `archived` |
| `created_at` | TEXT | |
| `created_by` | TEXT | Usuario que guardó/activó |

**Índices:** `idx_prompt_versions_scope(company_id, scope, version)`, `idx_prompt_versions_status(status)`.

## Relaciones e invariantes

- `knowledge_sources` y `prompt_versions` referencian `company_id` por convención (sin FK física, como el resto del esquema del panel).
- `brand_knowledge_base.company_id` UNIQUE → el upsert (POST/PUT `/base` y `POST /build`) siempre mantiene una fila por empresa.
- Activar una versión **no toca** las tablas de este módulo más que el status: el contenido se escribe en la tabla `prompts` existente (`versions.ts`, mismo mecanismo que la UI de `/admin/prompts`), así que no se rompe nada que resuelva prompts por nombre.
