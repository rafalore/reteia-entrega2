---
id: CW-173
title: 'Wizard de 5 pasos para "Lanzar": preview por red, imagen por destino, calendario embebido e integración en Asistentes'
status: Done
assignee: []
created_date: '2026-10-20 21:00'
labels: [crosspost, email, scheduler, ux, images, calendar, cw-173]
milestone: m-0
dependencies: [CW-172]
ordinal: 17300
---

# Contexto

Pedido de Rafael ("mejora lanzar para q de ahi diseñemos", opciones 1-4
marcadas): convertir la ventana "Lanzar" en un wizard y sumar:
vista previa con formato real por red, imagen por destino (galería/subir/
generar IA), modo wizard paso a paso y calendario con reprogramación.

Investigación previa (inventario) determinó dos limitaciones de fondo:
las publicaciones no soportaban imagen propia (solo heredaban
`drafts.hero_image`) y las campañas de email no tenían imagen de header.

# Cambios

## Backend
- Migración idempotente (`scripts/migrate.ts`): `publications.image_path`
  y `email_campaigns.header_image`.
- `db.ts`: `Publication.image_path`, `createPublication({imagePath})`,
  `updatePublicationImagePath`, `EmailCampaign.header_image`,
  `createEmailCampaign({headerImage})`.
- `crosspost.ts`: `launchConfirmSchema` acepta `image_path` por variante
  y `header_image` en el bloque `email` (retrocompatible).
- `index.ts` (`/admin/api/launch/confirm`): el draft hijo por variante usa
  `variant.image_path` como hero_image y la publication guarda `image_path`.
- `publishScheduledPosts` y `publishCrosspostVariant`: `publications.image_path`
  pisa la imagen del draft cuando existe.
- `email-sender.ts`: `renderCampaignBody(draft, headerImage)` inyecta el
  header con URL resuelta vía `resolveCampaignHeaderImageUrl`.
- `social-intel/calendar.ts`: `getCalendarItems` incluye campañas de email
  agendadas (`item_kind='email'`); `getCalendarItemById` las excluye del
  drag&drop de publicaciones.
- `index.ts`: endpoint JSON `GET /admin/api/image-gallery` (permiso
  `image.view`); el SELECT de drafts de `/admin/launch` incluye `hero_image`.

## Frontend (views.ts — launchPage reescrita)
- Wizard de 5 pasos con barra de progreso:
  1. Borrador (select con miniatura hero_image).
  2. Destinos (checkboxes por cuenta/website) + email opcional.
  3. Diseño: tarjetas `.wiz-card` estilo red (linkedin/x/facebook/instagram/
     blog/genérico), texto editable con contador contra max_length,
     imagen por destino (galería/subir/generar IA).
  4. Cuándo: ahora/agendar + datetime + mini-calendario embebido con
     drag&drop (reusa `/admin/api/social/calendar` y `calendar/:id/move`).
  5. Confirmar: resumen + resultados por destino.
- CSS nuevo con prefijo `wiz-`; firma `launchPage` intacta; ids heredados
  (`launch-email-*`, `launch-date`, `launch-time`) preservados para
  compatibilidad de tests.

## Asistentes
- `/admin/wizards`: tarjeta "Lanzar campaña" (`data-hub-card="launch"`,
  orden 16) como cierre del flujo sugerido.

# Tests
- `src/launch-wizard-backend.test.ts` (12): migración idempotente, schema
  retrocompatible, confirm end-to-end con image_path/header_image,
  renderCampaignBody, calendario con email, tarjeta en /admin/wizards.
- `src/launch-wizard-view.test.ts` (8): pasos, selects, endpoints, canales.
- `test-state.test.ts`: 243 → 245 archivos. Sectores social: +
  `launch-wizard-backend`, `launch-wizard-view`.

# Verificación
- `bun test` archivos afectados: 34 pass / 0 fail; test-state 12 pass.
- `bun run build` OK. Migración corrida en producción (`panel.db`).
- Servicio reiniciado: `/admin/login` 200, `/admin/launch` y
  `/admin/wizards` 302 sin sesión (correcto).
