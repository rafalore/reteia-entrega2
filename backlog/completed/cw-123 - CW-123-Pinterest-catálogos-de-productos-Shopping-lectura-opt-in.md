---
id: CW-123
title: 'CW-123 Pinterest: catálogos de productos (Shopping) como lectura opt-in'
status: Done
assignee: []
created_date: '2026-09-20 21:35'
updated_date: '2026-09-17 11:00'
labels:
  - connectors
  - pinterest
  - catalogs
milestone: in-progress
dependencies: []
ordinal: 98400
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Catálogos de productos (Pinterest Shopping) para el conector de Pinterest (`panel/src/pinterest.ts`), detrás del toggle `pinterest_catalogs` (DEFAULT_OFF). **Solo lectura**: el panel no crea ni modifica feeds (eso se hace en Pinterest Business o con partners de feed management).

**Toggle `pinterest_catalogs` (DEFAULT_OFF):**
- `isPinterestCatalogsEnabled()` con override por `getFeatureOverride`, después de `isPinterestTrendsApiEnabled`.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Catálogos de productos (Shopping) en Pinterest").

**Catalogs API v5 (lecturas):**
- `getPinterestCatalogFeeds(account)` → GET `/v5/catalogs/feeds`: lista los feeds de la cuenta de anuncios; parsea `data.items[]` → `{id, name, format, status, defaultCountry, defaultCurrency, defaultLanguage}` (desde `default_country`/`default_currency`/`default_language`), filtra ids vacíos; errores `data.error` string u objeto `.message`.
- `getPinterestCatalogFeedStatus(account, feedId)` → GET `/v5/catalogs/feeds/{id}/status`: estado del último procesamiento (`status`, `lastFetchTime` desde `last_fetch_time`, `errorCount`/`warningCount`); valida feedId vacío ('Se requiere el id del feed de catálogo'); acepta respuesta objeto o `items[0]`.

Ambas gatean con error "Activalo desde Módulos" cuando el toggle está OFF y con "Cuenta de Pinterest no configurada" sin access_token.

**Wizard:** paso `cw123-catalogs` antes del paso `test` en `src/wizards/pinterest.ts` (infoBox de qué hace + warning de requisito de cuenta de anuncios con catálogo + officialLink a la Catalogs API v5).

**Tests:** `src/pinterest.test.ts` +7 en describe `'Pinterest Catalogs API v5 (CW-123)'` (mock de fetch global): toggle OFF default/ON override, feeds OFF error Módulos sin fetch, feeds ON con GET `https://api.pinterest.com/v5/catalogs/feeds` + header Bearer + parseo completo, feeds sin token, status ON con GET `/feeds/feed_1/status` + parseo de status/lastFetchTime/errorCount/warningCount, feedId vacío + 403 con `error.message` objeto, status OFF sin fetch. 17 pass / 0 fail (10 baseline + 7 CW-123).

**Docs:** `docs/guides/PINTEREST_SETUP.md` (sección "Catálogos de productos (CW-123)" con las dos funciones + nota de solo lectura; +2 filas troubleshooting: activar desde Módulos y 403/lista vacía por cuenta de anuncios con catálogo; `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Nota:** la revisión del código no encontró patrón anti-caché en `pinterest.ts` (CW-115 solo agrega parámetros de query y manejo de errores); CW-123 siguió ese mismo patrón.

**Verificación:** `bun test src/pinterest.test.ts src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 85 pass / 0 fail (17 pinterest + 68 resto, consistente con CW-121/122). `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
