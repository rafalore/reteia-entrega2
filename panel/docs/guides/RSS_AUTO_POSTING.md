---
title: RSS Auto-Posting / Content Curation
description: Esta guía documenta la funcionalidad de RSS auto-posting del Panel IA (Reteia): lectura periódica de feeds RSS, detección de artículos nuevos, filtrado por…
audience: user
tags: [guides, rss, auto, posting, content, curation]
last_verified: 2026-11-12
status: draft
---
# RSS Auto-Posting / Content Curation

Esta guía documenta la funcionalidad de **RSS auto-posting** del Panel IA (Reteia): lectura periódica de feeds RSS, detección de artículos nuevos, filtrado por keywords y generación de borradores de contenido mediante LLM para aprobación humana.

> [!TIP]
> El auto-posting genera **borradores**: nada se publica sin tu aprobación explícita.

## Tabla de contenidos

1. [Concepto](#concepto)
2. [Modelo de datos](#modelo-de-datos)
3. [Flujo de trabajo](#flujo-de-trabajo)
4. [Configuración UI](#configuración-ui)
5. [Scheduler](#scheduler)
6. [Prompt y adaptación de marca](#prompt-y-adaptación-de-marca)
7. [Variables de entorno](#variables-de-entorno)
8. [Tests](#tests)
9. [Seguridad y límites](#seguridad-y-límites)

## Concepto

- El usuario configura uno o más feeds RSS indicando URL, nombre, categoría, keywords de filtro, frecuencia de polling y canal/tono por defecto.
- Cada minuto el scheduler revisa los feeds activos cuyo `last_checked_at` haya expirado según su intervalo.
- Se leen los artículos del feed, se descartan los ya conocidos por `guid` y se persisten en `rss_items` con estado `new`.
- Para cada ítem nuevo que coincida con las keywords, se invoca el LLM para generar un borrador en español neutro y tono de marca.
- El borrador se guarda en `drafts` con estado `pending` y se vincula al ítem RSS (`draft_id`).
- Un operador humano revisa, edita y aprueba el borrador desde `/admin/review` antes de publicar.

## Modelo de datos

### `rss_feeds`

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `id` | INTEGER | PK autoincremental |
| `name` | TEXT | Nombre descriptivo del feed |
| `url` | TEXT | URL del feed RSS |
| `category` | TEXT | Categoría asignada a los borradores generados |
| `keywords_filter` | TEXT | Keywords separadas por coma (vacío = cualquier artículo) |
| `is_active` | INTEGER | 1 activo, 0 inactivo |
| `check_interval_minutes` | INTEGER | Minutos entre polls (mínimo 5, máximo 1440) |
| `last_checked_at` | TEXT | ISO timestamp del último poll |
| `default_channel` | TEXT | Canal por defecto (`blog`, `linkedin_personal`, etc.) |
| `default_tone` | TEXT | Tono de marca para el LLM |
| `created_by` | INTEGER | Usuario que creó el feed |

### `rss_items`

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `id` | INTEGER | PK autoincremental |
| `feed_id` | INTEGER | FK a `rss_feeds` |
| `guid` | TEXT | Identificador único del artículo |
| `title` | TEXT | Título del artículo |
| `link` | TEXT | URL original |
| `description` | TEXT | Descripción/resumen |
| `published_at` | TEXT | Fecha de publicación original |
| `processed_at` | TEXT | Fecha de procesamiento |
| `draft_id` | INTEGER | FK al borrador generado |
| `status` | TEXT | `new`, `processed`, `ignored`, `error` |
| `raw_json` | TEXT | Artículo original serializado |

## Flujo de trabajo

1. **Alta de feed**: `/admin/rss` → formulario de nuevo feed.
2. **Test manual**: `/admin/rss/:id/test` hace un fetch de prueba y cuenta artículos detectados.
3. **Procesamiento manual**: `/admin/rss/:id/process` fuerza la lectura y generación de borradores para ese feed.
4. **Revisión**: `/admin/rss/items` muestra los artículos detectados con su estado y enlace al borrador.
5. **Aprobación**: `/admin/review/:draft_id` para editar/aprobar/rechazar el borrador.

## Configuración UI

Los campos del formulario reflejan directamente la tabla `rss_feeds`:

- **Canal por defecto**: determina si el LLM genera un `post` o un `article` (`blog` → artículo, cualquier otro → post).
- **Tono por defecto**: se inyecta en el prompt al LLM (ej. `professional`, `ventas`, `cercano`).
- **Keywords filtro**: si se completan, solo se generan borradores para artículos que contengan al menos una de las keywords en título o descripción.

## Scheduler

En `src/index.ts` se registra un intervalo cada 60 segundos:

```ts
setInterval(() => {
  processRssFeeds().catch(err => logger.error('Error en processRssFeeds:', err));
}, 60 * 1000);
```

La función `processRssFeeds()` solo toma feeds activos cuyo `last_checked_at + check_interval_minutes` ya haya pasado, por lo que un feed con intervalo 60 minutos no spammeará el LLM cada minuto.

## Prompt y adaptación de marca

El prompt enviado al LLM (`src/rss.ts`) solicita:

- Español neutro.
- No inventar datos.
- Incluir el link a la fuente original al final del contenido.
- Markdown limpio sin metatexto.
- Longitud adecuada según el canal (artículo 400-800 palabras, post 150-250 palabras).
- Respuesta en JSON con `title` y `content`.

Si el LLM no devuelve JSON válido, se usa el fallback de parsear la primera línea como título y el resto como contenido.

## Variables de entorno

| Variable | Default | Descripción |
|----------|---------|-------------|
| `RSS_MAX_ITEMS_PER_RUN` | `10` | Máximo de borradores a generar por ejecución global del scheduler |
| `RSS_MAX_ITEMS_PER_FEED` | `5` | Máximo de borradores a generar por feed en cada ejecución |

## Tests

Los tests están en `src/rss.test.ts` y cubren:

- Parseo de XML RSS básico (incluyendo CDATA).
- Fetch con `globalThis.fetch` mockeado.
- Filtrado por keywords.
- Generación de borradores con LLM mockeado.
- Procesamiento scheduler (`processRssFeeds`).
- Procesamiento manual por feed (`processRssFeedById`).
- Prevención de duplicados por GUID.
- Manejo de errores del LLM (ítem marcado como `error`).

Ejecutar:

```bash
bun test src/rss.test.ts
```

## Seguridad y límites

- Las URLs se validan contra SSRF mediante `assertUrlAllowed` (bloquea IPs privadas en producción).
- RBAC: `rss.view` para lectura, `rss.manage` para crear/editar/eliminar/test/procesar.
- HITL por defecto: todo contenido generado queda en `drafts.status = 'pending'`.
- Audit logs en cada acción de escritura (`create`, `update`, `delete`, `test`, `process`).
- Throttling por intervalo configurado y límites por ejecución para evitar saturar el LLM.
