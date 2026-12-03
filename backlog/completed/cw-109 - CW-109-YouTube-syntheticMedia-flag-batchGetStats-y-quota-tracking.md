---
id: CW-109
title: 'CW-109 YouTube: syntheticMedia flag, batchGetStats y quota tracking'
status: Done
assignee: []
created_date: '2026-09-20 19:03'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - youtube
  - hitl
milestone: in-progress
dependencies: []
ordinal: 88000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Mejoras SOTA del conector de YouTube (`panel/src/youtube.ts`), entregadas juntas:

**1. Etiqueta de contenido sintético (`containsSyntheticMedia`):**
- `YouTubeVideoMetadata.generatedByAi` + toggle `youtube_synthetic_media` (Módulos, DEFAULT_OFF, grupo IA). El flag `status.containsSyntheticMedia=true` solo se envía cuando el video es de IA Y el módulo está activo (fail-closed).
- `publishToYouTube` (`src/index.ts`) marca `generatedByAi: true` porque los videos publicados desde el panel salen del generador de videos con IA.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`).

**2. Analytics batch multi-video:**
- `fetchYouTubeBatchStats(accessToken, videoIds, startDate, endDate)`: YouTube Analytics API `reports` con `dimensions=video` y `filters=video==id1,id2,...` (hasta 200 IDs). Decisión documentada: la Data API no tiene batch; este es el batch real de stats.
- UI: en `/admin/youtube/:id` se aceptan varias IDs separadas por coma y se muestra tabla por video (`src/views.ts`, sin rutas nuevas).

**3. Tracker de cuota diaria:**
- Tabla `youtube_quota_usage(day, units, alerted)` en `src/db.ts`.
- `recordYouTubeQuota(units)` / `getYouTubeQuotaStatus()`: tope configurable `YOUTUBE_DAILY_QUOTA_LIMIT` (default 10000) en `src/config.ts`; alerta `logger.warn` única por día al 80%; `uploadYouTubeVideo` bloquea la subida si la cuota restante no alcanza para `videos.insert` (1600 unidades, consumidas aunque falle el insert) y descuenta tras la llamada.
- UI: tarjeta de cuota en `/admin/youtube`.

**Wizard:** paso "Opciones avanzadas" en `src/wizards/youtube.ts` (etiqueta sintética, cuota, batch).

**Tests:** +12 en `src/youtube.test.ts` (default OFF, flag con módulo ON, sin flag si no es de IA, acumulación de cuota, alerta 80% única, bloqueo por cuota, descuento por subida, parseo batch, IDs vacíos, 429 como PASS). Total archivo: 23 pass / 0 fail.

**Docs:** `docs/guides/YOUTUBE_SETUP.md` (secciones contenido sintético, cuota diaria, batch + troubleshooting), `docs/project/CHANGELOG.md`.
<!-- SECTION:DESCRIPTION:END -->
