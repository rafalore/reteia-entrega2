---
title: ROUTEMAP — Rutas Del Panel → Guías
description: Documentación técnica de Reteia.
audience: developer
tags: [reference, route, map, routemap, rutas, panel]
last_verified: 2026-10-21
status: draft
---
> [!INFO]
> Mapa 1:1 de rutas principales del panel (`panel/src/index.ts` y módulos registrados desde allí) con su guía de usuario y su tema de ayuda (`panel/src/help.ts`).
> Las rutas puramente de API, archivos estáticos, webhooks externos y health-checks no se incluyen.

# 🗺️ ROUTE_MAP — Rutas del panel → Guías

## Acceso y dashboard

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/` | [`GETTING_STARTED.md`](/admin/help/guides/GETTING_STARTED.md) | — | Redirige a `/admin` o `/admin/login`. |
| `/admin/login` | [`LOGIN_AND_2FA.md`](/admin/help/guides/LOGIN_AND_2FA.md) | — | Login con protección anti fuerza bruta y honeypot. |
| `/admin/setup-2fa` | [`LOGIN_AND_2FA.md`](/admin/help/guides/LOGIN_AND_2FA.md) | — | Configuración inicial de 2FA. |
| `/admin` | [`GETTING_STARTED.md`](/admin/help/guides/GETTING_STARTED.md) | `getting-started` | Dashboard principal con resumen de IA. |
| `/admin/search` | [`INDEX.md`](/admin/help/guides/INDEX.md) | — | Búsqueda global de documentación. |
| `/admin/help`, `/admin/docs`, `/admin/docs/*` | [`INDEX.md`](/admin/help/guides/INDEX.md) / [`PRODUCT_TOUR.md`](/admin/help/guides/PRODUCT_TOUR.md) | `product-tour` | Centro de ayuda, tour interactivo y guías. |

## Configuración general

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/wizards`, `/admin/wizard/:id` | [`wizards.md`](/admin/help/guides/wizards.md) | `wizards` | Wizards paso a paso de configuración. |
| `/admin/brand`, `/admin/brand/*` | [`BRAND_SETUP.md`](/admin/help/guides/BRAND_SETUP.md) | `brand` | Identidad, logo, colores y preview de email. |
| `/admin/settings` | [`SETTINGS_PANEL.md`](/admin/help/guides/SETTINGS_PANEL.md) | `settings` | Panel principal de configuración (redirige a `/admin/settings-panel`). |
| `/admin/settings-panel` | [`SETTINGS_PANEL.md`](/admin/help/guides/SETTINGS_PANEL.md) / [`config-hub.md`](/admin/help/config-hub.md) | `settings` | Hub de configuración: 7 carpetas, 17 tarjetas, buscador y modo Simple/Avanzado. |
| `/admin/settings/linkedin-app` | [`linkedin.md`](/admin/help/linkedin.md) | — | Credenciales de la app de LinkedIn Developers (Client ID y secret). |
| `/admin/settings/llm` | [`LLM_SETUP.md`](/admin/help/guides/LLM_SETUP.md) | `llm-config` | Proveedores de lenguaje. |
| `/admin/settings/guardrails` | [`GUARDRAILS.md`](/admin/help/guides/GUARDRAILS.md) | — | Configuración de guardrails de prompts. |
| `/admin/settings/slack` | [`SLACK_NOTIFICATIONS.md`](/admin/help/guides/SLACK_NOTIFICATIONS.md) | — | Notificaciones opcionales a Slack. |
| `/admin/settings/mcp` | [`mcp-sgchat.md`](/admin/help/guides/mcp-sgchat.md) | — | Servidor MCP y herramientas permitidas. |
| `/admin/settings/updates`, `/admin/ops/releases` | [`UPDATES.md`](/admin/help/guides/UPDATES.md) | `updates` | Actualizaciones con firma y rollback. |
| `/admin/settings/content-providers` | *falta guía* | — | Vista general de proveedores de contenido. |
| `/admin/settings/content-providers/plagiarism` | [`PLAGIARISM.md`](/admin/help/guides/PLAGIARISM.md) | `plagiarism` | Configuración de proveedores de plagiarism. |
| `/admin/settings/content-providers/research` | [`RESEARCH_CITATIONS.md`](/admin/help/guides/RESEARCH_CITATIONS.md) | `research-citations` | Configuración de proveedores de investigación. |
| `/admin/email-configs`, `/admin/email-configs/*` (legacy: `/admin/settings/email-providers*`, redirige) | [`EMAIL_CHANNEL.md`](/admin/help/guides/EMAIL_CHANNEL.md) | — | Proveedores de envío de email. |
| `/admin/server-settings`, `/admin/server-settings/*` | [`SERVER_SETTINGS.md`](/admin/help/guides/SERVER_SETTINGS.md) | `server-settings` | Release server y canal de updates. |
| `/admin/image-configs`, `/admin/image-configs/*` | [`IMAGE_AI_SETUP.md`](/admin/help/guides/IMAGE_AI_SETUP.md) | `llm-config` | Configuración de IA de imágenes. |
| `/admin/video-configs`, `/admin/video-configs/*` | [`VIDEO_AI_SETUP.md`](/admin/help/guides/VIDEO_AI_SETUP.md) | `llm-config` | Configuración de IA de video. |
| `/admin/audio-configs`, `/admin/audio-configs/*` | [`AUDIO_AI_SETUP.md`](/admin/help/guides/AUDIO_AI_SETUP.md) | `llm-config` | Configuración de IA de audio. |
| `/admin/prompts`, `/admin/prompts/*` | [`MASTER_PROMPT.md`](/admin/help/guides/MASTER_PROMPT.md) | `prompts` | Gestión de prompts maestros. |

## Seguridad, usuarios y licencias

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/security`, `/admin/security/events`, `/admin/security/scan` | [`SECURITY.md`](/admin/help/guides/SECURITY.md) / [`SECURITY_SCAN.md`](/admin/help/guides/SECURITY_SCAN.md) | `security` | Eventos de seguridad y escáner de dependencias. |
| `/admin/audit-logs` | [`SECURITY.md`](/admin/help/guides/SECURITY.md) | `security` | Auditoría de acciones de usuarios. |
| `/admin/users`, `/admin/users/*`, `/admin/roles`, `/admin/roles/*`, `/admin/profile` | [`USERS_AND_ROLES.md`](/admin/help/guides/USERS_AND_ROLES.md) | `security` | Usuarios, roles y perfil propio. |
| `/admin/license`, `/admin/license/*` | [`LICENSE_MANAGEMENT.md`](/admin/help/guides/LICENSE_MANAGEMENT.md) | `license` | Activación y estado de licencias. |

## Generación de contenido y assets

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/omni`, `/admin/omni/*` | [`GENERATE_CONTENT.md`](/admin/help/guides/GENERATE_CONTENT.md) / [`OMNICHANNEL.md`](/admin/help/guides/OMNICHANNEL.md) | — | Centro omnicanal: tabs Crear, Kit de lanzamiento, Reutilizar y Plantillas; borradores en `/admin/omni/drafts`. La ruta vieja `/admin/generate` redirige acá. |
| `/admin/generate-image`, `/admin/image-gallery` | [`GENERATE_IMAGE.md`](/admin/help/guides/GENERATE_IMAGE.md) | — | Generación y galería de imágenes. |
| `/admin/image-editor`, `/admin/image-editor/*` | [`IMAGE_EDITOR.md`](/admin/help/guides/IMAGE_EDITOR.md) | — | Editor de imágenes por capas. |
| `/admin/video`, `/admin/video/*` | [`GENERATE_VIDEO.md`](/admin/help/guides/GENERATE_VIDEO.md) | — | Generación de video desde imágenes. |
| `/admin/video-projects`, `/admin/video-projects/*` | [`VIDEO_POST_PRODUCTION.md`](/admin/help/guides/VIDEO_POST_PRODUCTION.md) | — | Proyectos de video y post-producción. |
| `/admin/audio-jobs`, `/admin/audio-jobs/*` | [`AUDIO_GENERATION.md`](/admin/help/guides/AUDIO_GENERATION.md) | — | Generación de audio y voice-over. |
| `/admin/assets`, `/admin/assets/*`, `/admin/media/upload` | [`MEDIA_UPLOAD.md`](/admin/help/guides/MEDIA_UPLOAD.md) | `assets` | Biblioteca de assets y subida manual. |
| `/admin/drafts/new` | [`EDITOR.md`](/admin/help/guides/EDITOR.md) | — | Editor WYSIWYG para borradores manuales. |

## Revisión, aprobación y publicación

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/review` | *falta guía* | `review` | Listado de borradores en revisión. |
| `/admin/review/:id` | [`COLLISION_LOCKS.md`](/admin/help/guides/COLLISION_LOCKS.md) | `collision-locks` | Detalle/editor de borrador con bloqueos de equipo. |
| `/admin/review/:id/repurpose` | [`REPURPOSING.md`](/admin/help/guides/REPURPOSING.md) | `repurposing` | Generar variantes desde un borrador. |
| `/admin/repurpose` | [`REPURPOSING.md`](/admin/help/guides/REPURPOSING.md) | `repurposing` | Flujo standalone de repurposing. |
| `/admin/ab-tests`, `/admin/ab-tests/*` | [`AB_TESTING.md`](/admin/help/guides/AB_TESTING.md) | `engagement-predictor` | Tests A/B y predicción de engagement. |
| `/admin/publications`, `/admin/publications/*` | [`PUBLISH_CONTENT.md`](/admin/help/guides/PUBLISH_CONTENT.md) | `publish` | Histórico de publicaciones. |
| `/admin/publish/:id` | [`PUBLISH_CONTENT.md`](/admin/help/guides/PUBLISH_CONTENT.md) | `publish` | Publicar un borrador aprobado. |
| `/admin/bulk-schedule` | *falta guía* | — | Programación masiva por CSV. |
| `/admin/crosspost` | *falta guía* | — | Variantes de crossposting entre redes. |
| `/admin/deploy` | [`DEPLOY.md`](/admin/help/guides/DEPLOY.md) | `deploy` | Build/deploy del sitio; también publica contenido desde la misma pantalla. |
| `/admin/recycling`, `/admin/recycling/*` | [`CONTENT_RECYCLING.md`](/admin/help/guides/CONTENT_RECYCLING.md) | — | Cola de republicación evergreen. |

## Redes sociales

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/accounts`, `/admin/community` | *falta guía* | `accounts` | Hub de cuentas sociales. Ver guías por red. |
| `/admin/linkedin/*` | [`LINKEDIN_SETUP.md`](/admin/help/guides/LINKEDIN_SETUP.md) | `accounts` | Conexión, productos y diagnósticos de LinkedIn. |
| `/admin/twitter/*` | [`TWITTER_SETUP.md`](/admin/help/guides/TWITTER_SETUP.md) | `accounts` | Conexión y gestión de X/Twitter. |
| `/admin/facebook/*` | [`FACEBOOK_SETUP.md`](/admin/help/guides/FACEBOOK_SETUP.md) | `accounts` | Conexión y gestión de Facebook Pages. |
| `/admin/instagram/*` | [`INSTAGRAM_SETUP.md`](/admin/help/guides/INSTAGRAM_SETUP.md) | `accounts` | Conexión de Instagram Business. |
| `/admin/bluesky/*` | [`BLUESKY_SETUP.md`](/admin/help/guides/BLUESKY_SETUP.md) | `accounts` | Conexión de Bluesky. |
| `/admin/tiktok/*` | [`TIKTOK_SETUP.md`](/admin/help/guides/TIKTOK_SETUP.md) | `accounts` | Conexión de TikTok. |
| `/admin/pinterest/*` | [`PINTEREST_SETUP.md`](/admin/help/guides/PINTEREST_SETUP.md) | `accounts` | Conexión de Pinterest. |
| `/admin/google-business/*` | [`GOOGLE_BUSINESS_SETUP.md`](/admin/help/guides/GOOGLE_BUSINESS_SETUP.md) | `accounts` | Google Business Profile y publicación local. |
| `/admin/reviews`, `/admin/reviews/*` | [`REVIEW_MANAGEMENT.md`](/admin/help/guides/REVIEW_MANAGEMENT.md) | — | Dashboard unificado de reseñas. |
| `/admin/youtube/*` | [`YOUTUBE_SETUP.md`](/admin/help/guides/YOUTUBE_SETUP.md) | `accounts` | Conexión y métricas de YouTube. |
| `/admin/threads/*` | [`THREADS_SETUP.md`](/admin/help/guides/THREADS_SETUP.md) | `accounts` | Conexión de Threads. |
| `/admin/mastodon/*` | [`MASTODON_SETUP.md`](/admin/help/guides/MASTODON_SETUP.md) | `accounts` | Conexión de Mastodon. |

## Inbox, listening y RSS

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/inbox`, `/admin/inbox/:id`, `/admin/social/inbox` | [`UNIFIED_INBOX.md`](/admin/help/guides/UNIFIED_INBOX.md) | `collision-locks` | Inbox unificado de mensajes sociales. |
| `/admin/listening`, `/admin/listening/*` | *falta guía* | — | Consultas y menciones de social listening. |
| `/admin/rss`, `/admin/rss/*` | [`RSS_AUTO_POSTING.md`](/admin/help/guides/RSS_AUTO_POSTING.md) | — | Feeds RSS y generación de borradores. |

## Publicidad pagada (Ads)

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/onboarding/ads` | [`ads.md`](/admin/help/guides/ads.md) | `ads` | Wizard de onboarding para Ads. |
| `/admin/ad-accounts`, `/admin/ad-accounts/*` | [`ads.md`](/admin/help/guides/ads.md) | `ads` | Cuentas publicitarias conectadas. |
| `/admin/ads`, `/admin/ads/*` | [`ads.md`](/admin/help/guides/ads.md) | `ads` | Campañas, adsets, audiencias, creativos, ads y métricas. |
| `/admin/ad-comments`, `/admin/ad-comments/*` | [`AD_COMMENTS_SYNC.md`](/admin/help/guides/AD_COMMENTS_SYNC.md) | `ads` | Sincronización y respuesta de comentarios de ads. |

## Analytics, hashtags y competencia

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/analytics`, `/admin/analytics/*` | [`ANALYTICS.md`](/admin/help/guides/ANALYTICS.md) | `analytics` | Métricas, metas, alertas y exportaciones. |
| `/admin/best-time-to-post` | *falta guía* | — | Heatmap de mejores horarios. |
| `/admin/hashtags`, `/admin/hashtags/*` | [`HASHTAGS.md`](/admin/help/guides/HASHTAGS.md) | — | Biblioteca y sugerencia de hashtags. |
| `/admin/competitors`, `/admin/competitors/*` | [`COMPETITOR_BENCHMARK.md`](/admin/help/guides/COMPETITOR_BENCHMARK.md) | — | Benchmarking de competidores. |
| `/admin/utm`, `/admin/utm/*` | [`UTM_ROI.md`](/admin/help/guides/UTM_ROI.md) | — | UTM builder y tracking de ROI. |

## Marketing, influencers y landing

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/marketing/case-studies` | [`CASE_STUDIES.md`](/admin/help/guides/CASE_STUDIES.md) | `case-studies` | Casos de éxito y testimonios. |
| `/admin/influencers`, `/admin/influencers/*` | [`INFLUENCER_CRM.md`](/admin/help/guides/INFLUENCER_CRM.md) | — | CRM de influencers y colaboraciones. |
| `/admin/advocacy`, `/admin/advocacy/*`, `/advocacy/*` | [`EMPLOYEE_ADVOCACY.md`](/admin/help/guides/EMPLOYEE_ADVOCACY.md) | — | Employee advocacy. |
| `/admin/link-in-bio`, `/admin/link-in-bio/*`, `/bio/:slug` | [`LINK_IN_BIO.md`](/admin/help/guides/LINK_IN_BIO.md) | — | Microsites link-in-bio. |
| `/admin/blog`, `/admin/blog/*` | *falta guía* | — | Gestión de posts del blog. |
| `/admin/websites`, `/admin/websites/*` | *falta guía* | — | Sitios/destinos de publicación. |
| `/admin/socialcore-kit`, `/admin/socialcore-kit/*` | [`SOCIALCORE_KIT.md`](/admin/help/guides/SOCIALCORE_KIT.md) | — | Kit de lanzamiento de campañas. El GET de `/admin/socialcore-kit` redirige al tab Kit del centro omnicanal (`/admin/omni?tab=kit`). |

## Investigación, SEO y gramática

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/research`, `/admin/research/*` | [`RESEARCH_CITATIONS.md`](/admin/help/guides/RESEARCH_CITATIONS.md) | `research-citations` | Trabajos de investigación. |
| `/admin/research-advisor`, `/admin/research-advisor/*` | [`RESEARCH_CITATIONS.md`](/admin/help/guides/RESEARCH_CITATIONS.md) | `research-citations` | Asesor de investigación con HITL. |
| `/admin/plagiarism`, `/admin/plagiarism/*` | [`PLAGIARISM.md`](/admin/help/guides/PLAGIARISM.md) | `plagiarism` | Verificación de originalidad. |
| `/admin/seo-assistant`, `/admin/seo-assistant/*`, `/admin/seo-settings` | [`SEO_ASSISTANT.md`](/admin/help/guides/SEO_ASSISTANT.md) | `seo-assistant` | Asistente SEO y su configuración. |
| `/admin/grammar-config`, `/admin/grammar-config/*` | [`GRAMMAR.md`](/admin/help/guides/GRAMMAR.md) | `grammar` | Corrector gramatical. |
| `/admin/brand-voice`, `/admin/brand-voice/*` | [`BRAND_VOICE.md`](/admin/help/guides/BRAND_VOICE.md) | `brand-voice` | Perfiles de voz de marca. |
| `/admin/content-templates`, `/admin/content-templates/*` | [`CONTENT_TEMPLATES.md`](/admin/help/guides/CONTENT_TEMPLATES.md) | `content-templates` | Biblioteca de plantillas. |

## Canales y extensiones

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/email-configs`, `/admin/email-configs/*` | [`EMAIL_CHANNEL.md`](/admin/help/guides/EMAIL_CHANNEL.md) | `email-channel` | Proveedores del canal de email. |
| `/admin/wordpress-sites`, `/admin/wordpress-sites/*` | [`WORDPRESS_CONNECTOR.md`](/admin/help/guides/WORDPRESS_CONNECTOR.md) | `wordpress-connector` | Sitios WordPress conectados. |
| `/admin/extension`, `/admin/extension/*` | [`BROWSER_EXTENSION.md`](/admin/help/guides/BROWSER_EXTENSION.md) | — | Extensión de navegador. |

## Agentes, campañas y notificaciones

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/agents`, `/admin/agents/*`, `/admin/agents/workflows/*` | *falta guía* | `prompts` | Tareas y flujos de agentes IA. |
| `/admin/campaigns`, `/admin/campaigns/*` | *falta guía* | — | Campañas de marketing. |
| `/admin/notifications`, `/admin/notifications/*` | *falta guía* | — | Centro de notificaciones. |
| `/admin/email`, `/admin/email/*` | [`EMAIL_CHANNEL.md`](/admin/help/guides/EMAIL_CHANNEL.md) | — | Redirige a `/admin/email-configs` (configuración de notificaciones por email). |
| `/admin/reports/narrative`, `/admin/reports/narrative/*` | *falta guía* | — | Reportes narrativos automáticos. |
| `/admin/webhooks`, `/admin/webhooks/*` | *falta guía* | — | Webhooks salientes. |

## Releases y updates

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/ops/releases`, `/admin/ops/releases/*` | [`UPDATES.md`](/admin/help/guides/UPDATES.md) | `ops` | ABM de releases del panel. |

---

> [!TIP]
> Si una ruta aparece como *falta guía*, el detalle está en [`MISSING_GUIDES.md`](/admin/help/reference/MISSING_GUIDES.md).
