---
id: CW-114
title: 'CW-114 Mastodon: scheduled_statuses con fallback a cola propia'
status: Done
assignee: []
created_date: '2026-09-20 19:04'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - mastodon
  - scheduling
milestone: in-progress
dependencies: []
ordinal: 93000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Mejora SOTA del conector de Mastodon (`panel/src/mastodon.ts`): programación nativa de toots en el servidor con `scheduled_statuses` y fallback automático a la cola propia del panel.

**Conector (`src/mastodon.ts`):**
- Toggle `isMastodonScheduledStatusesEnabled()` → `mastodon_scheduled_statuses` (DEFAULT_OFF), leído con `getFeatureOverride` (`src/db.ts`).
- `scheduleMastodonStatus(accessToken, instanceUrl, content, {scheduledAt, visibility?, spoilerText?, mediaIds?})`: valida que `scheduledAt` sea ISO válido y al menos 5 minutos en el futuro (requisito de Mastodon, error claro si no); POST `/api/v1/statuses` con body JSON `{status, visibility, scheduled_at, ...}`; devuelve el ScheduledStatus `{success, id, scheduledAt}` o `{success: false, error}` para que el llamador recaiga.
- `listMastodonScheduledStatuses(accessToken, instanceUrl)`: GET `/api/v1/scheduled_statuses` → `{success, items: [{id, scheduledAt, text}]}`.

**Wiring (`src/index.ts`):** en el endpoint de agendado (`publishWhen === 'schedule'`), para cada destino Mastodon con el toggle activo y cuenta activa no-mock con credenciales, intenta `scheduleMastodonStatus`; si funciona, crea la publication en `status: 'success'` con `external_id: scheduled:<id>` (la cola propia solo procesa `pending`, así no hay doble publicación); si falla, loguea el warning y recae en la cola propia (`pending`) como siempre. Con el toggle OFF el flujo es 100% histórico.

**Registro de módulos:** `FEATURES_BASE` en `src/features.ts`; `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (grupo Redes) en `src/modules.ts`: "Programación nativa en Mastodon".

**Wizard:** paso informativo "Programación nativa (CW-114)" en `src/wizards/mastodon.ts`.

**Tests:** `src/mastodon.test.ts` +5 (estilo con db, `clearFeatureOverrides()` en beforeEach): toggle OFF default/ON override, `scheduled_at` ISO en el body del POST, rechazo de fechas < 5 minutos sin llamar a la API, propagación del 422 de la instancia, listado parseado de `scheduled_statuses`. 17 pass / 0 fail en el archivo.

**Docs:** `docs/guides/MASTODON_SETUP.md` (sección "Programación nativa con scheduled_statuses (CW-114)" + 2 filas de troubleshooting, `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Verificación:** `bun test src/mastodon.test.ts`: 17 pass / 0 fail. `bun test src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 68 pass / 0 fail en 5 archivos. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
