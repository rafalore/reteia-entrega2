---
title: API — Knowledge Base + Prompt Factory
description: Parámetro común: companyid (query o body, default 1).
audience: user
tags: [knowledge, api, base, prompt, factory]
last_verified: 2026-10-21 (pendiente re-verificación)
status: draft
---
> [!INFO]
> Contrato REST del módulo Knowledge Base + Prompt Factory. Todas las rutas cuelgan de `/admin/api/knowledge` y usan el mismo permiso que el módulo de prompts (`prompts.view` para lecturas, `prompts.edit` para escrituras). Todas las respuestas son JSON.

# 🔌 API — Knowledge Base + Prompt Factory

Parámetro común: `company_id` (query o body, default `1`).

---

## Knowledge base

### `GET /base`
Devuelve la KB de la empresa.

**Response:** `{ success: true, base: KbPayload | null }`

`KbPayload`: `{ id, company_id, identity, audience, tone, differentiators, glossary, forbidden_phrases, claims, visual_style, sources_summary, status, created_at, updated_at }`.

> [!NOTE]
> `forbidden_phrases` sale **siempre como array de strings** (la columna interna es TEXT; el endpoint la parsea y tolera texto plano, una entrada por línea). El resto de los campos son strings como están guardados.

### `POST /base` / `PUT /base`
Upsert de la KB. Acepta los campos: `company_id`, `identity`, `audience`, `tone`, `differentiators`, `glossary`, `forbidden_phrases` (array o string), `claims`, `visual_style`, `sources_summary`, `status` (`draft` | `active`).

**Response:** `{ success: true, base: KbPayload }`
**Errores:** `400 { success: false, error: 'Cuerpo inválido' }` · `400` con `status debe ser draft o active`.

---

## Sources

### `GET /sources`
**Response:** `{ success: true, sources: KnowledgeSource[] }` — `KnowledgeSource`: `{ id, company_id, type, uri, extracted_text, status, created_at }`.

### `POST /sources`
Alta de fuente. Dos modos según `Content-Type`:

- **Multipart** (`multipart/form-data`, usado por el wizard): campos `file` (PDF o DOCX) + opcional `company_id`.
  **Response:** `{ success: true, source }`
- **JSON** con `type`:
  - `website` — `{ type: 'website', url }` → crawl multi-página (máx. 10 páginas del mismo dominio). **Response:** `{ success: true, sources: KnowledgeSource[] }` (una fila por página; las que fallaron quedan `status: 'error'`).
  - `document`/`pdf`/`docx` — `{ type, filename, content_base64 }`.
  - `qa` — `{ type: 'qa', question, answer }`.
  - `social` — `{ type: 'social' }` → importa hasta 50 posts propios publicados.

**Errores:** `400` con `file requerido` · `url requerida` · `filename y content_base64 requeridos` · `type inválido: <tipo>` · mensaje del extractor (ej. `Formato no soportado: txt. Usá PDF o DOCX.`) · `La pregunta y la respuesta son obligatorias.`

### `DELETE /sources/:id`
**Response:** `{ success: true }` · **Error:** `404 { success: false, error: 'Fuente no encontrada' }`.

### `POST /sources/:id/extract`
Re-extrae texto (solo aplica a `website` con URL válida; `pdf`/`docx` devuelven la fuente sin cambios porque el binario no se conserva).
**Response:** `{ success: true, source }` · **Error:** `404`.

---

## Consolidación

### `POST /build`
Consolida todas las fuentes `ready` en la KB vía LLM y la guarda como `draft`.

**Body:** `{ company_id? }`
**Response:** `{ success: true, kb: KbPayload }`
**Errores:** `422 { success: false, error, raw? }` — sin fuentes listas, fallo de LLM o JSON no parseable (`raw` trae la salida cruda cuando existe).

---

## Prompt factory

### `GET /factory/scopes`
**Response:** `{ success: true, scopes: string[] }` — los 21 ámbitos disponibles.

### `POST /factory/generate`
Genera prompts para los ámbitos pedidos **y guarda cada uno como versión borrador** (save-then-activate: guardar siempre, activar es un paso aparte).

**Body:** `{ company_id?, scopes: string[], created_by?, allowDraft? }` — `allowDraft: true` permite generar con la KB en borrador (iteración del wizard).
**Response:** `{ success: true, prompts: [{ scope, content, version_id, version }] }`
**Errores:** `400` con `scopes[] requerido` · `No hay base de conocimiento de marca. Consolidá las fuentes primero.` · `La base de conocimiento está en borrador. Activala o usá allowDraft para probar.` · `Ámbitos inválidos: ...`.

---

## Validación

### `POST /validate`
Genera 2 muestras con el prompt candidato (sin activarlo) y las scorea contra la KB.

**Body:** `{ company_id?, scope, content }`
**Response:** `{ success: true, score: number (0-100), checklist: [{ label, pass, passed, detail }], samples: string[] }`

> [!NOTE]
> Cada ítem del checklist trae tanto `pass` como `passed` (duplicado por compatibilidad; el wizard lee `passed`). Score: frases prohibidas 40 (un hit → score 0 automático), claims 20, tono 20, formato 20.

**Errores:** `400` con `scope y content requeridos` · `422` sin KB o LLM caída.

---

## Versiones

### `POST /versions`
Guarda una versión borrador.

**Body:** `{ company_id?, scope, content, test_score?, test_report? }`
**Response:** `{ success: true, version: PromptVersion, id }` — `version` número = max+1 por scope+company.

### `GET /versions`
**Query:** `company_id?`, `scope?`
**Response:** `{ success: true, versions: PromptVersion[] }` — `{ id, company_id, scope, version, content, kb_checksum, test_score, test_report, status, created_at, created_by }`, ordenadas por versión descendente.

### `GET /versions/diff`
**Query:** `a`, `b` (ids de versión).
**Response:** `{ success: true, diff: string, a, b, lines: [{ type: 'same'|'add'|'del', line }] }`

> [!NOTE]
> `diff` es un **string preformateado**, una línea por línea de contenido, prefijada con dos espacios (`same`), `+ ` (add) o `- ` (del); el wizard lo renderiza en `<pre>`. `lines` trae la misma info estructurada.

**Errores:** `400` con `a y b requeridos` · `404` versión inexistente.

### `POST /versions/:id/activate`
Activa la versión: archiva la activa anterior del mismo scope+company y **escribe el contenido en la tabla `prompts` existente** (los maestros 1:1 por tipo; el resto como `scope_<ámbito>` de tipo `text`), así el resto del panel sigue resolviendo prompts igual que antes.

**Response:** `{ success: true, version }` · **Errores:** `404` no encontrada · `400` si el estado no permite activación.

### `POST /versions/:id/rollback`
Copia la última versión archivada del scope en una **versión borrador nueva** (no activa nada).

**Response:** `{ success: true, version: draft }` · **Error:** `404` con `No hay versiones archivadas para este ámbito`.
