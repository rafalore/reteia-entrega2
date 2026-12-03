---
id: CW-111
title: 'CW-111 TikTok: Content Posting v2, fotos, programacion, draft-to-inbox default'
status: Done
assignee: []
created_date: '2026-09-20 19:03'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - tiktok
  - hitl
milestone: in-progress
dependencies: []
ordinal: 90000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Mejoras SOTA del conector de TikTok (`panel/src/tiktok.ts`), entregadas juntas:

**1. Migración a Content Posting API v2:**
- Reemplazados los endpoints legacy `/video/init/` + `/video/publish/` por `/post/publish/video/init/` con `DIRECT_POST` (default): el `post_info` (título ≤2200, `privacy_level: PUBLIC_TO_EVERYONE`, duet/comment/stitch habilitados) viaja en el init y el video queda publicado al terminar la subida, sin llamada extra.
- Dos orígenes soportados: `PULL_FROM_URL` (video en URL pública/CDN) y `FILE_UPLOAD` (subida binaria al `upload_url` pre-firmado con PUT + `Content-Range`, `total_chunk_count: 1`).
- Errores de aprobación de app detectados (`isTiktokApprovalError`) con mensaje amigable que indica solicitar el scope `video.publish` en TikTok for Developers.

**2. Fotos (PHOTO_MODE):**
- `initTiktokPhotoPost()`: `POST /post/publish/content/init/` con `post_mode: 'PHOTO_MODE'` y URLs públicas en `source_info.photo_images` (`photo_cover_index: 0`).
- `postToTiktok()` acepta `photoUrls` (5º parámetro opcional): si hay fotos publica el carrusel; si no hay video ni fotos devuelve error claro: "TikTok no permite publicar texto sin video. Adjuntá un video, una URL pública de video o fotos."
- El caller (`publishToTiktok` en `src/index.ts`) pasa `draft.tiktok_photos` (array de URLs públicas) o, en su defecto, la `hero_image` del borrador como URL pública.

**3. Tracking de publicación ("programación"):**
- `fetchTiktokPublishStatus(accessToken, publishIds)`: `POST /post/publish/status/fetch/` (hasta 20 IDs) → mapa `publish_id → status`. La programación horaria real la hace la cola del panel (TikTok no programa); el `publish_id` queda disponible para tracking, documentado así en guía y wizard.

**4. Draft-to-inbox (HITL, toggle `tiktok_draft_inbox` DEFAULT_OFF):**
- `isTiktokDraftInboxEnabled()` / `queueTiktokDraftToInbox(account, draft, reason)`: crean un ítem `review` pendiente en `social_inbox_items` (channel `tiktok`, `external_item_id: draft:{id}`, `raw_json` con el motivo) para publicar a mano después. No-op con el toggle OFF.
- `publishToTiktok` en `src/index.ts`: ante un error con el toggle activo, agrega `→ El borrador quedó en la bandeja de revisión (item #N)` al mensaje.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Borrador a bandeja de TikTok"). Baseline intacto con el toggle OFF.

**Wizard:** paso "Content Posting API v2" en `src/wizards/tiktok.ts` (videos DIRECT_POST, fotos PHOTO_MODE, status fetch, programación via cola del panel, borrador a bandeja con el módulo).

**Tests:** `src/tiktok.test.ts` migrado a v2 + nuevos, 11 pass / 0 fail (FILE_UPLOAD con init v2 + PUT, PULL_FROM_URL, PHOTO_MODE con `post_images`, rechazo sin video/fotos, 429 como PASS, falta de token, parseo de `fetchTiktokPublishStatus`, toggle OFF por defecto/ON con override, no-op con OFF, ítem `review`/`pending` creado con ON).

**Docs:** `docs/guides/TIKTOK_SETUP.md` (secciones "Content Posting API v2 (CW-111)" y "Borrador a bandeja de revisión" + filas de troubleshooting, `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. Sin rutas nuevas: `ROUTE_MAP.md` no se tocó (igual que CW-109).

**Verificación:** `bun test src/tiktok.test.ts`: 11 pass / 0 fail. `bun test src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 79 pass / 0 fail en 6 archivos. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
