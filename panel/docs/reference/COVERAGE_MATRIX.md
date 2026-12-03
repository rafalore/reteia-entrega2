---
title: COVERAGEMATRIX — Cobertura De Docs Por Ruta
description: Tipos: guía dedicada (guía exclusiva del dominio) · help in-app (cobertura vía ayuda embebida / índice) · no guide needed (autodescriptiva, sin doc requerida).…
audience: developer
tags: [reference, coverage, matrix, coveragematrix, cobertura, docs]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Matriz de cobertura de documentación de rutas del panel. Cruza **cada ruta** del [`ROUTE_MAP.md`](ROUTE_MAP.md) con su guía asignada en `panel/docs/guides/`.
> Generada el 2026-09-04 (baseline Fase 1). Los links de guías apuntan a `/admin/help/guides/...` (render del centro de ayuda).
> Hallazgo principal: `ROUTE_MAP.md` y `MISSING_GUIDES.md` están **desactualizados** — varias rutas marcadas como *falta guía* ya tienen guía dedicada en disco (ver columna Nota).

# 🧩 COVERAGE_MATRIX — Cobertura de docs por ruta

**Tipos:** `guía dedicada` (guía exclusiva del dominio) · `help in-app` (cobertura vía ayuda embebida / índice) · `no guide needed` (autodescriptiva, sin doc requerida).
**Estados:** ✅ cubierta · ⚠️ parcial · ❌ sin doc.

