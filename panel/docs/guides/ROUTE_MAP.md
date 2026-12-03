---
title: ROUTEMAP — Rutas Del Panel → Guías
description: Documentación técnica de Reteia.
audience: user
tags: [guides, route, map, routemap, rutas, panel]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Mapa 1:1 de rutas principales del panel (`panel/src/index.ts` y módulos registrados desde allí) con su guía de usuario y su tema de ayuda (`panel/src/help.ts`).
> Las rutas puramente de API, archivos estáticos, webhooks externos y health-checks no se incluyen.

# 🗺️ ROUTE_MAP — Rutas del panel → Guías

## Acceso y dashboard

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/` | [`GETTING_STARTED.md`](GETTING_STARTED.md) | — | Redirige a `/admin` o `/admin/login`. |
| `/admin/login` | [`LOGIN_AND_2FA.md`](LOGIN_AND_2FA.md) | — | Login con protección anti fuerza bruta y honeypot. |
| `/admin/setup-2fa` | [`LOGIN_AND_2FA.md`](LOGIN_AND_2FA.md) | — | Configuración inicial de 2FA. |
| `/admin` | [`GETTING_STARTED.md`](GETTING_STARTED.md) | `getting-started` | Dashboard principal con resumen de IA. |
| `/admin/search` | [`INDEX.md`](INDEX.md) | — | Búsqueda global de documentación. |
| `/admin/help`, `/admin/docs`, `/admin/docs/*` | [`INDEX.md`](INDEX.md) / [`PRODUCT_TOUR.md`](PRODUCT_TOUR.md) | `product-tour` | Centro de ayuda, tour interactivo y guías. |

## Configuración general

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/wizards`, `/admin/wizard/:id` | [`wizards.md`](wizards.md) | `wizards` | Wizards paso a paso de configuración. |
| `/admin/modules` | [`MODULOS.md`](MODULOS.md) / [`SERVICIOS_MINIMOS.md`](SERVICIOS_MINIMOS.md) | `modules` | Toggles de funciones, presets y núcleo siempre activo. |
| `/admin/brand`, `/admin/brand/*` | [`BRAND_SETUP.md`](BRAND_SETUP.md) | `brand` | Identidad, logo, colores y preview de email. |
| `/admin/settings` | [`SETTINGS_PANEL.md`](SETTINGS_PANEL.md) | `settings` | Panel principal de configuración (redirige a `/admin/settings-panel`). |
| `/admin/settings-panel` | [`SETTINGS_PANEL.md`](SETTINGS_PANEL.md) / [`config-hub.md`](../config-hub.md) | `settings` | Hub de configuración: 7 carpetas, 17 tarjetas, buscador y modo Simple/Avanzado. |
| `/admin/system` | [`config-hub.md`](../config-hub.md) | `settings` | Atajo del sidebar ("Config. avanzada") que redirige a `/admin/settings-panel#hub-sistema`. |
| `/admin/settings/linkedin-app` | [`linkedin.md`](../linkedin.md) | — | Credenciales de la app de LinkedIn Developers (Client ID y secret). |
| `/admin/settings/llm` | [`LLM_SETUP.md`](LLM_SETUP.md) | `llm-config` | Proveedores de lenguaje. |
| `/admin/settings/guardrails` | [`GUARDRAILS.md`](GUARDRAILS.md) | — | Configuración de guardrails de prompts. |
| `/admin/settings/slack` | [`SLACK_NOTIFICATIONS.md`](SLACK_NOTIFICATIONS.md) | — | Notificaciones opcionales a Slack. |
| `/admin/settings/mcp` | [`mcp-sgchat.md`](mcp-sgchat.md) | — | Servidor MCP y herramientas permitidas. |
| `/admin/settings/updates`, `/admin/ops/releases` | [`UPDATES.md`](UPDATES.md) | `updates` | Actualizaciones con firma y rollback. |
| `/admin/settings/content-providers` | [`CONTENT_PROVIDERS.md`](CONTENT_PROVIDERS.md) | — | Vista general de proveedores de contenido. |
| `/admin/settings/content-providers/plagiarism` | [`PLAGIARISM.md`](PLAGIARISM.md) | `plagiarism` | Configuración de proveedores de plagiarism. |
| `/admin/settings/content-providers/research` | [`RESEARCH_CITATIONS.md`](RESEARCH_CITATIONS.md) | `research-citations` | Configuración de proveedores de investigación. |
| `/admin/email-configs`, `/admin/email-configs/*` (legacy: `/admin/settings/email-providers*`, redirige) | [`EMAIL_CHANNEL.md`](EMAIL_CHANNEL.md) | — | Proveedores de envío de email. |
| `/admin/server-settings`, `/admin/server-settings/*` | [`SERVER_SETTINGS.md`](SERVER_SETTINGS.md) | `server-settings` | Release server y canal de updates. |
| `/admin/image-configs`, `/admin/image-configs/*` | [`IMAGE_AI_SETUP.md`](IMAGE_AI_SETUP.md) | `llm-config` | Configuración de IA de imágenes. |
| `/admin/video-configs`, `/admin/video-configs/*` | [`VIDEO_AI_SETUP.md`](VIDEO_AI_SETUP.md) | `llm-config` | Configuración de IA de video. |
| `/admin/audio-configs`, `/admin/audio-configs/*` | [`AUDIO_AI_SETUP.md`](AUDIO_AI_SETUP.md) | `llm-config` | Configuración de IA de audio. |
| `/admin/prompts`, `/admin/prompts/*` | [`MASTER_PROMPT.md`](MASTER_PROMPT.md) | `prompts` | Gestión de prompts maestros. |

## Seguridad y usuarios

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/security`, `/admin/security/events`, `/admin/security/scan` | [`SECURITY.md`](SECURITY.md) / [`SECURITY_SCAN.md`](SECURITY_SCAN.md) | `security` | Eventos de seguridad y escáner de dependencias. |
| `/admin/audit-logs` | [`SECURITY.md`](SECURITY.md) | `security` | Auditoría de acciones de usuarios. |
| `/admin/users`, `/admin/users/*`, `/admin/roles`, `/admin/roles/*`, `/admin/profile` | [`USERS_AND_ROLES.md`](USERS_AND_ROLES.md) | `security` | Usuarios, roles y perfil propio. |
| `/admin/tenants`, `/admin/tenants/*` | [`TENANT_AGENTS.md`](TENANT_AGENTS.md) | `tenants` | ABM de empresas (solo dueño): alta, edición, suspensión y reactivación; también usado por los agentes con aprobación humana. |

> [!NOTE]
> La ruta `/admin/license` se eliminó junto con el sistema de licencias. Todas las funciones están siempre habilitadas; los planes y tenants se administran en Odoo (ABM de empresas).

## Generación de contenido y assets

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/omni`, `/admin/omni/*` | [`GENERATE_CONTENT.md`](GENERATE_CONTENT.md) / [`OMNICHANNEL.md`](OMNICHANNEL.md) | — | Centro omnicanal: tabs Crear, Kit de lanzamiento, Reutilizar y Plantillas; borradores en `/admin/omni/drafts`. La ruta vieja `/admin/generate` redirige acá. |
| `/admin/generate-image`, `/admin/image-gallery` | [`GENERATE_IMAGE.md`](GENERATE_IMAGE.md) | — | Generación y galería de imágenes. |
| `/admin/image-editor`, `/admin/image-editor/*` | [`IMAGE_EDITOR.md`](IMAGE_EDITOR.md) | — | Editor de imágenes por capas. |
| `/admin/video`, `/admin/video/*` | [`GENERATE_VIDEO.md`](GENERATE_VIDEO.md) | — | Generación de video desde imágenes. |
| `/admin/video-projects`, `/admin/video-projects/*` | [`VIDEO_POST_PRODUCTION.md`](VIDEO_POST_PRODUCTION.md) | — | Proyectos de video y post-producción. |
| `/admin/audio-jobs`, `/admin/audio-jobs/*` | [`AUDIO_GENERATION.md`](AUDIO_GENERATION.md) | — | Generación de audio y voice-over. |
| `/admin/assets`, `/admin/assets/*`, `/admin/media/upload` | [`MEDIA_UPLOAD.md`](MEDIA_UPLOAD.md) | `assets` | Biblioteca de assets y subida manual. |
| `/admin/drafts/new` | [`EDITOR.md`](EDITOR.md) | — | Editor WYSIWYG para borradores manuales. |
| `/admin/content-studio`, `/admin/content-studio/*` | [`CONTENT_STUDIO.md`](CONTENT_STUDIO.md) | — | Estudio de contenido (carruseles y reels). |

## Revisión, aprobación y publicación

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/review` | [`REVIEW_WORKFLOW.md`](REVIEW_WORKFLOW.md) | `review` | Listado de borradores en revisión. |
| `/admin/review/:id` | [`COLLISION_LOCKS.md`](COLLISION_LOCKS.md) | `collision-locks` | Detalle/editor de borrador con bloqueos de equipo. |
| `/admin/review/:id/repurpose` | [`REPURPOSING.md`](REPURPOSING.md) | `repurposing` | Generar variantes desde un borrador. |
| `/admin/repurpose` | [`REPURPOSING.md`](REPURPOSING.md) | `repurposing` | Flujo standalone de repurposing. |
| `/admin/ab-tests`, `/admin/ab-tests/*` | [`AB_TESTING.md`](AB_TESTING.md) | `engagement-predictor` | Tests A/B y predicción de engagement. |
| `/admin/publications`, `/admin/publications/*` | [`PUBLISH_CONTENT.md`](PUBLISH_CONTENT.md) | `publish` | Histórico de publicaciones. |
| `/admin/publish/:id` | [`PUBLISH_CONTENT.md`](PUBLISH_CONTENT.md) | `publish` | Publicar un borrador aprobado. |
| `/admin/bulk-schedule` | [`BULK_SCHEDULE.md`](BULK_SCHEDULE.md) | — | Programación masiva por CSV. |
| `/admin/crosspost` | [`CROSSPOST.md`](CROSSPOST.md) | — | Variantes de crossposting entre redes. |
| `/admin/deploy` | [`DEPLOY.md`](DEPLOY.md) | `deploy` | Build/deploy del sitio; también publica contenido desde la misma pantalla. |
| `/admin/recycling`, `/admin/recycling/*` | [`CONTENT_RECYCLING.md`](CONTENT_RECYCLING.md) | — | Cola de republicación evergreen. |

## Redes sociales

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/accounts`, `/admin/community` | [`SOCIAL_ACCOUNTS.md`](SOCIAL_ACCOUNTS.md) | `accounts` | Hub de cuentas sociales. Ver guías por red. |
| `/admin/linkedin/*` | [`LINKEDIN_SETUP.md`](LINKEDIN_SETUP.md) | `accounts` | Conexión, productos, diagnósticos de LinkedIn y bandeja de comentarios (`/admin/linkedin/comments`). |
| `/admin/twitter/*` | [`TWITTER_SETUP.md`](TWITTER_SETUP.md) | `accounts` | Conexión y gestión de X/Twitter. |
| `/admin/facebook/*` | [`FACEBOOK_SETUP.md`](FACEBOOK_SETUP.md) | `accounts` | Conexión y gestión de Facebook Pages. |
| `/admin/instagram/*` | [`INSTAGRAM_SETUP.md`](INSTAGRAM_SETUP.md) | `accounts` | Conexión de Instagram Business. |
| `/admin/bluesky/*` | [`BLUESKY_SETUP.md`](BLUESKY_SETUP.md) | `accounts` | Conexión de Bluesky. |
| `/admin/tiktok/*` | [`TIKTOK_SETUP.md`](TIKTOK_SETUP.md) | `accounts` | Conexión de TikTok. |
| `/admin/pinterest/*` | [`PINTEREST_SETUP.md`](PINTEREST_SETUP.md) | `accounts` | Conexión de Pinterest y tendencias de keywords (`/admin/pinterest/:id/trends`, módulo CW-115). |
| `/admin/google-business/*` | [`GOOGLE_BUSINESS_SETUP.md`](GOOGLE_BUSINESS_SETUP.md) | `accounts` | Google Business Profile y publicación local. |
| `/admin/reviews`, `/admin/reviews/*` | [`REVIEW_MANAGEMENT.md`](REVIEW_MANAGEMENT.md) | — | Dashboard unificado de reseñas. |
| `/admin/youtube/*` | [`YOUTUBE_SETUP.md`](YOUTUBE_SETUP.md) | `accounts` | Conexión y métricas de YouTube. |
| `/admin/threads/*` | [`THREADS_SETUP.md`](THREADS_SETUP.md) | `accounts` | Conexión de Threads. |
| `/admin/mastodon/*` | [`MASTODON_SETUP.md`](MASTODON_SETUP.md) | `accounts` | Conexión de Mastodon. |
| `/admin/twitch/*` | [`TWITCH.md`](TWITCH.md) | `accounts` | Conexión de Twitch, estado del stream y clip factory VOD con aprobación HITL (`/admin/twitch/:id/vods`, módulo CW-116). |

## Inbox, listening y RSS

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/inbox`, `/admin/inbox/:id`, `/admin/social/inbox` | [`UNIFIED_INBOX.md`](UNIFIED_INBOX.md) | `collision-locks` | Inbox unificado de mensajes sociales. |
| `/admin/listening`, `/admin/listening/*` | [`SOCIAL_LISTENING.md`](SOCIAL_LISTENING.md) | — | Consultas y menciones de social listening. |
| `/admin/rss`, `/admin/rss/*` | [`RSS_AUTO_POSTING.md`](RSS_AUTO_POSTING.md) | — | Feeds RSS y generación de borradores. |

## Publicidad pagada (Ads)

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/onboarding/ads` | [`ads.md`](ads.md) | `ads` | Wizard de onboarding para Ads. |
| `/admin/ad-accounts`, `/admin/ad-accounts/*` | [`ads.md`](ads.md) | `ads` | Cuentas publicitarias conectadas. |
| `/admin/ads`, `/admin/ads/*` | [`ads.md`](ads.md) | `ads` | Campañas, adsets, audiencias, creativos, ads y métricas. |
| `/admin/ad-comments`, `/admin/ad-comments/*` | [`AD_COMMENTS_SYNC.md`](AD_COMMENTS_SYNC.md) | `ads` | Sincronización y respuesta de comentarios de ads. |

## Analytics, hashtags y competencia

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/analytics`, `/admin/analytics/*` | [`ANALYTICS.md`](ANALYTICS.md) | `analytics` | Métricas, metas, alertas y exportaciones. |
| `/admin/best-time-to-post` | [`BEST_TIME_TO_POST.md`](BEST_TIME_TO_POST.md) | — | Heatmap de mejores horarios. |
| `/admin/hashtags`, `/admin/hashtags/*` | [`HASHTAGS.md`](HASHTAGS.md) | — | Biblioteca y sugerencia de hashtags. |
| `/admin/competitors`, `/admin/competitors/*` | [`COMPETITOR_BENCHMARK.md`](COMPETITOR_BENCHMARK.md) | — | Benchmarking de competidores. |
| `/admin/utm`, `/admin/utm/*` | [`UTM_ROI.md`](UTM_ROI.md) | — | UTM builder y tracking de ROI. |

## Marketing, influencers y landing

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/marketing/case-studies` | [`CASE_STUDIES.md`](CASE_STUDIES.md) | `case-studies` | Casos de éxito y testimonios. |
| `/admin/influencers`, `/admin/influencers/*` | [`INFLUENCER_CRM.md`](INFLUENCER_CRM.md) | — | CRM de influencers y colaboraciones. |
| `/admin/advocacy`, `/admin/advocacy/*`, `/advocacy/*` | [`EMPLOYEE_ADVOCACY.md`](EMPLOYEE_ADVOCACY.md) | — | Employee advocacy. |
| `/admin/link-in-bio`, `/admin/link-in-bio/*`, `/bio/:slug` | [`LINK_IN_BIO.md`](LINK_IN_BIO.md) | — | Microsites link-in-bio. |
| `/admin/blog`, `/admin/blog/*` | [`BLOG_MANAGER.md`](BLOG_MANAGER.md) | — | Gestión de posts del blog. |
| `/admin/websites`, `/admin/websites/*` | [`WEBSITES_CONNECTOR.md`](WEBSITES_CONNECTOR.md) | — | Sitios/destinos de publicación. |
| `/admin/socialcore-kit`, `/admin/socialcore-kit/*` | [`SOCIALCORE_KIT.md`](SOCIALCORE_KIT.md) | — | Kit de lanzamiento de campañas. El GET de `/admin/socialcore-kit` redirige al tab Kit del centro omnicanal (`/admin/omni?tab=kit`). |

## Investigación, SEO y gramática

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/research`, `/admin/research/*` | [`RESEARCH_CITATIONS.md`](RESEARCH_CITATIONS.md) | `research-citations` | Trabajos de investigación. |
| `/admin/research-advisor`, `/admin/research-advisor/*` | [`RESEARCH_CITATIONS.md`](RESEARCH_CITATIONS.md) | `research-citations` | Asesor de investigación con HITL. |
| `/admin/plagiarism`, `/admin/plagiarism/*` | [`PLAGIARISM.md`](PLAGIARISM.md) | `plagiarism` | Verificación de originalidad. |
| `/admin/seo-assistant`, `/admin/seo-assistant/*`, `/admin/seo-settings` | [`SEO_ASSISTANT.md`](SEO_ASSISTANT.md) | `seo-assistant` | Asistente SEO y su configuración. |
| `/admin/grammar-config`, `/admin/grammar-config/*` | [`GRAMMAR.md`](GRAMMAR.md) | `grammar` | Corrector gramatical. |
| `/admin/brand-voice`, `/admin/brand-voice/*` | [`BRAND_VOICE.md`](BRAND_VOICE.md) | `brand-voice` | Perfiles de voz de marca. |
| `/admin/content-templates`, `/admin/content-templates/*` | [`CONTENT_TEMPLATES.md`](CONTENT_TEMPLATES.md) | `content-templates` | Biblioteca de plantillas. |

## SOTA (IA avanzada)

Módulos opt-in del programa SOTA (activación individual en Configurar → Módulos → Inteligencia artificial o vía wizard). En esta instalación están activos.

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/wizard/ia-sota` | [`wizards.md`](wizards.md) | `wizards` | Wizard de activación de los 8 módulos IA SOTA (opt-in uno por uno). |
| `/admin/evals`, `/admin/evals/*` | [`EVALUACIONES.md`](EVALUACIONES.md) | `evals` | Casos de prueba y corridas de evaluación (menú Revisar y publicar → Evaluaciones). |
| `/admin/observability`, `/admin/observability/*` | [`OBSERVABILIDAD.md`](OBSERVABILIDAD.md) | — | Trazas y métricas del sistema (OpenTelemetry). |
| `/admin/knowledge/graph` | [`RAG.md`](RAG.md) | — | Grafo de conocimiento (GraphRAG). |
| `/admin/settings/llm-adapters`, `/admin/settings/llm-adapters/*` | *falta guía* | — | Adapters LoRA de ajuste fino de marca. |

## Canales y extensiones

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/email-configs`, `/admin/email-configs/*` | [`EMAIL_CHANNEL.md`](EMAIL_CHANNEL.md) | `email-channel` | Proveedores del canal de email. |
| `/admin/wordpress-sites`, `/admin/wordpress-sites/*` | [`WORDPRESS_CONNECTOR.md`](WORDPRESS_CONNECTOR.md) | `wordpress-connector` | Sitios WordPress conectados. |
| `/admin/extension`, `/admin/extension/*` | [`BROWSER_EXTENSION.md`](BROWSER_EXTENSION.md) | — | Extensión de navegador. |

## Agentes, campañas y notificaciones

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/agents`, `/admin/agents/*`, `/admin/agents/workflows/*` | [`AI_AGENTS.md`](AI_AGENTS.md) | `prompts` | Tareas y flujos de agentes IA. |
| `/admin/agentic`, `/admin/agentic/*` (goals autónomos, triggers, bandeja de aprobaciones) | [`AGENTIC_RUNTIME.md`](AGENTIC_RUNTIME.md) | — | Modo agentes autónomos (módulo `agentic_runtime`): goals con plan, triggers y la bandeja de aprobaciones HITL (`/admin/agentic/approvals`). |
| `/admin/campaigns`, `/admin/campaigns/*` | [`CAMPAIGNS.md`](CAMPAIGNS.md) | — | Campañas de marketing. |
| `/admin/notifications`, `/admin/notifications/*` | *falta guía* | — | Centro de notificaciones. |
| `/admin/email`, `/admin/email/*` | [`EMAIL_CHANNEL.md`](EMAIL_CHANNEL.md) | — | Redirige a `/admin/email-configs` (configuración de notificaciones por email). |
| `/admin/reports/narrative`, `/admin/reports/narrative/*` | [`NARRATIVE_REPORTS.md`](NARRATIVE_REPORTS.md) | — | Reportes narrativos automáticos. |
| `/admin/webhooks`, `/admin/webhooks/*` | [`WEBHOOKS_INBOUND.md`](WEBHOOKS_INBOUND.md) | — | Webhooks salientes (y endpoint inbound de SgChat). |

## Plataforma y operaciones

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/onboarding` | [`ONBOARDING_WIZARD.md`](ONBOARDING_WIZARD.md) | — | Alta de cliente (solo dueño). |
| `/admin/jobs`, `/admin/jobs/*` | *falta guía* | — | Cola de trabajos del sistema (menú Operaciones). |
| `/admin/test-report` | [`TEST_REPORT.md`](TEST_REPORT.md) | — | Dashboard de la última corrida; el ítem del menú (Administrar → Reportes de tests) abre el histórico. |
| `/admin/reports/tests`, `/admin/reports/tests/*` | [`TEST_REPORT.md`](TEST_REPORT.md) | — | Histórico de corridas con tendencia de cobertura y tests inestables. |
| `/admin/tutorials`, `/admin/tutorials/*` | [`VIDEO_TUTORIALS.md`](VIDEO_TUTORIALS.md) | `tutorials` | Biblioteca de tutoriales en video (menú Configurar → Tutoriales). |
| `/admin/billing`, `/admin/billing/*` | [`BILLING_MENSUAL.md`](../BILLING_MENSUAL.md) | — | Facturación mensual y créditos de proveedores. |
| `/admin/mailing-studio`, `/admin/mailing-studio/*` | *falta guía* | — | Mailing Studio. |
| `/admin/agent-audit` | *falta guía* | — | Auditoría de agentes (solo dueño). |
| `/admin/search-verification`, `/admin/search-verification/*` | *falta guía* | `search-verification` | Verificación de propiedad de dominio para motores de IA. |
| `/admin/gdpr`, `/admin/gdpr/*` | [`GDPR_LGPD.md`](../GDPR_LGPD.md) | `cumplimiento` | Privacidad y datos: retención, exportaciones y eliminaciones. |

## Releases y updates

| Ruta | Guía | Help topic | Notas |
|---|---|---|---|
| `/admin/ops/releases`, `/admin/ops/releases/*` | [`UPDATES.md`](UPDATES.md) | `ops` | ABM de releases del panel. |

---

> [!TIP]
> Si una ruta aparece como *falta guía*, el detalle está en [`MISSING_GUIDES.md`](MISSING_GUIDES.md).
