---
id: CW-122
title: 'CW-122 LinkedIn: newsletters con aprobación HITL y limitaciones conocidas'
status: Done
assignee: []
created_date: '2026-09-20 21:20'
updated_date: '2026-09-17 10:45'
labels:
  - connectors
  - linkedin
  - newsletters
milestone: in-progress
dependencies: []
ordinal: 98300
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Newsletters como posts ARTICLE con aprobación humana para el conector de LinkedIn (`panel/src/linkedin.ts`):

**Toggle `linkedin_newsletters` (DEFAULT_OFF):**
- `isLinkedInNewslettersEnabled()` con override por `getFeatureOverride`, después de `isLinkedInVideoAttributionEnabled`.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Newsletters (artículos) de LinkedIn").

**Flujo HITL (patrón CW-116/120/121):**
- `requestLinkedInNewsletterApproval(account, {title, bodyHtml, articleUrl?})`: NO publica; encola ítem `review` `pending` en `social_inbox_items` (channel `linkedin`, resumen = bodyHtml sin tags, 200 chars; `articleUrl` opcional).
- `publishApprovedLinkedInNewsletter(accessToken, authorUrn, reviewItemId)`: valida ítem (channel/item_type/status pending → 'La solicitud ya fue procesada'), publica con `POST /v2/ugcPosts` `shareMediaCategory: ARTICLE` (media con title/description/`originalUrl` si hay), headers `LinkedIn-Version: 202609` + `X-Restli-Protocol-Version`, devuelve el URN `x-restli-id`, marca ítem `replied`.

Ambas funciones gatean con error "Activalo desde Módulos" cuando el toggle está OFF. La publicación como ARTICLE requiere los permisos de escritura habituales (`w_member_social` / `w_organization_social`).

**Limitación del proveedor (clave del owner):** LinkedIn no expone API pública para mensajes directos (DMs) — su API de mensajería es partner-only. Es una imposibilidad técnica del proveedor, no deuda del panel; documentado como tal en guía y wizard.

**Wizard:** paso `cw122-newsletters` antes del paso `test` en `src/wizards/linkedin.ts` (infoBox warning de publicación tras aprobación + infoBox de limitación de DMs + officialLink a Share on LinkedIn).

**Tests:** `src/linkedin.test.ts` +7 en describe `'LinkedIn CW-122: newsletters con aprobación HITL'` (mock de fetch global + bandeja sqlite real): toggle OFF/ON, request OFF error, request validación título/cuerpo vacíos, request ON encola pending sin fetch, publish ON con body ARTICLE (title/description/originalUrl) + `replied`, publish sin `article_url` omite `originalUrl`, ítem procesado/inexistente rechazado, publish OFF error. 22 pass / 0 fail (15 baseline + 7 CW-122).

**Docs:** `docs/guides/LINKEDIN_SETUP.md` (sección "Newsletters con aprobación humana (CW-122)" con el flujo encolar→aprobar→publicar + sección "Limitaciones conocidas" con los DMs sin API pública como imposibilidad técnica del proveedor; +2 filas troubleshooting: activar desde Módulos y permisos de escritura para ARTICLE; `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Verificación:** `bun test src/linkedin.test.ts src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 90 pass / 0 fail (22 linkedin + 68 resto, consistente con los 93 de CW-121 reemplazando twitter.test.ts por linkedin.test.ts). `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
