---
id: CW-115
title: 'CW-115 Pinterest: Trends API v5 para ideas de contenido'
status: Done
assignee: []
created_date: '2026-09-20 19:04'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - pinterest
milestone: in-progress
dependencies: []
ordinal: 94000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Ideas de contenido con la Pinterest Trends API v5 (`panel/src/pinterest.ts`), detrás del toggle `pinterest_trends_api` (DEFAULT_OFF):

**Trends API v5:**
- `getTopTrendingPinterestKeywords(accessToken, { region?='US', trendType?='growing'|'top', interests?, limit? })` → GET `/v5/trends/keywords/{region}/top/{trend_type}` con `interests` repetidos y `limit` en query; parsea `data.items[]` → `{keyword, interestId, growth7d/30d/90d}` desde `pct_growth_search_*`, filtra vacíos; errores `data.error` string u objeto `.message` (p.ej. 403 "Ads account access required").
- `getPinterestKeywordTrendStats(accessToken, { region?, trendType?, keywords })` → GET `/v5/trends/keywords/{region}/stats/{trend_type}?keywords=a&keywords=b`; exige al menos un keyword; devuelve series `[{keyword, points:[{date,value}]}]`.

**UI:**
- Ruta `GET /admin/pinterest/:id/trends` en `src/index.ts`: con el toggle OFF muestra aviso para activarlo desde Módulos → Redes; con toggle ON consulta la Trends API (region/trend_type por query, limit 25) y renderiza la página de tendencias o el error.
- `pinterestTrendsPage()` en `src/views.ts` (tabla keyword + interés + crecimiento 7/30/90 días) y botón "Tendencias" en las acciones del detalle de cuenta.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Ideas de contenido con Trends API").

**Wizard:** paso "Ideas de contenido con Trends API (CW-115)" en `src/wizards/pinterest.ts`.

**Tests:** `src/pinterest.test.ts` +6, 10 pass / 0 fail (toggle OFF default/ON override, top keywords con URL `/trends/keywords/US/top/growing` y parseo de `pct_growth`, `interests` repetidos en query, stats con `keywords` repetidos y points, error 403 con `error.message` objeto, stats exige al menos un keyword).

**Docs:** `docs/guides/PINTEREST_SETUP.md` (sección "Ideas de contenido con Trends API (CW-115)" + troubleshooting de 403 ads, `last_verified: 2026-09-17`), `docs/guides/ROUTE_MAP.md` (nota de `/admin/pinterest/:id/trends`), `docs/project/CHANGELOG.md`.

**Verificación:** `bun test src/pinterest.test.ts`: 10 pass / 0 fail. `bun test src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 68 pass / 0 fail en 5 archivos. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
