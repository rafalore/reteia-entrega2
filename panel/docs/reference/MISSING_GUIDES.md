---
title: MISSINGGUIDES — Rutas Sin Guía Dedicada
description: Las siguientes rutas no tienen guía exclusiva pero están bien cubiertas por guías relacionadas:
audience: developer
tags: [reference, missing, guides, missingguides, rutas, sin]
last_verified: 2026-09-04
status: draft
---
> [!WARNING]
> Rutas principales del panel que **no tienen una guía de usuario dedicada** en `panel/docs/guides/`.
> Se identificaron a partir de `panel/src/index.ts` y los módulos de rutas registrados desde allí, cruzados con `panel/src/help.ts`.

# 📋 MISSING_GUIDES — Rutas sin guía dedicada

| Ruta | Help topic | ¿Por qué falta? | Sugerencia de guía a crear |
|---|---|---|---|
| `/admin/settings` | `settings` | No existe `SETTINGS.md`; la config general se cubre parcialmente con wizards y guías por proveedor. | `SETTINGS.md` — panel de configuración general, categorías y navegación. |
| `/admin/settings/content-providers` | — | Vista padre de proveedores de contenido; solo existen guías de plagiarism y research. | `CONTENT_PROVIDERS.md` — overview, activación y proveedores soportados. |
| `/admin/notifications` | — | No hay guía del centro de notificaciones. | `NOTIFICATIONS.md` — notificaciones en app, marcar como leídas y preferencias. |
| `/admin/email`, `/admin/email/*` | — | Configuración de notificaciones por email (suscripciones, reportes) no está documentada. | `EMAIL_NOTIFICATIONS.md` — suscripciones a eventos y reportes programados. |
| `/admin/review` | `review` | No existe una guía del listado de borradores en revisión y flujo de aprobación. | `REVIEW_WORKFLOW.md` — estados, filtros, aprobación editor/admin y rechazo. |
| `/admin/bulk-schedule` | — | Programación masiva por CSV no tiene guía. | `BULK_SCHEDULE.md` — formato CSV, preview, confirmación y errores comunes. |
| `/admin/crosspost` | — | Crossposting no tiene guía. | `CROSSPOST.md` — generar variantes y publicar en múltiples redes. |
| `/admin/accounts`, `/admin/community` | `accounts` | No hay guía general del hub de cuentas sociales. | `SOCIAL_ACCOUNTS.md` — conectar, testear, renovar y desconectar cuentas. |
| `/admin/best-time-to-post` | — | El heatmap de mejores horarios no está documentado. | `BEST_TIME_TO_POST.md` — interpretar el heatmap y aplicar recomendaciones. |
| `/admin/listening`, `/admin/listening/*` | — | Social listening no tiene guía. | `SOCIAL_LISTENING.md` — crear consultas, importar menciones y análisis de sentimiento. |
| `/admin/agents`, `/admin/agents/*`, `/admin/agents/workflows/*` | `prompts` | Los agentes IA y sus workflows no tienen guía de usuario. | `AI_AGENTS.md` — crear tareas, aprobar/rechazar acciones y memoria. |
| `/admin/campaigns`, `/admin/campaigns/*` | — | Las campañas de marketing no tienen guía. | `CAMPAIGNS.md` — crear campañas, generar posts y gestionar estado. |
| `/admin/blog`, `/admin/blog/*` | — | El gestor de posts del blog no tiene guía. | `BLOG_MANAGER.md` — crear, editar y publicar posts en el blog propio. |
| `/admin/websites`, `/admin/websites/*` | — | Sitios/destinos de publicación no tienen guía. | `WEBSITES.md` — agregar sitios, testear conexión y site por defecto. |
| `/admin/socialcore-kit`, `/admin/socialcore-kit/*` | — | Socialcore Kit no tiene guía. | `SOCIALCORE_KIT.md` — crear campañas, assets y revisión. |
| `/admin/reports/narrative`, `/admin/reports/narrative/*` | — | Reportes narrativos no tienen guía. | `NARRATIVE_REPORTS.md` — generar y enviar reportes narrativos por email. |
| `/admin/webhooks`, `/admin/webhooks/*` | — | Webhooks salientes no tienen guía. | `WEBHOOKS.md` — configurar endpoints, eventos y testing. |

---

## Rutas cubiertas indirectamente

Las siguientes rutas no tienen guía exclusiva pero están bien cubiertas por guías relacionadas:

| Ruta | Guía relacionada | Notas |
|---|---|---|
| `/admin/profile` | [`USERS_AND_ROLES.md`](/admin/help/guides/USERS_AND_ROLES.md) | Cambio de contraseña propia; se menciona en la guía de seguridad. |
| `/admin/image-gallery` | [`GENERATE_IMAGE.md`](/admin/help/guides/GENERATE_IMAGE.md) | Galería de imágenes generadas. |
| `/admin/review/:id/repurpose` | [`REPURPOSING.md`](/admin/help/guides/REPURPOSING.md) | Acceso desde el detalle de un borrador. |
| `/admin/google-business/:id/reviews` | [`REVIEW_MANAGEMENT.md`](/admin/help/guides/REVIEW_MANAGEMENT.md) | Reseñas accesibles también desde GBP. |

---

> [!TIP]
> Para ver el mapa completo de rutas con guía asociada, consultá [`ROUTE_MAP.md`](/admin/help/reference/ROUTE_MAP.md).
