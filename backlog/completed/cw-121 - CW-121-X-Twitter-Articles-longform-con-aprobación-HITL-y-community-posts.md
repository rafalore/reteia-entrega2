---
id: CW-121
title: 'CW-121 X/Twitter: Articles longform con aprobación HITL y community posts'
status: Done
assignee: []
created_date: '2026-09-20 21:10'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - twitter
  - articles
milestone: in-progress
dependencies: []
ordinal: 98200
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Artículos largos (longform) y posts de comunidad para el conector de X (`panel/src/twitter.ts`):

**Toggle `twitter_articles` (DEFAULT_OFF):**
- `isTwitterArticlesEnabled()` con override por `getFeatureOverride`.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Artículos largos (longform) y posts de comunidad en X").

**Articles (longform) con aprobación humana (HITL, patrón CW-116/120):**
- `createTwitterArticleDraft(accessToken, {title, contentHtml})`: POST `/2/articles` con `{title, content}`; devuelve `article_id` + URL del draft (`https://x.com/i/article/{id}`). Valida título/contenido no vacíos y mapea errores de la API (ej. 429 rate limit).
- `requestTwitterArticleApproval(account, {articleId, title})`: NO publica; encola ítem `review` `pending` en `social_inbox_items` (channel `twitter`, raw_json con article_id/title).
- `publishApprovedTwitterArticle(accessToken, reviewItemId)`: valida ítem (channel/item_type/status pending → 'La solicitud ya fue procesada'), POST `/2/articles/:id/publish`, marca ítem `replied`.

**Community posts:**
- `postToTwitterWithMedia()` acepta 5º parámetro opcional `{communityId, shareWithFollowers}`: con toggle OFF devuelve 'Activalo desde Módulos → Redes: "Artículos largos (longform) y posts de comunidad en X".' sin llamar a la API; con ON agrega `community_id`/`share_with_followers` al body del tuit.

Todas las funciones gatean con error "Activalo desde Módulos" cuando el toggle está OFF.

**Wizard:** paso `cw121-articles` antes del paso `test` en `src/wizards/twitter.ts`.

**Tests:** `src/twitter.test.ts` +11 en describe `'X CW-121: Articles longform y community posts'` (mock de fetch global + bandeja sqlite real): toggle OFF/ON, draft OFF sin fetch, draft ON con POST /articles body {title, content} y URL, validación de título vacío, draft 429 'Rate limit', request OFF error, request ON encola pending sin publicar, publish aprobado hace POST /articles/:id/publish + `replied` + no re-procesa, ítem inexistente, community post OFF sin fetch, community ON envía `community_id` + `share_with_followers`. 25 pass / 0 fail (14 baseline + 11 CW-121).

**Docs:** `docs/guides/TWITTER_SETUP.md` (sección "Artículos largos y comunidades (CW-121)" con tabla de funciones + advertencias: Articles requiere X Premium, community posts exigen membership de la comunidad; +3 filas troubleshooting nuevas; `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Verificación:** `bun test src/twitter.test.ts src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 93 pass / 0 fail. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
