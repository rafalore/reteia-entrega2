---
id: CW-113
title: 'CW-113 Instagram: alt_text y resumable upload'
status: Done
assignee: []
created_date: '2026-09-20 19:04'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - instagram
  - accessibility
milestone: in-progress
dependencies: []
ordinal: 92000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Mejoras SOTA del conector de Instagram (`panel/src/instagram.ts`), entregadas juntas:

**1. Alt text de accesibilidad (toggle `instagram_alt_text`, DEFAULT_OFF):**
- `isInstagramAltTextEnabled()` lee el override del toggle vía `getFeatureOverride` (`src/db.ts`).
- `postToInstagram()` acepta 6º parámetro `altText`: con el toggle ON se agrega como parámetro `alt_text` del container de fotos (slice 500 caracteres); con el toggle OFF se omite y el comportamiento es el histórico.
- `publishToInstagram` (`src/index.ts`) resuelve el alt_text del borrador (`draft.alt_text || draft.image_alt`) solo con el toggle activo.

**2. Video REELS por URL pública (toggle `instagram_resumable_video`, DEFAULT_OFF):**
- Con el toggle ON, `postToInstagram()` activa el 5º parámetro `videoUrl` (antes ignorado): crea container `media_type=REELS&video_url=...`, espera el procesamiento y publica.
- Con el toggle OFF, un `videoUrl` se ignora como antes → error "Instagram requiere una imagen." (baseline intacto).

**3. Subida resumible desde archivo local (CW-113):**
- Helpers extraídos de `postToInstagram`: `pollInstagramContainerStatus(creationId, token)` (10 reintentos de 1 s hasta `status_code: FINISHED`, errores "Error procesando el media en Instagram" / timeout) y `publishInstagramContainer(instagramId, creationId, token)` (`media_publish` → `{success, id, url: https://instagram.com/p/<id>}`).
- `initInstagramResumableUpload(instagramId, token, {fileSize, caption?})`: POST `/{id}/media` con `media_type=REELS&upload_type=resumable`, headers `Authorization: OAuth <token>` y `file_offset: 0`; devuelve `{creationId, uploadUrl}` (de `data.upload_url` o header `uri`).
- `uploadInstagramVideoChunks(uploadUrl, buffer, token)`: chunks de 8 MB (`INSTAGRAM_UPLOAD_CHUNK_SIZE`) con `Content-Range: bytes off-end/total` y `file_offset`; acepta 201.
- `postInstagramVideoResumable(account, caption, videoPath, altText?)`: `readFileSync` → init → chunks → poll → publish; el alt_text no aplica a REELS y se omite con `logger.info`.
- `publishToInstagram` (`src/index.ts`): con el toggle activo y `videoPath`, si el archivo existe en `public/` (`existsSync`) publica por subida resumible; si no, cae al flujo por `video_url` pública.

**Registro de módulos:** `FEATURES_BASE` en `src/features.ts`; `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (grupo Redes) en `src/modules.ts`: "Alt text en Instagram" y "Video resumible en Instagram", ambos OFF por defecto.

**Wizard:** paso informativo "Alt text y video resumible (CW-113)" en `src/wizards/instagram.ts`.

**Tests:** `src/instagram.test.ts` migrado al estilo con db (`clearFeatureOverrides()` en beforeEach, mock de fetch por URL/método que diferencia init resumible, container, status y publish) + 6 tests nuevos: alt_text omitido por default y enviado con toggle ON (con decodificación de URL), video_url ignorado con toggle OFF (error "imagen"), video por URL pública como REELS con toggle ON, subida resumible desde archivo temporal (POST `upload_type=resumable` + PUT con `Content-Range`/`Authorization: OAuth` + publish) y cuenta no configurada. 10 pass / 0 fail en el archivo.

**Docs:** `docs/guides/INSTAGRAM_SETUP.md` (secciones "Alt text de accesibilidad (CW-113)" y "Videos REELS y subida resumible (CW-113)" + 4 filas nuevas de troubleshooting, `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Verificación:** `bun test src/instagram.test.ts`: 10 pass / 0 fail. `bun test src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 68 pass / 0 fail en 5 archivos. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores (393 archivos).
<!-- SECTION:DESCRIPTION:END -->
