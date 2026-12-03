---
id: CW-110
title: 'CW-110 LinkedIn: version 202609, atribucion video, Comments API inbox'
status: Done
assignee: []
created_date: '2026-09-20 19:03'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - linkedin
  - hitl
milestone: in-progress
dependencies: []
ordinal: 89000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Mejoras SOTA del conector de LinkedIn (`panel/src/linkedin.ts`), entregadas juntas:

**1. Header `LinkedIn-Version: 202609`:**
- Constante exportada `LINKEDIN_VERSION = '202609'` usada en las 3 llamadas que enviaban la versión vieja `202306`: analytics de posts (`fetchLinkedInPostAnalytics`), analytics de community (`fetchLinkedInCommunityAnalytics`) y publicación Community API (`postToLinkedInCommunity`). La 202306 queda fuera de soporte y la 202510 sunsetea el 15/oct/2026.

**2. Videos con atribución (`templateName`/`linkbackContext`):**
- `uploadLinkedInVideo()`: registerUpload con recipe `urn:li:digitalmediaRecipe:feedshare-video` + PUT binario (espejo de `uploadLinkedInImage`).
- `postToLinkedIn()` activa el `videoPath` (antes `_videoPath`, ignorado silenciosamente) solo cuando el módulo `linkedin_video_attribution` está activo (Módulos, DEFAULT_OFF, grupo Redes). Con el módulo ON: sube el video con `shareMediaCategory: VIDEO` y adjunta `templateName`/`linkbackContext` en el media del post y en headers de atribución del PUT. Con el módulo OFF: el post se publica como texto/imagen (comportamiento histórico intacto, `logger.info` avisa).
- El caller (`publishToLinkedIn` en `src/index.ts`) pasa la atribución desde los campos `attribution_template`/`attribution_url` del borrador.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`).

**3. Comments API (inbox HITL):**
- `listLinkedInComments(accessToken, postUrn, count)`: `GET /v2/socialActions/{postUrn}/comments` con header versionado; valida URN, parsea `elements[]` → `{urn, actor, text, created}`.
- `replyToLinkedInComment(accessToken, commentUrn, text)`: `POST /v2/comments` con `{message, parentComment}`.
- `hideLinkedInComment(accessToken, commentUrn)`: `DELETE /v2/comments/{urn}`.
- Errores amigables en español/tuteo para 401/403/404/429 (`interpretLinkedInCommentsError`), estilo del archivo.
- UI: rutas nuevas `GET /admin/linkedin/comments` (bandeja: select de cuenta + URN de post, tabla de comentarios), `POST /admin/linkedin/comments/reply` y `POST /admin/linkedin/comments/hide` — cada acción es un click manual del operador, nada automático. Vista `linkedinCommentsPage` en `src/views.ts`, acceso desde Cuentas LinkedIn. Ruta agregada a `docs/guides/ROUTE_MAP.md`.

**Wizard:** paso "Novedades de la integración" en `src/wizards/linkedin.ts` (versión 202609, videos con atribución, bandeja de comentarios).

**Tests:** `src/linkedin.test.ts` nuevo, 14 pass / 0 fail (constante 202609, header en las 3 llamadas, toggle OFF/ON, upload con recipe feedshare-video + atribución, parseo de comentarios, reply/hide, URN inválido, 403/429 como PASS con mensaje amigable).

**Docs:** `docs/guides/LINKEDIN_SETUP.md` (secciones "Videos con atribución" y "Bandeja de comentarios" + nota de versión 202609, last_verified bump), `docs/project/CHANGELOG.md`, `docs/guides/ROUTE_MAP.md`.
<!-- SECTION:DESCRIPTION:END -->
