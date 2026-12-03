---
id: CW-100
title: 'Deuda CW-99: hashtag_bank multi-tenant + branded tags desde brand config'
status: Done
assignee: []
created_date: '2026-09-17 01:30'
updated_date: '2026-09-16 22:52'
labels:
  - multi-tenant
  - debt
milestone: in-progress
dependencies:
  - CW-99
ordinal: 99000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deuda estructural detectada en CW-99 (sesgo corregido de forma neutral, falta el rediseño):

1. `hashtag_bank` no tiene `tenant_id`: es un banco global, los tags que cargue un tenant se sugieren a todos los demás. CW-99 dejó el seed 100% genérico, pero la tabla sigue siendo global. Mejora: agregar `tenant_id` (con default/migración para el tenant existente) y filtrar en `suggestHashtags`/banco.

2. Los hashtags branded deberían derivarse de la brand config del tenant (p. ej. normalizar `company_name` a tag) en lugar de pedirse manual; hoy el seed no carga branded por eso.

3. `topicFactor` en social-intel/predictor.ts usa una lista fija de términos genéricos de engagement; lo ideal es aprender los temas de mayor engagement del histórico propio del tenant.
<!-- SECTION:DESCRIPTION:END -->

## Resultado

**Commit 6649f1e** "feat(hashtags): CW-100 hashtag_bank multi-tenant con aislamiento fail-closed" en `main`.

**1. Aislamiento multi-tenant fail-closed** — Todos los accesos al banco ahora exigen `tenantId`:
- `panel/src/db.ts`: `HashtagBank` + `tenant_id TEXT NOT NULL DEFAULT 'default'`; `requireHashtagTenant()` tira si el tenantId llega vacío (fail-closed: mejor error que fuga cross-tenant); `ensureHashtagBankTable` crea la tabla con `UNIQUE(tenant_id, tag, network, country)`; create/list/search/getById/update/delete/toggleActive/incrementUsage filtran `WHERE tenant_id = ?`.
- `panel/src/hashtags.ts`: `SuggestHashtagsInput.tenantId` obligatorio.
- `panel/src/index.ts`: los 8 call sites pasan `tenantIdForInsert(getTenantContext(c))`.
- Deuda resuelta: el UNIQUE viejo `(tag, network, country)` bloqueaba crear el mismo tag para dos tenants distintos; el rebuild preserva filas existentes con su `tenant_id` (default 'default').

**2. Branded tags desde brand config** — `getBrandedTagsFromConfig()` deriva tags branded de `getBrand()` (slugs de `company_name`/`website_name`, score 0.95, source 'brand'). No se persisten en el banco: se computan en cada suggest, así el tenant no tiene que cargar branded tags manualmente y no hay duplicación con el seed.

**3. Seed por tenant** — `seedDefaultHashtags(tenantId)`: seed genérico neutro (post-CW-99) se ejecuta por tenant en el primer acceso al banco de ese tenant; `/admin/generate` también lo garantiza.

**4. topicFactor** — No hay mecanismo de aprendizaje: es una lista estática ya neutra (`highPerfTopics` en `social-intel/predictor.ts:120`, neutralizada en CW-99). Comportamiento documentado; sin cambios de código.

**Migración datos prod (aplicada)** — `bun run migrate` sobre `panel/database/panel.db` ejecutó el rebuild idempotente: tabla nueva con UNIQUE compuesto, 29 filas preservadas en `tenant_id='default'` (tenant Comway). Los tags telco (comway, fibraoptica, 5g, etc.) se conservaron como datos del tenant, no se borraron (owner: NO tocar datos del tenant). Backups post-migración en `~/backups/`: `panel-db-post-cw100-hashtag-bank-20260916-2250.db`, `panel-db-predump-cw100-20260916-2250.sql.dump`, `hashtag-bank-post-cw100-20260916-2250.sql`.

**Tests** — 5 tests nuevos en `hashtags.test.ts` (fail-closed, aislamiento list/search, UNIQUE compuesto, getById/delete/toggle/usage scoping, seed por tenant). Suite: **1751 pass / 0 fail** (baseline 1746, +5). `bunx tsc --noEmit` limpio.
