---
title: MISSINGGUIDES — Rutas Sin Guía Dedicada
description: Las siguientes rutas no tienen guía exclusiva pero están bien cubiertas por guías relacionadas:
audience: user
tags: [guides, missing, missingguides, rutas, sin, guia]
last_verified: 2026-09-04
status: draft
---
> [!WARNING]
> **Este documento es histórico.** Lista rutas que no tenían guía dedicada al momento del relevamiento (basado en `panel/src/index.ts` y `panel/src/help.ts`).
> **La mayoría de las guías sugeridas ya fueron creadas** (ver columna «Guía»): la fuente de verdad actual es [`ROUTE_MAP.md`](ROUTE_MAP.md). Solo las filas sin enlace siguen siendo gaps reales.

# 📋 MISSING_GUIDES — Rutas sin guía dedicada

| Ruta | Help topic | ¿Por qué faltaba? (histórico) | Guía |
|---|---|---|---|
| `/admin/settings` | `settings` | No existe `SETTINGS.md`; la config general se cubre parcialmente con wizards y guías por proveedor. | [SETTINGS_PANEL.md](SETTINGS_PANEL.md) — creada. |
| `/admin/settings/content-providers` | — | Vista padre de proveedores de contenido; solo existen guías de plagiarism y research. | [CONTENT_PROVIDERS.md](CONTENT_PROVIDERS.md) — creada. |
| `/admin/notifications` | — | No hay guía del centro de notificaciones. | `NOTIFICATIONS.md` — notificaciones en app, marcar como leídas y preferencias. |
| `/admin/email`, `/admin/email/*` | — | Configuración de notificaciones por email (suscripciones, reportes) no está documentada. | `EMAIL_NOTIFICATIONS.md` — suscripciones a eventos y reportes programados. |
| `/admin/review` | `review` | No existe una guía del listado de borradores en revisión y flujo de aprobación. | [REVIEW_WORKFLOW.md](REVIEW_WORKFLOW.md) — creada. |
| `/admin/bulk-schedule` | — | Programación masiva por CSV no tiene guía. | [BULK_SCHEDULE.md](BULK_SCHEDULE.md) — creada. |
| `/admin/crosspost` | — | Crossposting no tiene guía. | [CROSSPOST.md](CROSSPOST.md) — creada. |
| `/admin/accounts`, `/admin/community` | `accounts` | No hay guía general del hub de cuentas sociales. | [SOCIAL_ACCOUNTS.md](SOCIAL_ACCOUNTS.md) — creada. |
| `/admin/best-time-to-post` | — | El heatmap de mejores horarios no está documentado. | [BEST_TIME_TO_POST.md](BEST_TIME_TO_POST.md) — creada. |
| `/admin/listening`, `/admin/listening/*` | — | Social listening no tiene guía. | [SOCIAL_LISTENING.md](SOCIAL_LISTENING.md) — creada. |
| `/admin/agents`, `/admin/agents/*`, `/admin/agents/workflows/*` | `prompts` | Los agentes IA y sus workflows no tienen guía de usuario. | [AI_AGENTS.md](AI_AGENTS.md) — creada. |
| `/admin/campaigns`, `/admin/campaigns/*` | — | Las campañas de marketing no tienen guía. | [CAMPAIGNS.md](CAMPAIGNS.md) — creada. |
| `/admin/blog`, `/admin/blog/*` | — | El gestor de posts del blog no tiene guía. | [BLOG_MANAGER.md](BLOG_MANAGER.md) — creada. |
| `/admin/websites`, `/admin/websites/*` | — | Sitios/destinos de publicación no tienen guía. | [WEBSITES_CONNECTOR.md](WEBSITES_CONNECTOR.md) — creada. |
| `/admin/socialcore-kit`, `/admin/socialcore-kit/*` | — | Socialcore Kit no tiene guía. | [SOCIALCORE_KIT.md](SOCIALCORE_KIT.md) — creada. |
| `/admin/reports/narrative`, `/admin/reports/narrative/*` | — | Reportes narrativos no tienen guía. | [NARRATIVE_REPORTS.md](NARRATIVE_REPORTS.md) — creada. |
| `/admin/webhooks`, `/admin/webhooks/*` | — | Webhooks salientes no tienen guía. | [WEBHOOKS_INBOUND.md](WEBHOOKS_INBOUND.md) — creada. |

---

## Rutas cubiertas indirectamente

Las siguientes rutas no tienen guía exclusiva pero están bien cubiertas por guías relacionadas:

| Ruta | Guía relacionada | Notas |
|---|---|---|
| `/admin/profile` | [`USERS_AND_ROLES.md`](USERS_AND_ROLES.md) | Cambio de contraseña propia; se menciona en la guía de seguridad. |
| `/admin/image-gallery` | [`GENERATE_IMAGE.md`](GENERATE_IMAGE.md) | Galería de imágenes generadas. |
| `/admin/review/:id/repurpose` | [`REPURPOSING.md`](REPURPOSING.md) | Acceso desde el detalle de un borrador. |
| `/admin/google-business/:id/reviews` | [`REVIEW_MANAGEMENT.md`](REVIEW_MANAGEMENT.md) | Reseñas accesibles también desde GBP. |

---

> [!TIP]
> Para ver el mapa completo de rutas con guía asociada, consultá [`ROUTE_MAP.md`](ROUTE_MAP.md).