## Acceso y dashboard

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/` | Acceso | [`GETTING_STARTED.md`](/admin/help/guides/GETTING_STARTED.md) | guía dedicada | ✅ | Redirige a `/admin` o `/admin/login`. |
| `/admin/login` | Acceso | [`LOGIN_AND_2FA.md`](/admin/help/guides/LOGIN_AND_2FA.md) | guía dedicada | ✅ | Incluye anti fuerza bruta y honeypot. |
| `/admin/setup-2fa` | Acceso | [`LOGIN_AND_2FA.md`](/admin/help/guides/LOGIN_AND_2FA.md) | guía dedicada | ✅ | Configuración inicial de 2FA. |
| `/admin` | Acceso | [`GETTING_STARTED.md`](/admin/help/guides/GETTING_STARTED.md) | guía dedicada | ✅ | Dashboard; help topic `getting-started`. |
| `/admin/search` | Acceso | [`INDEX.md`](/admin/help/guides/INDEX.md) | help in-app | ✅ | Búsqueda global de docs; el índice actúa de doc. |
| `/admin/help`, `/admin/docs`, `/admin/docs/*` | Acceso | [`INDEX.md`](/admin/help/guides/INDEX.md) / [`PRODUCT_TOUR.md`](/admin/help/guides/PRODUCT_TOUR.md) | help in-app | ✅ | Centro de ayuda y tour. |

## Configuración general

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/wizards`, `/admin/wizard/:id` | Configuración | [`wizards.md`](/admin/help/guides/wizards.md) | guía dedicada | ✅ | Wizards paso a paso. |
| `/admin/brand`, `/admin/brand/*` | Configuración | [`BRAND_SETUP.md`](/admin/help/guides/BRAND_SETUP.md) | guía dedicada | ✅ | Identidad, logo, colores. |
| `/admin/settings` | Configuración | [`SETTINGS_PANEL.md`](/admin/help/guides/SETTINGS_PANEL.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero `SETTINGS_PANEL.md` existe. |
| `/admin/settings/llm` | Configuración | [`LLM_SETUP.md`](/admin/help/guides/LLM_SETUP.md) | guía dedicada | ✅ | Proveedores de lenguaje. |
| `/admin/settings/guardrails` | Configuración | [`GUARDRAILS.md`](/admin/help/guides/GUARDRAILS.md) | guía dedicada | ✅ | Guardrails de prompts. |
| `/admin/settings/slack` | Configuración | [`SLACK_NOTIFICATIONS.md`](/admin/help/guides/SLACK_NOTIFICATIONS.md) | guía dedicada | ✅ | Notificaciones a Slack. |
| `/admin/settings/mcp` | Configuración | [`mcp-sgchat.md`](/admin/help/guides/mcp-sgchat.md) | guía dedicada | ✅ | Servidor MCP y herramientas. |
| `/admin/settings/updates`, `/admin/ops/releases` | Configuración | [`UPDATES.md`](/admin/help/guides/UPDATES.md) | guía dedicada | ✅ | Actualizaciones con firma y rollback. |
| `/admin/settings/content-providers` | Configuración | [Content Providers](/admin/docs/guides/CONTENT_PROVIDERS.md) | guía dedicada | ✅ | Creada 2026-09-04, verificada en código (`src/research-routes.ts`). |
| `/admin/settings/content-providers/plagiarism` | Configuración | [`PLAGIARISM.md`](/admin/help/guides/PLAGIARISM.md) | guía dedicada | ✅ | Configuración de proveedores. |
| `/admin/settings/content-providers/research` | Configuración | [`RESEARCH_CITATIONS.md`](/admin/help/guides/RESEARCH_CITATIONS.md) | guía dedicada | ✅ | Configuración de proveedores. |
| `/admin/email-configs`, `/admin/email-configs/*` (legacy: `/admin/settings/email-providers*`, redirige) | Configuración | [`EMAIL_CHANNEL.md`](/admin/help/guides/EMAIL_CHANNEL.md) | guía dedicada | ✅ | Proveedores de envío de email. |
| `/admin/server-settings`, `/admin/server-settings/*` | Configuración | [`SERVER_SETTINGS.md`](/admin/help/guides/SERVER_SETTINGS.md) | guía dedicada | ✅ | Release server y canal de updates. |
| `/admin/image-configs`, `/admin/image-configs/*` | Configuración | [`IMAGE_AI_SETUP.md`](/admin/help/guides/IMAGE_AI_SETUP.md) | guía dedicada | ✅ | IA de imágenes. |
| `/admin/video-configs`, `/admin/video-configs/*` | Configuración | [`VIDEO_AI_SETUP.md`](/admin/help/guides/VIDEO_AI_SETUP.md) | guía dedicada | ✅ | IA de video. |
| `/admin/audio-configs`, `/admin/audio-configs/*` | Configuración | [`AUDIO_AI_SETUP.md`](/admin/help/guides/AUDIO_AI_SETUP.md) | guía dedicada | ✅ | IA de audio. |
| `/admin/prompts`, `/admin/prompts/*` | Configuración | [`MASTER_PROMPT.md`](/admin/help/guides/MASTER_PROMPT.md) | guía dedicada | ✅ | Prompts maestros. |

## Seguridad, usuarios y licencias

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/security`, `/admin/security/events`, `/admin/security/scan` | Seguridad | [`SECURITY.md`](/admin/help/guides/SECURITY.md) / [`SECURITY_SCAN.md`](/admin/help/guides/SECURITY_SCAN.md) | guía dedicada | ✅ | Eventos y escáner de dependencias. |
| `/admin/audit-logs` | Seguridad | [`SECURITY.md`](/admin/help/guides/SECURITY.md) | guía dedicada | ✅ | Auditoría (cubierta dentro de SECURITY). |
| `/admin/users`, `/admin/users/*`, `/admin/roles`, `/admin/roles/*`, `/admin/profile` | Seguridad | [`USERS_AND_ROLES.md`](/admin/help/guides/USERS_AND_ROLES.md) | guía dedicada | ✅ | Incluye perfil propio. |
| `/admin/license`, `/admin/license/*` | Seguridad | [`LICENSE_MANAGEMENT.md`](/admin/help/guides/LICENSE_MANAGEMENT.md) | guía dedicada | ✅ | Activación y estado de licencias. |

## Generación de contenido y assets

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/generate`, `/admin/generate/*` | Contenido | [`GENERATE_CONTENT.md`](/admin/help/guides/GENERATE_CONTENT.md) | guía dedicada | ✅ | Generador de borradores. |
| `/admin/generate-image`, `/admin/image-gallery` | Contenido | [`GENERATE_IMAGE.md`](/admin/help/guides/GENERATE_IMAGE.md) | guía dedicada | ✅ | Generación y galería. |
| `/admin/image-editor`, `/admin/image-editor/*` | Contenido | [`IMAGE_EDITOR.md`](/admin/help/guides/IMAGE_EDITOR.md) | guía dedicada | ✅ | Editor por capas. |
| `/admin/video`, `/admin/video/*` | Contenido | [`GENERATE_VIDEO.md`](/admin/help/guides/GENERATE_VIDEO.md) | guía dedicada | ✅ | Video desde imágenes. |
| `/admin/video-projects`, `/admin/video-projects/*` | Contenido | [`VIDEO_POST_PRODUCTION.md`](/admin/help/guides/VIDEO_POST_PRODUCTION.md) | guía dedicada | ✅ | Post-producción. |
| `/admin/audio-jobs`, `/admin/audio-jobs/*` | Contenido | [`AUDIO_GENERATION.md`](/admin/help/guides/AUDIO_GENERATION.md) | guía dedicada | ✅ | Audio y voice-over. |
| `/admin/assets`, `/admin/assets/*`, `/admin/media/upload` | Contenido | [`MEDIA_UPLOAD.md`](/admin/help/guides/MEDIA_UPLOAD.md) | guía dedicada | ✅ | Biblioteca de assets. |
| `/admin/drafts/new` | Contenido | [`EDITOR.md`](/admin/help/guides/EDITOR.md) | guía dedicada | ✅ | Editor WYSIWYG. |

## Revisión, aprobación y publicación

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/review` | Publicación | [`REVIEW_WORKFLOW.md`](/admin/help/guides/REVIEW_WORKFLOW.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero la guía existe. |
| `/admin/review/:id` | Publicación | [`COLLISION_LOCKS.md`](/admin/help/guides/COLLISION_LOCKS.md) | guía dedicada | ⚠️ | La guía cubre bloqueos, no el flujo de revisión del editor; enriquecer con `REVIEW_WORKFLOW.md`. |
| `/admin/review/:id/repurpose` | Publicación | [`REPURPOSING.md`](/admin/help/guides/REPURPOSING.md) | guía dedicada | ✅ | Variantes desde borrador. |
| `/admin/repurpose` | Publicación | [`REPURPOSING.md`](/admin/help/guides/REPURPOSING.md) | guía dedicada | ✅ | Flujo standalone. |
| `/admin/ab-tests`, `/admin/ab-tests/*` | Publicación | [`AB_TESTING.md`](/admin/help/guides/AB_TESTING.md) | guía dedicada | ✅ | Tests A/B y engagement. |
| `/admin/publications`, `/admin/publications/*` | Publicación | [`PUBLISH_CONTENT.md`](/admin/help/guides/PUBLISH_CONTENT.md) | guía dedicada | ✅ | Histórico de publicaciones. |
| `/admin/publish/:id` | Publicación | [`PUBLISH_CONTENT.md`](/admin/help/guides/PUBLISH_CONTENT.md) | guía dedicada | ✅ | Publicar borrador aprobado. |
| `/admin/bulk-schedule` | Publicación | [Bulk Schedule](/admin/docs/guides/BULK_SCHEDULE.md) | guía dedicada | ✅ | Creada 2026-09-04, verificada en código (`src/index.ts` + `src/bulk-schedule.ts`). |
| `/admin/crosspost` | Publicación | [`CROSSPOST.md`](/admin/help/guides/CROSSPOST.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero la guía existe. |
| `/admin/deploy` | Publicación | [`DEPLOY.md`](/admin/help/guides/DEPLOY.md) | guía dedicada | ✅ | Build/deploy del sitio. |
| `/admin/recycling`, `/admin/recycling/*` | Publicación | [`CONTENT_RECYCLING.md`](/admin/help/guides/CONTENT_RECYCLING.md) | guía dedicada | ✅ | Republicación evergreen. |

## Redes sociales

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/accounts`, `/admin/community` | Redes | [`SOCIAL_ACCOUNTS.md`](/admin/help/guides/SOCIAL_ACCOUNTS.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero la guía existe. |
| `/admin/linkedin/*` | Redes | [`LINKEDIN_SETUP.md`](/admin/help/guides/LINKEDIN_SETUP.md) | guía dedicada | ✅ | |
| `/admin/twitter/*` | Redes | [`TWITTER_SETUP.md`](/admin/help/guides/TWITTER_SETUP.md) | guía dedicada | ✅ | |
| `/admin/facebook/*` | Redes | [`FACEBOOK_SETUP.md`](/admin/help/guides/FACEBOOK_SETUP.md) | guía dedicada | ✅ | |
| `/admin/instagram/*` | Redes | [`INSTAGRAM_SETUP.md`](/admin/help/guides/INSTAGRAM_SETUP.md) | guía dedicada | ✅ | |
| `/admin/bluesky/*` | Redes | [`BLUESKY_SETUP.md`](/admin/help/guides/BLUESKY_SETUP.md) | guía dedicada | ✅ | |
| `/admin/tiktok/*` | Redes | [`TIKTOK_SETUP.md`](/admin/help/guides/TIKTOK_SETUP.md) | guía dedicada | ✅ | |
| `/admin/pinterest/*` | Redes | [`PINTEREST_SETUP.md`](/admin/help/guides/PINTEREST_SETUP.md) | guía dedicada | ✅ | |
| `/admin/google-business/*` | Redes | [`GOOGLE_BUSINESS_SETUP.md`](/admin/help/guides/GOOGLE_BUSINESS_SETUP.md) | guía dedicada | ✅ | |
| `/admin/reviews`, `/admin/reviews/*` | Redes | [`REVIEW_MANAGEMENT.md`](/admin/help/guides/REVIEW_MANAGEMENT.md) | guía dedicada | ✅ | |
| `/admin/youtube/*` | Redes | [`YOUTUBE_SETUP.md`](/admin/help/guides/YOUTUBE_SETUP.md) | guía dedicada | ✅ | |
| `/admin/threads/*` | Redes | [`THREADS_SETUP.md`](/admin/help/guides/THREADS_SETUP.md) | guía dedicada | ✅ | |
| `/admin/mastodon/*` | Redes | [`MASTODON_SETUP.md`](/admin/help/guides/MASTODON_SETUP.md) | guía dedicada | ✅ | |

## Inbox, listening y RSS

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/inbox`, `/admin/inbox/:id`, `/admin/social/inbox` | Inbox | [`UNIFIED_INBOX.md`](/admin/help/guides/UNIFIED_INBOX.md) | guía dedicada | ✅ | |
| `/admin/listening`, `/admin/listening/*` | Inbox | [`SOCIAL_LISTENING.md`](/admin/help/guides/SOCIAL_LISTENING.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero la guía existe. |
| `/admin/rss`, `/admin/rss/*` | Inbox | [`RSS_AUTO_POSTING.md`](/admin/help/guides/RSS_AUTO_POSTING.md) | guía dedicada | ✅ | |

## Publicidad pagada (Ads)

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/onboarding/ads` | Ads | [`ads.md`](/admin/help/guides/ads.md) | guía dedicada | ✅ | Wizard de onboarding. |
| `/admin/ad-accounts`, `/admin/ad-accounts/*` | Ads | [`ads.md`](/admin/help/guides/ads.md) | guía dedicada | ✅ | |
| `/admin/ads`, `/admin/ads/*` | Ads | [`ads.md`](/admin/help/guides/ads.md) | guía dedicada | ✅ | Existen también `ADS_DASHBOARD.md` y `ADS_ONBOARDING.md` — posible solapamiento a consolidar. |
| `/admin/ad-comments`, `/admin/ad-comments/*` | Ads | [`AD_COMMENTS_SYNC.md`](/admin/help/guides/AD_COMMENTS_SYNC.md) | guía dedicada | ✅ | |

## Analytics, hashtags y competencia

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/analytics`, `/admin/analytics/*` | Analytics | [`ANALYTICS.md`](/admin/help/guides/ANALYTICS.md) | guía dedicada | ✅ | Existe también `ANALYTICS_DASHBOARD.md` — posible solapamiento. |
| `/admin/best-time-to-post` | Analytics | [Best Time to Post](/admin/docs/guides/BEST_TIME_TO_POST.md) | guía dedicada | ✅ | Creada 2026-09-04, verificada en código (`src/best-time-to-post.ts`). |
| `/admin/hashtags`, `/admin/hashtags/*` | Analytics | [`HASHTAGS.md`](/admin/help/guides/HASHTAGS.md) | guía dedicada | ✅ | |
| `/admin/competitors`, `/admin/competitors/*` | Analytics | [`COMPETITOR_BENCHMARK.md`](/admin/help/guides/COMPETITOR_BENCHMARK.md) | guía dedicada | ✅ | |
| `/admin/utm`, `/admin/utm/*` | Analytics | [`UTM_ROI.md`](/admin/help/guides/UTM_ROI.md) | guía dedicada | ✅ | |

## Marketing, influencers y landing

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/marketing/case-studies` | Marketing | [`CASE_STUDIES.md`](/admin/help/guides/CASE_STUDIES.md) | guía dedicada | ✅ | |
| `/admin/influencers`, `/admin/influencers/*` | Marketing | [`INFLUENCER_CRM.md`](/admin/help/guides/INFLUENCER_CRM.md) | guía dedicada | ✅ | |
| `/admin/advocacy`, `/admin/advocacy/*`, `/advocacy/*` | Marketing | [`EMPLOYEE_ADVOCACY.md`](/admin/help/guides/EMPLOYEE_ADVOCACY.md) | guía dedicada | ✅ | |
| `/admin/link-in-bio`, `/admin/link-in-bio/*`, `/bio/:slug` | Marketing | [`LINK_IN_BIO.md`](/admin/help/guides/LINK_IN_BIO.md) | guía dedicada | ✅ | |
| `/admin/blog`, `/admin/blog/*` | Marketing | [`BLOG_MANAGER.md`](/admin/help/guides/BLOG_MANAGER.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero la guía existe. |
| `/admin/websites`, `/admin/websites/*` | Marketing | [`WEBSITES_CONNECTOR.md`](/admin/help/guides/WEBSITES_CONNECTOR.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero la guía existe. |
| `/admin/socialcore-kit`, `/admin/socialcore-kit/*` | Marketing | [SocialCore Kit](/admin/docs/guides/SOCIALCORE_KIT.md) | guía dedicada | ✅ | Creada 2026-09-04, verificada en código (`src/socialcore-kit.ts`). |

## Investigación, SEO y gramática

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/research`, `/admin/research/*` | Investigación | [`RESEARCH_CITATIONS.md`](/admin/help/guides/RESEARCH_CITATIONS.md) | guía dedicada | ✅ | |
| `/admin/research-advisor`, `/admin/research-advisor/*` | Investigación | [`RESEARCH_CITATIONS.md`](/admin/help/guides/RESEARCH_CITATIONS.md) | guía dedicada | ✅ | Comparte guía con research; considerar sección propia si crece. |
| `/admin/plagiarism`, `/admin/plagiarism/*` | Investigación | [`PLAGIARISM.md`](/admin/help/guides/PLAGIARISM.md) | guía dedicada | ✅ | |
| `/admin/seo-assistant`, `/admin/seo-assistant/*`, `/admin/seo-settings` | Investigación | [`SEO_ASSISTANT.md`](/admin/help/guides/SEO_ASSISTANT.md) | guía dedicada | ✅ | |
| `/admin/grammar-config`, `/admin/grammar-config/*` | Investigación | [`GRAMMAR.md`](/admin/help/guides/GRAMMAR.md) | guía dedicada | ✅ | |
| `/admin/brand-voice`, `/admin/brand-voice/*` | Investigación | [`BRAND_VOICE.md`](/admin/help/guides/BRAND_VOICE.md) | guía dedicada | ✅ | |
| `/admin/content-templates`, `/admin/content-templates/*` | Investigación | [`CONTENT_TEMPLATES.md`](/admin/help/guides/CONTENT_TEMPLATES.md) | guía dedicada | ✅ | |

## Canales y extensiones

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/email-configs`, `/admin/email-configs/*` | Canales | [`EMAIL_CHANNEL.md`](/admin/help/guides/EMAIL_CHANNEL.md) | guía dedicada | ✅ | |
| `/admin/wordpress-sites`, `/admin/wordpress-sites/*` | Canales | [`WORDPRESS_CONNECTOR.md`](/admin/help/guides/WORDPRESS_CONNECTOR.md) | guía dedicada | ✅ | |
| `/admin/extension`, `/admin/extension/*` | Canales | [`BROWSER_EXTENSION.md`](/admin/help/guides/BROWSER_EXTENSION.md) | guía dedicada | ✅ | Existe también `BROWSER_EXTENSION_USER.md` — verificar solapamiento. |

## Agentes, campañas y notificaciones

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/agents`, `/admin/agents/*`, `/admin/agents/workflows/*` | Agentes | [`AI_AGENTS.md`](/admin/help/guides/AI_AGENTS.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero la guía existe. |
| `/admin/campaigns`, `/admin/campaigns/*` | Agentes | [`CAMPAIGNS.md`](/admin/help/guides/CAMPAIGNS.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero la guía existe. |
| `/admin/notifications`, `/admin/notifications/*` | Agentes | [`NOTIFIER.md`](/admin/help/guides/NOTIFIER.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*, pero la guía existe. |
| `/admin/email`, `/admin/email/*` | Agentes | [`NOTIFIER.md`](/admin/help/guides/NOTIFIER.md) | guía dedicada | ⚠️ | Falta confirmar que NOTIFIER cubra suscripciones/reportes por email (MISSING_GUIDES sugiere `EMAIL_NOTIFICATIONS.md`). |
| `/admin/reports/narrative`, `/admin/reports/narrative/*` | Agentes | [Narrative Reports](/admin/docs/guides/NARRATIVE_REPORTS.md) | guía dedicada | ✅ | Creada 2026-09-04, verificada en código (`src/reports/narrative.ts`). |
| `/admin/webhooks`, `/admin/webhooks/*` | Agentes | [`WEBHOOKS_INBOUND.md`](/admin/help/guides/WEBHOOKS_INBOUND.md) | guía dedicada | ✅ | ⚠️ Inconsistencia: ROUTE_MAP la marca como *falta guía*; existe también `AUTOMATION_WEBHOOKS.md` — consolidar. |

## Releases y updates

| Ruta | Sección | Guía | Tipo | Estado | Nota |
|---|---|---|---|---|---|
| `/admin/ops/releases`, `/admin/ops/releases/*` | Ops | [`UPDATES.md`](/admin/help/guides/UPDATES.md) | guía dedicada | ✅ | Releases y updates del panel. |

---

## Resumen

- **Total de rutas:** 95
- **✅ Cubiertas:** 93 (97.9%)
- **⚠️ Parciales / a confirmar:** 2 (2.1%) — `/admin/review/:id`, `/admin/email`
- **❌ Sin doc:** 0 (0%)
- **Guías creadas (2026-09-04):** `CONTENT_PROVIDERS.md`, `BULK_SCHEDULE.md`, `BEST_TIME_TO_POST.md`, `SOCIALCORE_KIT.md`, `NARRATIVE_REPORTS.md` — todas verificadas contra código.

> [!WARNING]
> Esta matriz hereda los "falta guía" del ROUTE_MAP pero los contrasta contra el disco: 9 rutas que ROUTE_MAP/MISSING_GUIDES daban por no documentadas ya tienen guía. Acción de mantenimiento: regenerar ROUTE_MAP y MISSING_GUIDES (trigger "PR toca rutas").

> [!TIP]
> Actualizar esta matriz cada vez que se agregue/elimine una ruta o guía (trigger de mantenimiento del skill `reteia-docs`).
