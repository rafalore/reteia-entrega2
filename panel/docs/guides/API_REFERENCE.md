---
title: 📡 Referencia de API
description: Endpoints REST del panel, herramientas MCP disponibles y webhooks salientes. Contenido generado automáticamente desde el código fuente.
audience: developer
tags: [api, reference, mcp, webhooks, generated]
last_verified: 2026-11-12
status: generated
---

> [!INFO]
> Referencia de API generada automáticamente desde el código fuente del panel.

# 📡 Referencia de API

Esta guía describe los endpoints REST del panel, las herramientas MCP disponibles y los webhooks salientes. El contenido se regenera automáticamente ejecutando `bun run scripts/generate-api-docs.ts`.

## 🔐 Autenticación

- **Rutas de administración (`/admin/*`)**: requieren sesión de usuario vía cookie JWT. Algunas rutas también requieren permisos RBAC específicos.
- **MCP server (`/mcp/*` o `/v1/*`)**: requiere API key configurada en **Configurar → Conexión con SgChat**. Enviarla como header `Authorization: Bearer <api-key>` o `X-API-Key: <api-key>`.
- **API pública (`/api/*`)**: varía según el endpoint. La extensión de navegador usa scoped API keys.

## 🌐 Endpoints del panel

Las rutas están agrupadas por área funcional. Los métodos `mount` indican que bajo ese prefijo se monta un sub-router con más endpoints.

### 2fa

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/2fa/stepup` | S9: challenge de step-up para acciones sensibles (ver contrato 2fa_all_levels_v1.md). |
| POST | `/admin/2fa/stepup` | — |

### Ab Tests

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/ab-tests` | — |
| GET | `/admin/ab-tests/:id` | — |
| POST | `/admin/ab-tests/:id/complete` | — |
| POST | `/admin/ab-tests/:id/delete` | — |
| POST | `/admin/ab-tests/:id/pause` | — |
| POST | `/admin/ab-tests/:id/start` | — |
| POST | `/admin/ab-tests/create` | — |
| GET | `/admin/ab-tests/new` | — |

### Accounts

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/accounts` | — |
| GET | `/admin/accounts/:id` | — |
| POST | `/admin/accounts/:id/delete` | — |
| GET | `/admin/accounts/:id/edit` | — |
| POST | `/admin/accounts/:id/test` | — |
| POST | `/admin/accounts/:id/update` | — |
| GET | `/admin/accounts/linkedin/diagnostics` | — |
| POST | `/admin/accounts/linkedin/diagnostics/test` | — |

### Activation

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/activation` | CW-130 (PARITY): the panel's own Activation Hub — complementary sections OFF by default, read-only state rows with "Configurar" deep-links (data-no-toggle="true", no switches). |

### Ad Accounts

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/ad-accounts` | — |
| POST | `/admin/ad-accounts/:id/delete` | — |
| POST | `/admin/ad-accounts/:id/test` | — |
| GET | `/admin/ad-accounts/new` | — |
| POST | `/admin/ad-accounts/new` | — |

### Ad Comments

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/ad-comments` | — |
| GET | `/admin/ad-comments/:id/reply` | — |
| POST | `/admin/ad-comments/:id/reply` | — |
| POST | `/admin/ad-comments/:id/status` | — |
| GET | `/admin/ad-comments/import` | — |
| POST | `/admin/ad-comments/import` | — |
| POST | `/admin/ad-comments/sync` | — |

### Admin

| Método | Ruta | Descripción |
|---|---|---|
| USE | `/admin/*` | — |

### Ads

| Método | Ruta | Descripción |
|---|---|---|
| MOUNT | `/admin/ads` | — |

### Advocacy

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/advocacy` | — |
| GET | `/admin/advocacy/:id` | — |
| POST | `/admin/advocacy/:id/archive` | — |
| GET | `/admin/advocacy/create` | — |
| POST | `/admin/advocacy/create` | — |

### Agents

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/agents` | — |
| POST | `/admin/agents` | — |
| GET | `/admin/agents/:id` | — |
| POST | `/admin/agents/:id/approve` | — |
| POST | `/admin/agents/:id/cancel` | — |
| GET | `/admin/agents/memory/query` | — |
| POST | `/admin/agents/memory/refresh` | — |
| GET | `/admin/agents/task/:id` | — |
| POST | `/admin/agents/task/:id/delete` | — |
| GET | `/admin/agents/task/:id/status` | — |
| GET | `/admin/agents/workflows` | === Agent workflows === |
| GET | `/admin/agents/workflows/:id` | — |

### Analytics

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/analytics` | — |
| GET | `/admin/analytics/alerts` | — |
| POST | `/admin/analytics/alerts` | — |
| POST | `/admin/analytics/alerts/:id` | — |
| POST | `/admin/analytics/alerts/:id/delete` | — |
| POST | `/admin/analytics/alerts/:id/read` | — |
| GET | `/admin/analytics/export/csv` | — |
| GET | `/admin/analytics/export/pdf` | — |
| GET | `/admin/analytics/goals` | — |
| POST | `/admin/analytics/goals` | — |
| POST | `/admin/analytics/goals/:id` | — |
| POST | `/admin/analytics/goals/:id/delete` | — |
| POST | `/admin/analytics/refresh` | — |

### App Settings

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/app-settings` | — |
| POST | `/admin/app-settings/save` | — |

### Assets

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/assets` | — |
| POST | `/admin/assets` | — |
| GET | `/admin/assets/:id` | — |
| POST | `/admin/assets/:id` | — |
| POST | `/admin/assets/:id/delete` | — |
| POST | `/admin/assets/:id/relate` | — |
| POST | `/admin/assets/:id/unrelate/:relationId` | — |
| GET | `/admin/assets/new` | — |

### Audio Configs

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/audio-configs` | — |
| POST | `/admin/audio-configs/:id/default` | — |
| POST | `/admin/audio-configs/:id/delete` | — |
| POST | `/admin/audio-configs/:id/test` | — |
| POST | `/admin/audio-configs/:id/toggle` | — |
| POST | `/admin/audio-configs/save` | — |

### Audio Jobs

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/audio-jobs` | — |
| POST | `/admin/audio-jobs/:id/attach-project` | — |
| POST | `/admin/audio-jobs/:id/delete` | — |
| POST | `/admin/audio-jobs/:id/retry` | — |
| GET | `/admin/audio-jobs/:id/sse` | — |
| POST | `/admin/audio-jobs/create` | — |
| GET | `/admin/audio-jobs/new` | — |

### Audit Logs

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/audit-logs` | — |

### Backups

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/backups` | — |
| POST | `/admin/backups/:id/delete` | — |
| POST | `/admin/backups/:id/run` | — |
| POST | `/admin/backups/:id/test` | — |
| POST | `/admin/backups/:id/toggle` | — |
| POST | `/admin/backups/save` | — |

### Best Time To Post

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/best-time-to-post` | — |

### Billing

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/billing` | — |
| GET | `/admin/billing/accounts` | — |
| GET | `/admin/billing/payments` | — |
| GET | `/admin/billing/pricing` | — |
| GET | `/admin/billing/provider-credits` | — |

### Blog

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/blog` | — |
| POST | `/admin/blog` | — |
| GET | `/admin/blog/:slug` | — |
| POST | `/admin/blog/:slug` | — |
| POST | `/admin/blog/:slug/delete` | — |
| GET | `/admin/blog/new` | — |

### Bluesky

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/bluesky` | — |
| GET | `/admin/bluesky/:id` | — |
| POST | `/admin/bluesky/:id/delete` | — |
| POST | `/admin/bluesky/:id/test` | — |
| GET | `/admin/bluesky/connect` | — |
| POST | `/admin/bluesky/connect` | — |

### Brand

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/brand` | — |
| POST | `/admin/brand` | — |
| GET | `/admin/brand/export` | — |
| GET | `/admin/brand/import` | — |
| POST | `/admin/brand/import` | — |
| GET | `/admin/brand/preview-email` | — |
| POST | `/admin/brand/test-email` | — |

### Brand Voice

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/brand-voice` | — |
| POST | `/admin/brand-voice` | — |
| POST | `/admin/brand-voice/:id` | — |
| POST | `/admin/brand-voice/:id/analyze` | — |
| POST | `/admin/brand-voice/:id/delete` | — |
| GET | `/admin/brand-voice/:id/edit` | — |
| POST | `/admin/brand-voice/:id/toggle` | — |
| GET | `/admin/brand-voice/new` | — |

### Build

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/admin/build` | — |

### Build And Deploy

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/admin/build-and-deploy` | — |

### Bulk Schedule

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/bulk-schedule` | — |
| POST | `/admin/bulk-schedule/confirm` | — |
| POST | `/admin/bulk-schedule/preview` | — |
| GET | `/admin/bulk-schedule/template.csv` | — |

### Byok

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/byok` | — |
| POST | `/admin/byok` | — |
| POST | `/admin/byok/clear` | — |
| POST | `/admin/byok/toggle` | — |

### Campaigns

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/campaigns` | — |
| POST | `/admin/campaigns` | — |
| GET | `/admin/campaigns/:id` | — |
| POST | `/admin/campaigns/:id/delete` | — |
| POST | `/admin/campaigns/:id/generate` | — |
| POST | `/admin/campaigns/:id/status` | — |
| GET | `/admin/campaigns/new` | — |

### Community

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/community` | — |

### Competitors

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/competitors` | — |
| GET | `/admin/competitors/:id` | — |
| GET | `/admin/competitors/:id/analyze` | — |
| POST | `/admin/competitors/:id/delete` | — |
| POST | `/admin/competitors/:id/edit` | — |
| POST | `/admin/competitors/:id/fetch` | — |
| POST | `/admin/competitors/:id/posts` | — |
| POST | `/admin/competitors/create` | — |
| GET | `/admin/competitors/report` | — |

### Content Studio

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/content-studio` | Estudio de contenido (modulo content_studio): grilla de habilidades de IA para generar contenido de redes con voz de marca. La pagina consulta las rutas API /admin/api/content-studio/* registradas mas abajo. |

### Content Templates

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/content-templates` | — |
| POST | `/admin/content-templates/:id/clone` | — |
| POST | `/admin/content-templates/:id/delete` | — |
| GET | `/admin/content-templates/:id/edit` | — |
| POST | `/admin/content-templates/:id/save` | — |
| GET | `/admin/content-templates/:id/test` | — |
| POST | `/admin/content-templates/:id/test` | — |
| POST | `/admin/content-templates/create` | — |
| GET | `/admin/content-templates/new` | — |

### Crosspost

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/crosspost` | — |

### Deploy

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/deploy` | — |
| POST | `/admin/deploy` | — |
| POST | `/admin/deploy/api/build` | — |
| POST | `/admin/deploy/api/deploy` | — |
| POST | `/admin/deploy/api/publish` | — |
| POST | `/admin/deploy/api/test-linkedin` | — |
| POST | `/admin/deploy/publish` | — |

### Docs

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/docs` | — |
| GET | `/admin/docs/*` | — |
| POST | `/admin/docs/chat` | Docs chatbot (admin only, same auth as /admin/docs). The CSRF middleware protects these POST endpoints like every other /admin/* mutation. |
| POST | `/admin/docs/chat/feedback` | — |
| POST | `/admin/docs/chat/reindex` | — |
| GET | `/admin/docs/search` | — |

### Drafts

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/drafts/new` | — |
| POST | `/admin/drafts/new` | — |

### Email

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/email` | GET /admin/email legacy redirige a la configuración unificada de canales de email (/admin/email-configs). Los POST legacy (settings/test/subscriptions/ reports) siguen vivos para integraciones directas. |
| POST | `/admin/email/reports` | — |
| POST | `/admin/email/settings` | — |
| POST | `/admin/email/subscriptions` | — |
| POST | `/admin/email/subscriptions/:id` | — |
| POST | `/admin/email/subscriptions/:id/delete` | — |
| GET | `/admin/email/subscriptions/:id/edit` | — |
| POST | `/admin/email/subscriptions/:id/toggle` | — |
| POST | `/admin/email/test` | — |

### Email Configs

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/email-configs` | Admin CRUD for email provider configurations. |
| POST | `/admin/email-configs` | — |
| POST | `/admin/email-configs/:id` | — |
| POST | `/admin/email-configs/:id/default` | — |
| POST | `/admin/email-configs/:id/delete` | — |
| GET | `/admin/email-configs/:id/edit` | — |
| POST | `/admin/email-configs/:id/test` | — |
| GET | `/admin/email-configs/new` | — |

### Evals

| Método | Ruta | Descripción |
|---|---|---|
| MOUNT | `/admin/evals` | — |

### Extension

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/extension` | — |
| POST | `/admin/extension/api-key/regenerate` | — |
| POST | `/admin/extension/api-key/revoke` | — |
| GET | `/admin/extension/download` | — |
| POST | `/admin/extension/test` | — |

### Facebook

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/facebook` | — |
| GET | `/admin/facebook/:id` | — |
| POST | `/admin/facebook/:id/delete` | — |
| POST | `/admin/facebook/:id/test` | — |
| GET | `/admin/facebook/callback` | — |
| GET | `/admin/facebook/connect` | — |

### Generate

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/generate` | GET /admin/generate redirige al centro omnicanal (/admin/omni). El composer legacy (POST, jobs SSE, save) sigue disponible para endpoints/programación. |
| POST | `/admin/generate` | — |
| GET | `/admin/generate/job/:id` | — |
| GET | `/admin/generate/job/:id/sse` | — |
| GET | `/admin/generate/job/:id/status` | — |
| POST | `/admin/generate/save` | — |

### Generate Image

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/generate-image` | — |
| POST | `/admin/generate-image` | — |

### Geo

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/geo` | UI page |
| POST | `/admin/geo/optimize` | Form submission (UI) |

### Google Business

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/google-business` | — |
| GET | `/admin/google-business/:id` | — |
| POST | `/admin/google-business/:id/delete` | — |
| POST | `/admin/google-business/:id/publish` | — |
| GET | `/admin/google-business/:id/reviews` | — |
| POST | `/admin/google-business/:id/sync-reviews` | — |
| POST | `/admin/google-business/:id/test` | — |
| GET | `/admin/google-business/callback` | — |
| GET | `/admin/google-business/connect` | — |
| POST | `/admin/google-business/reviews/:reviewId/reply` | — |
| POST | `/admin/google-business/select` | — |

### Grammar Config

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/grammar-config` | — |
| POST | `/admin/grammar-config` | — |
| POST | `/admin/grammar-config/test` | — |

### Hashtags

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/hashtags` | — |
| POST | `/admin/hashtags` | — |
| POST | `/admin/hashtags/:id/delete` | — |
| POST | `/admin/hashtags/:id/toggle` | — |
| POST | `/admin/hashtags/suggest` | — |

### Health Cooldown

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/admin/health-cooldown` | — |

### Help

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/help` | — |
| GET | `/admin/help/*` | — |
| GET | `/admin/help/search` | — |
| POST | `/admin/help/toggle` | — |

### Help Screenshots

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/help-screenshots/*` | Authenticated screenshots for help docs (must come before /admin/help/*) |

### Image Configs

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/image-configs` | — |
| POST | `/admin/image-configs/:id/default` | — |
| POST | `/admin/image-configs/:id/delete` | — |
| POST | `/admin/image-configs/:id/move-down` | — |
| POST | `/admin/image-configs/:id/move-up` | — |
| POST | `/admin/image-configs/:id/test` | — |
| POST | `/admin/image-configs/:id/toggle` | — |
| POST | `/admin/image-configs/save` | — |

### Image Editor

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/image-editor` | — |
| GET | `/admin/image-editor/:id` | — |
| POST | `/admin/image-editor/:id/delete` | — |
| POST | `/admin/image-editor/:id/render` | — |
| GET | `/admin/image-editor/new` | — |
| POST | `/admin/image-editor/save` | — |

### Image Gallery

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/image-gallery` | — |
| POST | `/admin/image-gallery/use-for-draft` | — |

### Inbox

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/inbox` | — |
| GET | `/admin/inbox/:id` | — |
| POST | `/admin/inbox/:id/reply` | — |
| POST | `/admin/inbox/:id/status` | — |

### Influencers

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/influencers` | — |
| POST | `/admin/influencers` | — |
| GET | `/admin/influencers/:id` | — |
| POST | `/admin/influencers/:id` | — |
| GET | `/admin/influencers/:id/collaborations` | — |
| POST | `/admin/influencers/:id/collaborations` | — |
| POST | `/admin/influencers/:id/delete` | — |
| GET | `/admin/influencers/:id/edit` | — |
| POST | `/admin/influencers/collaborations/:id/status` | — |
| GET | `/admin/influencers/new` | — |

### Instagram

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/instagram` | — |
| GET | `/admin/instagram/:id` | — |
| POST | `/admin/instagram/:id/delete` | — |
| POST | `/admin/instagram/:id/insights/refresh` | CW-187: exponer insights de audiencia. La UI vive en el detalle de la cuenta (/admin/instagram/:id, card "Audiencia"); este endpoint dispara la consulta a la Graph API y persiste el resultado en metadata.audienceInsights para la card, el best-time module y el estudio de contenido. |
| POST | `/admin/instagram/:id/test` | — |
| GET | `/admin/instagram/callback` | — |
| GET | `/admin/instagram/comments` | CW-126: bandeja de comentarios de Instagram (Graph API, scope instagram_manage_comments). Mismo patrón HITL que la bandeja CW-110 de LinkedIn: cada respuesta u ocultamiento es un click manual del operador; nada es automático. |
| POST | `/admin/instagram/comments/hide` | — |
| POST | `/admin/instagram/comments/reply` | — |
| GET | `/admin/instagram/connect` | — |

### Integrations

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/integrations/automation` | === Automation webhooks === |
| POST | `/admin/integrations/automation` | — |
| POST | `/admin/integrations/automation/:id` | — |
| POST | `/admin/integrations/automation/:id/delete` | — |

### Knowledge

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/knowledge` | — |
| GET | `/admin/knowledge/connectors` | — |
| MOUNT | `/admin/knowledge/graph` | — |

### Launch

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/launch` | — |

### Link In Bio

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/link-in-bio` | — |
| POST | `/admin/link-in-bio` | — |
| POST | `/admin/link-in-bio/:id` | — |
| POST | `/admin/link-in-bio/:id/delete` | — |
| GET | `/admin/link-in-bio/:id/deploy` | — |
| POST | `/admin/link-in-bio/:id/deploy` | — |
| GET | `/admin/link-in-bio/:id/edit` | — |
| GET | `/admin/link-in-bio/:id/preview` | — |
| GET | `/admin/link-in-bio/new` | — |

### Linkedin

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/linkedin/callback` | — |
| GET | `/admin/linkedin/comments` | CW-110: bandeja de comentarios de LinkedIn (Comments API). HITL: cada respuesta u ocultamiento es un click manual del operador; nada es automático. |
| POST | `/admin/linkedin/comments/hide` | — |
| POST | `/admin/linkedin/comments/reply` | — |
| GET | `/admin/linkedin/community-callback` | — |
| GET | `/admin/linkedin/connect/:type` | — |
| GET | `/admin/linkedin/page-callback` | — |
| GET | `/admin/linkedin/page-select` | — |
| POST | `/admin/linkedin/page-select` | — |
| GET | `/admin/linkedin/products` | — |
| POST | `/admin/linkedin/products` | — |
| POST | `/admin/linkedin/products/:id` | — |
| POST | `/admin/linkedin/products/:id/delete` | — |

### Listening

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/listening` | — |
| POST | `/admin/listening/queries` | — |
| POST | `/admin/listening/queries/:id` | — |
| POST | `/admin/listening/queries/:id/delete` | — |
| POST | `/admin/listening/queries/:id/import-csv` | — |
| POST | `/admin/listening/queries/:id/toggle` | — |

### Login

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/login` | — |
| POST | `/admin/login` | — |

### Logout

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/admin/logout` | — |

### Marketing

| Método | Ruta | Descripción |
|---|---|---|
| MOUNT | `/admin/marketing/case-studies` | — |

### Mastodon

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/mastodon` | — |
| GET | `/admin/mastodon/:id` | — |
| POST | `/admin/mastodon/:id/delete` | — |
| POST | `/admin/mastodon/:id/test` | — |
| GET | `/admin/mastodon/auth-url` | — |
| GET | `/admin/mastodon/callback` | — |

### Media

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/admin/media/upload` | — |

### Notifications

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/notifications` | — |
| POST | `/admin/notifications/:id/delete` | — |
| POST | `/admin/notifications/:id/read` | — |
| POST | `/admin/notifications/read-all` | — |

### Observability

| Método | Ruta | Descripción |
|---|---|---|
| MOUNT | `/admin/observability` | — |

### Onboarding

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/onboarding` | — |
| POST | `/admin/onboarding` | — |
| GET | `/admin/onboarding/ads` | — |
| POST | `/admin/onboarding/ads` | — |
| POST | `/admin/onboarding/ads/test` | — |
| GET | `/admin/onboarding/plan` | — |
| POST | `/admin/onboarding/retry` | — |
| POST | `/admin/onboarding/sgchat-confirm` | — |

### Ops

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/ops/releases` | Admin-only list of all releases in the local release store. |
| POST | `/admin/ops/releases` | Create a new signed release entry. Requires admin role beyond the permission check. |
| POST | `/admin/ops/releases/:id/delete` | Soft-delete (deactivate) a release by id. |
| GET | `/admin/ops/releases/:id/download` | Serve a release payload. External URLs are redirected; local paths are resolved against siteRoot for relative paths or served as absolute paths. |

### Other

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/` | — |
| MOUNT | `/` | — |
| POST | `/` | — |
| GET | `/admin` | — |
| USE | `/admin` | Admin protection stack: IP allowlist, CSRF token validation, feature gating. |
| GET | `/advocacy` | — |
| POST | `/advocacy/:campaign/schedule` | — |
| GET | `/advocacy/:campaign/share` | — |
| POST | `/advocacy/:campaign/variants` | — |
| GET | `/advocacy/my-shares` | — |
| GET | `/agui-monitor.js` | — |
| GET | `/bio/:slug` | — |
| GET | `/blog/*` | — |
| GET | `/confirm-dialog.js` | — |
| GET | `/css/accessibility.css` | — |
| GET | `/css/design-tokens.css` | — |
| GET | `/docs` | — |
| GET | `/docs/` | — |
| GET | `/docs/*` | — |
| POST | `/docs/chat` | — |
| POST | `/docs/chat/feedback` | — |
| POST | `/docs/feedback` | — |
| GET | `/docs/search` | — |
| GET | `/generated/*` | — |
| GET | `/health` | — |
| GET | `/icons/*` | — |
| GET | `/manifest.json` | — |
| MOUNT | `/mcp` | — |
| GET | `/static/*` | — |
| GET | `/sw.js` | — |
| GET | `/tour.js` | — |
| POST | `/track-view` | — |
| GET | `/vendor/*` | Vendored docs libraries (mermaid, highlight.js) — self-hosted, no CDN. |
| POST | `/webhooks/agentic/:token` | CW-93: webhook entrante de triggers agenticos. Vive antes de auth/CSRF: la autenticacion es el token de la URL, con comparacion timing-safe. Fail-closed total: sin token configurado o con token distinto responde 404 identico (el endpoint no es un oraculo de que el servicio existe). |
| POST | `/webhooks/reteia/inbound` | Reteia / SgChat inbound social webhook |
| POST | `/accounts/:id/test` | — |
| GET | `/ads` | — |
| GET | `/ads/:id/ab-test` | — |
| POST | `/ads/:id/ab-test` | — |
| POST | `/ads/:id/ab-test/winner` | — |
| POST | `/ads/:id/delete` | — |
| GET | `/ads/:id/edit` | — |
| POST | `/ads/:id/edit` | — |
| POST | `/ads/:id/push` | — |
| POST | `/ads/:id/toggle-status` | — |
| GET | `/ads/new` | — |
| POST | `/ads/new` | — |
| GET | `/adsets` | — |
| POST | `/adsets/:id/delete` | — |
| GET | `/adsets/:id/edit` | — |
| POST | `/adsets/:id/edit` | — |
| POST | `/adsets/:id/push` | — |
| POST | `/adsets/:id/toggle-status` | — |
| GET | `/adsets/new` | — |
| POST | `/adsets/new` | — |
| GET | `/audiences` | — |
| POST | `/audiences/:id/delete` | — |
| GET | `/audiences/:id/edit` | — |
| POST | `/audiences/:id/edit` | — |
| GET | `/audiences/new` | — |
| POST | `/audiences/new` | — |
| GET | `/boost-publication/:publication_id` | — |
| POST | `/boost-publication/:publication_id` | — |
| POST | `/boost/:ad_id/push` | — |
| GET | `/boost/:draft_id` | — |
| POST | `/boost/:draft_id` | — |
| GET | `/campaigns` | — |
| GET | `/campaigns/:id` | — |
| POST | `/campaigns/:id/delete` | — |
| GET | `/campaigns/:id/edit` | — |
| POST | `/campaigns/:id/edit` | — |
| POST | `/campaigns/:id/push` | — |
| POST | `/campaigns/:id/sync` | — |
| POST | `/campaigns/:id/toggle-status` | — |
| GET | `/campaigns/new` | — |
| POST | `/campaigns/new` | — |
| GET | `/combined-report` | Combined paid + organic report for executive dashboards. |
| GET | `/creatives` | — |
| POST | `/creatives/:id/delete` | — |
| GET | `/creatives/:id/edit` | — |
| POST | `/creatives/:id/edit` | — |
| POST | `/creatives/:id/push` | — |
| POST | `/creatives/:id/toggle-status` | — |
| GET | `/creatives/new` | — |
| POST | `/creatives/new` | — |
| GET | `/metrics` | — |
| POST | `/metrics/sync` | — |
| GET | `/queue` | — |
| POST | `/queue/:id/delete` | — |
| POST | `/queue/:id/retry` | — |
| POST | `/queue/process` | — |
| GET | `/recommendations` | — |
| POST | `/:id/delete` | — |
| GET | `/:id/edit` | — |
| POST | `/:id/edit` | — |
| GET | `/new` | — |

### Panel API

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/admin/api/billing/accounts` | — |
| POST | `/admin/api/billing/accounts/:id` | — |
| POST | `/admin/api/billing/accounts/:id/delete` | — |
| POST | `/admin/api/billing/payments` | — |
| POST | `/admin/api/billing/payments/:id/delete` | — |
| POST | `/admin/api/billing/payments/:id/status` | — |
| GET | `/admin/api/billing/price-for-accounts` | — |
| POST | `/admin/api/billing/pricing` | — |
| POST | `/admin/api/billing/pricing/:id` | — |
| POST | `/admin/api/billing/pricing/:id/delete` | — |
| GET | `/admin/api/billing/provider-credits` | — |
| POST | `/admin/api/billing/provider-credits/:provider/refresh` | — |
| POST | `/admin/api/billing/provider-credits/manual` | — |
| POST | `/admin/api/billing/usage-log` | — |
| GET | `/admin/api/campaigns/:id/posts` | — |
| POST | `/admin/api/caption-lint` | Linter de caption (advisory): valida gancho, hashtags, longitud y voz de marca del tenant. Solo devuelve issues; nunca bloquea el guardado. |
| GET | `/admin/api/collision/active` | — |
| POST | `/admin/api/collision/heartbeat` | — |
| POST | `/admin/api/collision/lock` | — |
| GET | `/admin/api/collision/stream` | — |
| POST | `/admin/api/collision/unlock` | — |
| POST | `/admin/api/content-studio/:id/to-draft` | POST /admin/api/content-studio/:id/to-draft - convierte la salida en borrador. |
| GET | `/admin/api/content-studio/history` | GET /admin/api/content-studio/history - corridas del tenant (el owner ve todo). |
| POST | `/admin/api/content-studio/run` | POST /admin/api/content-studio/run - ejecuta un playbook y persiste la corrida. |
| POST | `/admin/api/crosspost/preview` | — |
| POST | `/admin/api/crosspost/publish` | — |
| POST | `/admin/api/drafts/:id/improve` | — |
| DELETE | `/admin/api/drafts/:id/lock` | — |
| POST | `/admin/api/drafts/:id/lock` | — |
| GET | `/admin/api/drafts/:id/lock` | === Draft edit locks === |
| POST | `/admin/api/drafts/:id/lock/refresh` | — |
| GET | `/admin/api/drafts/lock-stream` | — |
| POST | `/admin/api/generate/check-repetition` | — |
| POST | `/admin/api/guard/model/download` | — |
| POST | `/admin/api/guard/ollama/pull` | — |
| POST | `/admin/api/guard/test` | — |
| GET | `/admin/api/image-gallery` | — |
| MOUNT | `/admin/api/knowledge` | === Knowledge base + prompt factory API (brand KB, sources, factory, versions) === |
| MOUNT | `/admin/api/knowledge/connectors` | — |
| POST | `/admin/api/launch/confirm` | — |
| POST | `/admin/api/listening/import` | — |
| POST | `/admin/api/listening/mentions/:id/sentiment` | — |
| POST | `/admin/api/listening/sync` | — |
| POST | `/admin/api/lock/heartbeat` | — |
| GET | `/admin/api/locks/:resource_type/:resource_id` | — |
| POST | `/admin/api/locks/acquire` | — |
| POST | `/admin/api/locks/release` | — |
| POST | `/admin/api/prompts/generate-from-url` | — |
| POST | `/admin/api/research-advisor/:id/approve/:idx` | — |
| POST | `/admin/api/research-advisor/:id/reject` | — |
| POST | `/admin/api/research-advisor/:id/run` | — |
| POST | `/admin/api/review/:id/client-preview-token` | — |
| GET | `/admin/api/review/:id/client-preview-token/status` | — |
| GET | `/admin/api/saved-replies` | — |
| GET | `/admin/api/social-intel/best-times` | — |
| GET | `/admin/api/social-intel/creatives` | — |
| GET | `/admin/api/social-intel/insights` | — |
| POST | `/admin/api/social-intel/insights/:id/dismiss` | — |
| GET | `/admin/api/social-intel/networks` | — |
| GET | `/admin/api/social-intel/predict` | — |
| POST | `/admin/api/social-intel/refresh` | — |
| GET | `/admin/api/social/accounts` | — |
| GET | `/admin/api/social/calendar` | — |
| POST | `/admin/api/social/health/check` | — |
| GET | `/admin/api/social/inbox` | — |
| POST | `/admin/api/social/inbox/:id/reply` | — |
| POST | `/admin/api/social/inbox/:id/status` | — |
| POST | `/admin/api/social/inbox/:id/suggest-reply` | === Social inbox === |
| POST | `/admin/api/social/inbox/fetch` | — |
| POST | `/admin/api/tour/complete` | — |
| GET | `/admin/api/tour/completed` | — |
| GET | `/admin/api/tour/steps` | — |
| POST | `/admin/api/websites/:id/set-default` | — |
| POST | `/admin/api/websites/:id/test` | — |
| POST | `/admin/api/agents/workflows` | — |
| POST | `/admin/api/agents/workflows/:id/approve` | — |
| POST | `/admin/api/agents/workflows/:id/reject` | — |
| POST | `/admin/api/agents/workflows/:id/run` | — |
| POST | `/admin/api/integrations/automation/:id/test` | — |
| POST | `/admin/api/reports/narrative/:id/send` | — |
| POST | `/admin/api/reports/narrative/generate` | — |
| POST | `/admin/api/social/calendar/:id/move` | === Calendar move === |
| POST | `/admin/api/social/inbox/:id/approve-reply` | — |
| POST | `/admin/api/webhooks/:id/test` | — |
| GET | `/admin/api/drafts/:id/email/preview` | Composer API |
| POST | `/admin/api/drafts/:id/email/schedule` | — |
| POST | `/admin/api/drafts/:id/email/test` | — |
| POST | `/admin/api/drafts/:id/wordpress/publish` | — |
| POST | `/admin/api/repurpose/preview` | === Standalone JSON API used by /admin/repurpose === |
| POST | `/admin/api/repurpose/save` | — |
| POST | `/admin/api/research/agent-reach/github` | — |
| POST | `/admin/api/research/agent-reach/rss` | — |
| POST | `/admin/api/research/agent-reach/search` | — |
| GET | `/admin/api/research/agent-reach/status` | Agent-Reach optional backend endpoints (no-login channels only by default). |
| POST | `/admin/api/research/agent-reach/web` | — |
| POST | `/admin/api/research/agent-reach/youtube` | — |
| POST | `/admin/api/geo/optimize` | API: optimize JSON |
| GET | `/admin/api/geo/status` | API: status |
| GET | `/admin/api/plagiarism/:draftId` | API JSON |
| POST | `/admin/api/seo-editor/score` | API: score edited values without persisting (live check from the editor). |
| GET | `/admin/api/seo/analyze` | API: analyze |
| POST | `/admin/api/seo/analyze` | — |
| GET | `/admin/api/brand-voice/:id/preview` | — |
| POST | `/admin/api/grammar/check` | — |
| GET | `/admin/api/content-templates` | — |
| POST | `/admin/api/content-templates/:id/generate` | — |
| POST | `/admin/api/content-templates/:id/use` | — |
| POST | `/admin/api/content-templates/seed` | — |

### Phrases To Avoid

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/phrases-to-avoid` | — |
| POST | `/admin/phrases-to-avoid` | — |
| POST | `/admin/phrases-to-avoid/:id` | — |
| POST | `/admin/phrases-to-avoid/:id/delete` | — |

### Pinterest

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/pinterest` | — |
| GET | `/admin/pinterest/:id` | — |
| POST | `/admin/pinterest/:id/delete` | — |
| POST | `/admin/pinterest/:id/test` | — |
| GET | `/admin/pinterest/:id/trends` | — |
| GET | `/admin/pinterest/callback` | — |
| GET | `/admin/pinterest/connect` | — |

### Plagiarism

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/plagiarism/:draftId` | Show the originality detail page for a draft. |
| POST | `/admin/plagiarism/check` | Check the draft for plagiarism/originality. |
| GET | `/admin/plagiarism/panel/:draftId` | Embedded panel inside the composer (used by views.ts). |

### Profile

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/profile` | — |
| POST | `/admin/profile` | — |

### Prompts

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/prompts` | — |
| POST | `/admin/prompts` | — |
| GET | `/admin/prompts/:id` | — |
| POST | `/admin/prompts/:id` | — |
| POST | `/admin/prompts/:id/delete` | — |
| GET | `/admin/prompts/image-master` | — |
| POST | `/admin/prompts/image-master` | — |
| POST | `/admin/prompts/image-master/references` | — |
| POST | `/admin/prompts/image-master/references/:id/delete` | — |
| GET | `/admin/prompts/new` | — |

### Public API

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/case-studies` | — |
| GET | `/api/case-studies/:id` | — |
| GET | `/api/v1/instance-info` | — |
| GET | `/api/v1/usage` | — |
| POST | `/api/webhooks/:provider` | Public inbound endpoint for automation providers (no auth; verified by HMAC). |
| GET | `/api/v1/releases` | Public release feed used by client installations; no authentication required. |

### Publications

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/publications` | — |
| GET | `/admin/publications/:id` | — |
| POST | `/admin/publications/:id/analytics` | — |
| POST | `/admin/publications/:id/delete` | — |
| POST | `/admin/publications/:id/retry` | — |
| POST | `/admin/publications/publish-scheduled` | — |

### Publish

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/admin/publish/:id` | — |

### Recycling

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/recycling` | — |
| POST | `/admin/recycling/:id/approve` | — |
| POST | `/admin/recycling/:id/delete` | — |
| POST | `/admin/recycling/:id/pause` | — |
| POST | `/admin/recycling/create` | — |
| GET | `/admin/recycling/suggest` | — |

### Reports

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/reports/narrative` | === Narrative reports === |
| GET | `/admin/reports/narrative/:id` | — |

### Repurpose

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/repurpose` | === Repurpose === |

### Research

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/research` | — |
| POST | `/admin/research` | Run a research query against the configured provider. |
| GET | `/admin/research/:id` | — |
| POST | `/admin/research/:id/approve` | — |
| GET | `/admin/research/:id/sse` | — |
| GET | `/admin/research/agent-reach` | Agent-Reach optional backend UI page. |
| POST | `/admin/research/citations/:id/delete` | Delete a saved citation. |
| POST | `/admin/research/cite` | Save a manual citation for the draft. |
| POST | `/admin/research/generate-draft` | Generate a cited draft from the selected sources and overwrite the draft content. |
| GET | `/admin/research/panel/:draftId` | Embedded panel inside the composer. |

### Research Advisor

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/research-advisor` | — |
| POST | `/admin/research-advisor` | — |
| GET | `/admin/research-advisor/:id` | — |
| GET | `/admin/research-advisor/new` | — |

### Review

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/review` | — |
| GET | `/admin/review/:id` | — |
| POST | `/admin/review/:id` | — |
| POST | `/admin/review/:id/approve` | — |
| POST | `/admin/review/:id/approve-admin` | — |
| POST | `/admin/review/:id/attach-asset` | — |
| GET | `/admin/review/:id/client-preview` | -------------------------------------------------------------------------- Client approval preview (public signed link) routes -------------------------------------------------------------------------- |
| POST | `/admin/review/:id/client-preview` | — |
| POST | `/admin/review/:id/delete` | — |
| POST | `/admin/review/:id/feedback` | — |
| POST | `/admin/review/:id/regenerate-image` | — |
| POST | `/admin/review/:id/reject` | — |
| GET | `/admin/review/:id/repurpose` | — |
| POST | `/admin/review/:id/repurpose/approve` | — |
| POST | `/admin/review/:id/repurpose/generate` | — |
| POST | `/admin/review/:id/repurpose/reject` | — |

### Reviews

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/reviews` | — |
| GET | `/admin/reviews/:id/reply` | — |
| POST | `/admin/reviews/:id/reply` | — |
| POST | `/admin/reviews/:id/status` | — |
| POST | `/admin/reviews/:id/suggest` | — |
| POST | `/admin/reviews/sync` | — |

### Roles

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/roles` | — |
| POST | `/admin/roles` | — |
| GET | `/admin/roles/:id` | — |
| POST | `/admin/roles/:id` | — |
| POST | `/admin/roles/:id/delete` | — |
| GET | `/admin/roles/new` | — |

### Rss

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/rss` | — |
| POST | `/admin/rss/:id/delete` | — |
| POST | `/admin/rss/:id/edit` | — |
| POST | `/admin/rss/:id/process` | — |
| POST | `/admin/rss/:id/test` | — |
| POST | `/admin/rss/create` | — |
| GET | `/admin/rss/items` | — |

### Saved Replies

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/saved-replies` | — |
| POST | `/admin/saved-replies` | — |
| POST | `/admin/saved-replies/:id/delete` | — |

### Search

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/search` | — |

### Search Verification

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/search-verification` | — |
| GET | `/admin/search-verification/:id` | — |
| POST | `/admin/search-verification/:id/delete` | — |
| POST | `/admin/search-verification/:id/mark-verified` | — |
| POST | `/admin/search-verification/:id/verify-dns` | — |
| POST | `/admin/search-verification/:id/verify-html` | — |
| GET | `/admin/search-verification/new` | — |

### Security

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/security` | — |
| GET | `/admin/security/events` | — |
| GET | `/admin/security/scan` | — |
| POST | `/admin/security/scan/run` | — |

### Seo Assistant

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/seo-assistant` | UI pages |
| POST | `/admin/seo-assistant/save` | Save analysis |

### Seo Editor

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/seo-editor` | Blog SEO editor: list posts, edit metadata, live scoring. |
| POST | `/admin/seo-editor/save` | Persist SEO metadata back into the post frontmatter. |

### Seo Settings

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/seo-settings` | — |
| POST | `/admin/seo-settings/save` | Settings save |

### Server Settings

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/server-settings` | — |
| POST | `/admin/server-settings/save` | — |
| POST | `/admin/server-settings/test/release` | — |

### Settings

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/settings` | — |
| POST | `/admin/settings/:id/default` | — |
| POST | `/admin/settings/:id/delete` | — |
| POST | `/admin/settings/:id/move-down` | — |
| POST | `/admin/settings/:id/move-up` | — |
| POST | `/admin/settings/:id/toggle` | — |
| GET | `/admin/settings/email-providers` | — |
| POST | `/admin/settings/email-providers/:id/default` | — |
| POST | `/admin/settings/email-providers/:id/delete` | — |
| GET | `/admin/settings/email-providers/:id/edit` | — |
| POST | `/admin/settings/email-providers/:id/move-down` | — |
| POST | `/admin/settings/email-providers/:id/move-up` | — |
| POST | `/admin/settings/email-providers/:id/test` | — |
| POST | `/admin/settings/email-providers/:id/toggle` | — |
| GET | `/admin/settings/email-providers/new` | — |
| POST | `/admin/settings/email-providers/save` | — |
| GET | `/admin/settings/guard` | CW-161: Guard semántico — segundo veredicto (PromptGuard ONNX local + Llama Guard LLM) para los mismos call sites async que el scanner regex (injection-scan, CW-159). Default: todo off = cero cambio de comportamiento. |
| POST | `/admin/settings/guard/save` | — |
| GET | `/admin/settings/guardrails` | — |
| POST | `/admin/settings/guardrails/save` | — |
| POST | `/admin/settings/guardrails/test` | — |
| GET | `/admin/settings/linkedin-app` | — |
| POST | `/admin/settings/linkedin/app` | Guarda las credenciales de APP de LinkedIn (Client ID/Secret por tipo) desde el wizard. El secret vacío significa "no cambiar". Se persiste en app_settings (secret encriptado) y getLinkedInAppConfig lo lee con fallback a las env vars LINKEDIN_*. |
| POST | `/admin/settings/list-models/:id` | — |
| GET | `/admin/settings/llm` | — |
| MOUNT | `/admin/settings/llm-adapters` | — |
| GET | `/admin/settings/models` | — |
| POST | `/admin/settings/rag-hybrid` | CW-196: toggle de la búsqueda híbrida RAG (BM25 + vectorial + RRF + re-rank). Semántica default-OFF: setFeatureOverride persiste el estado explícito (enabled=1 prende, enabled=0 apaga); sin fila el flag queda apagado. |
| POST | `/admin/settings/refresh-site-context` | CW-196: ambas acciones de la card "Contexto del sitio web" son owner-only, igual que la página que las renderiza (GET /admin/settings/llm usa requireOwner): el override del flag es global y no tiene sentido para usuarios de tenant. |
| POST | `/admin/settings/save` | — |
| POST | `/admin/settings/test-facebook` | CW-177: test de conexión de la app de Facebook con las credenciales guardadas en el wizard (pueden no estar guardadas aún en app_settings). POST para que el secret no quede en access logs. Solo lee wizard_progress del usuario. |
| POST | `/admin/settings/test-linkedin` | CW-177: test de conexión de las apps de LinkedIn (settings/wizard) contra las cuentas conectadas. Devuelve un resultado por tipo de app (personal, page, community): configurada o no, y éxito de token si hay cuenta del tipo. |
| POST | `/admin/settings/test-llm` | CW-171: test de conexión contra credenciales aún NO guardadas (uso desde el wizard de LLM). POST (no GET) para que la API key no quede en access logs. |
| POST | `/admin/settings/test/:id` | — |
| GET | `/admin/settings/mcp` | — |
| POST | `/admin/settings/mcp` | — |
| USE | `/admin/settings/mcp/*` | Gate SgChat / MCP settings behind the sgchat_integration feature flag. |
| POST | `/admin/settings/mcp/test` | — |
| GET | `/admin/settings/sgchat-mcp` | — |
| POST | `/admin/settings/sgchat-mcp/save` | — |
| POST | `/admin/settings/sgchat-mcp/test` | — |
| GET | `/admin/settings/content-providers` | Settings pages |
| GET | `/admin/settings/content-providers/research` | — |
| POST | `/admin/settings/content-providers/research/save` | — |
| GET | `/admin/settings/content-providers/plagiarism` | Settings pages |
| POST | `/admin/settings/content-providers/plagiarism/save` | — |
| GET | `/admin/settings/updates` | Render the update settings page with current version, configured channel, cached latest release, and recent background jobs. |
| POST | `/admin/settings/updates/apply` | Apply the latest available update. The actual work runs in the background so the HTTP request returns immediately and cannot be aborted by the client. |
| POST | `/admin/settings/updates/check` | Force an immediate update check against the configured release server. |
| POST | `/admin/settings/updates/configure` | Persist update channel, release server URL, and optional verification key. |
| GET | `/admin/settings/updates/jobs/:id/log` | Return the plain-text log for a single update job. |
| POST | `/admin/settings/updates/rollback` | Roll back to the previously installed version. |
| GET | `/admin/settings/slack` | — |
| POST | `/admin/settings/slack/save` | — |
| POST | `/admin/settings/slack/test` | — |

### Settings Panel

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/settings-panel` | — |

### Setup 2fa

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/setup-2fa` | — |
| POST | `/admin/setup-2fa` | — |

### Social

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/social` | — |
| GET | `/admin/social/calendar` | — |
| GET | `/admin/social/health` | — |
| GET | `/admin/social/inbox` | — |
| GET | `/admin/social/intel` | — |

### Socialcore Kit

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/socialcore-kit` | CW-191 tanda 2: el kit vive como tab del centro omnicanal. Conservamos campaign_id/message/error en el redirect para no perder el contexto. |
| POST | `/admin/socialcore-kit` | — |

### System

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/system` | — |

### Tenants

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/tenants` | — |
| GET | `/admin/tenants/:id/edit` | — |
| POST | `/admin/tenants/:id/edit` | — |
| POST | `/admin/tenants/:id/reactivate` | — |
| POST | `/admin/tenants/:id/suspend` | — |
| GET | `/admin/tenants/new` | — |
| POST | `/admin/tenants/new` | — |

### Threads

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/threads` | — |
| GET | `/admin/threads/:id` | — |
| POST | `/admin/threads/:id/delete` | — |
| POST | `/admin/threads/:id/test` | — |
| GET | `/admin/threads/auth-url` | — |
| GET | `/admin/threads/callback` | — |

### Tiktok

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/tiktok` | — |
| GET | `/admin/tiktok/:id` | — |
| POST | `/admin/tiktok/:id/delete` | — |
| POST | `/admin/tiktok/:id/test` | — |
| GET | `/admin/tiktok/callback` | — |
| GET | `/admin/tiktok/connect` | — |

### Twitter

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/twitter` | — |
| GET | `/admin/twitter/:id` | — |
| POST | `/admin/twitter/:id/delete` | — |
| POST | `/admin/twitter/:id/test` | — |
| GET | `/admin/twitter/callback` | — |
| GET | `/admin/twitter/connect` | — |

### Upload Image

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/admin/upload-image` | — |

### Upload Reference Image

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/admin/upload-reference-image` | — |

### Users

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/users` | — |
| POST | `/admin/users` | — |
| GET | `/admin/users/:id` | — |
| POST | `/admin/users/:id` | — |
| POST | `/admin/users/:id/delete` | — |
| POST | `/admin/users/:id/reset-2fa` | — |
| POST | `/admin/users/:id/test-2fa` | — |
| GET | `/admin/users/new` | — |

### Utm

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/utm` | — |
| POST | `/admin/utm/:id/delete` | — |
| GET | `/admin/utm/:id/metrics` | — |
| POST | `/admin/utm/:id/metrics/add` | — |
| POST | `/admin/utm/create` | — |

### Video

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/video` | — |
| POST | `/admin/video` | — |
| POST | `/admin/video/job/:id/delete` | — |
| GET | `/admin/video/job/:id/sse` | — |

### Video Configs

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/video-configs` | — |
| POST | `/admin/video-configs/:id/default` | — |
| POST | `/admin/video-configs/:id/delete` | — |
| POST | `/admin/video-configs/:id/move-down` | — |
| POST | `/admin/video-configs/:id/move-up` | — |
| POST | `/admin/video-configs/:id/test` | — |
| POST | `/admin/video-configs/:id/toggle` | — |
| POST | `/admin/video-configs/save` | — |

### Video Projects

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/video-projects` | — |
| GET | `/admin/video-projects/:id` | — |
| POST | `/admin/video-projects/:id/delete` | — |
| GET | `/admin/video-projects/:id/download` | — |
| POST | `/admin/video-projects/:id/render` | — |
| POST | `/admin/video-projects/:id/save-asset` | — |
| GET | `/admin/video-projects/:id/sse` | — |
| GET | `/admin/video-projects/new` | — |
| POST | `/admin/video-projects/save` | — |

### Webhooks

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/webhooks` | === Webhooks === |
| POST | `/admin/webhooks` | — |
| POST | `/admin/webhooks/:id` | — |
| POST | `/admin/webhooks/:id/delete` | — |

### Websites

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/websites` | — |
| POST | `/admin/websites` | — |
| POST | `/admin/websites/:id` | — |
| POST | `/admin/websites/:id/delete` | — |
| GET | `/admin/websites/:id/edit` | — |
| GET | `/admin/websites/new` | — |

### Wizard

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/wizard/:id` | — |
| POST | `/admin/wizard/:id` | — |
| POST | `/admin/wizard/email-channel/test-send` | CW-177: test de envío con la configuración del wizard de email-channel (puede no estar guardada aún en email_configs). Soporta providers de API key y SMTP; reteiamailing envía mediante campañas y no admite envío único de prueba. |

### Wizards

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/wizards` | — |

### Wordpress Sites

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/wordpress-sites` | — |
| POST | `/admin/wordpress-sites` | — |
| POST | `/admin/wordpress-sites/:id` | — |
| POST | `/admin/wordpress-sites/:id/delete` | — |
| GET | `/admin/wordpress-sites/:id/edit` | — |
| POST | `/admin/wordpress-sites/:id/test` | — |
| GET | `/admin/wordpress-sites/new` | — |

### Youtube

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/youtube` | — |
| GET | `/admin/youtube/:id` | — |
| GET | `/admin/youtube/:id/analytics` | — |
| POST | `/admin/youtube/:id/delete` | — |
| POST | `/admin/youtube/:id/refresh` | — |
| POST | `/admin/youtube/:id/test` | — |
| GET | `/admin/youtube/callback` | — |
| GET | `/admin/youtube/connect` | — |

## 🛠️ Herramientas MCP

El servidor MCP expone las siguientes herramientas para integraciones externas (por ejemplo, SgChat). La lista puede restringirse desde **Configurar → Conexión con SgChat → Herramientas permitidas**.

### accounts.list

Lista las cuentas sociales conectadas de todas las redes soportadas (solo lectura). Devuelve id, network, label, status (valid|expired) y last_test_at. Scope: si el servidor MCP tiene tenant configurado (MCP_TENANT_ID), solo ve cuentas de ese tenant.

### accounts.test

Dispara el test real de conexión de una cuenta social (solo lectura; no publica ni modifica nada). Requiere el id de la cuenta (de accounts.list); network es opcional y disambigúa ids repetidos entre redes. Redes sin test implementado devuelven ok=false con el detalle. Scope: respeta el tenant configurado del servidor MCP.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| id | number | Sí | ID interno de la cuenta (según accounts.list) |
| network | string | No | Red social (opcional, para disambiguar) |

### create_draft

Crea un borrador con título, contenido, tipo y estado.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| title | string | Sí | Título del borrador |
| content | string | Sí | Cuerpo del borrador |
| content_type | string | Sí | — |
| status | string | No | — |

### entitlements.get

Devuelve los entitlements del tenant del servidor MCP (shape firmado entitlements.get.v1: schema_version, tenant_id, status, plan, flags, partner_id, fetched_at). Solo lectura. Scope: sin argumentos resuelve siempre para el tenant configurado del servidor (MCP_TENANT_ID), nunca para otro tenant; con tenant_ref (solo scope owner) resuelve desde el registro local (tablas tenants + entitlement_snapshots).

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| tenant_ref | string | No | Slug/id del tenant a consultar (opcional; solo scope owner) |

### generate_content

Genera texto usando el proveedor LLM configurado en el panel.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| prompt | string | Sí | Prompt de usuario |
| system | string | No | Instrucciones de sistema opcionales |
| temperature | number | No | Temperatura de muestreo opcional |
| maxTokens | number | No | Máximo de tokens opcional |

### get_account_credentials

Exporta credenciales descifradas de cuentas sociales para importación segura por SgChat. Solo lectura; requiere habilitación explícita porque expone tokens.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| platform | string | No | Filtrar por plataforma (opcional) |
| account_id | number | No | Filtrar por ID interno de cuenta (opcional) |

### get_content_inventory

Inventario reciente de activos de contenido: borradores, imágenes, videos, audio, composiciones y proyectos de video.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| limit | number | No | Máximo de resultados (1-100, default 20) |

### get_deploy_status

Estado de los destinos de deploy configurados (comway.com.ar, comway.com.py). Nota: no existe tabla de histórico de deploys; devuelve los sitios configurados.

### get_metrics

Obtiene el resumen de rendimiento por red social de los últimos N días.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| days | number | No | Cantidad de días hacia atrás (default: 30) |

### get_publication_status

Lista publicaciones recientes con filtros opcionales de estado, canal y fecha. Devuelve id, canal, estado, fecha agendada, fecha publicada y título del borrador.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| status | string | No | Estado de la publicación |
| channel | string | No | Canal de publicación |
| since | string | No | Fecha ISO mínima de creación |
| limit | number | No | Máximo de resultados (1-100, default 20) |

### get_recent_analytics

Resumen de KPIs y analytics de los últimos N días (default 30). Incluye rendimiento por canal, vistas del blog y totales de LinkedIn.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| days | number | No | Cantidad de días hacia atrás (default: 30) |

### guard_check

Ejecuta la cascada de guardrails de seguridad sobre un prompt y devuelve el veredicto. OFF por defecto; habilitar solo cuando SgChat requiera validación explícita.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| prompt | string | Sí | Prompt de usuario a evaluar |

### list_campaigns

Lista las campañas editoriales del panel.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| status | string | No | — |

### list_drafts

Lista los 20 borradores más recientes con id, título, tipo de contenido y estado.

### list_published_content

Lista contenido publicado exitosamente, deduplicado por borrador maestro. Devuelve el texto canónico (versión más extensa) y las redes donde se publicó, con variant_len de cada publicación. READ-only. Útil para ingestión incremental en RAG.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| since | string | No | Fecha ISO mínima de first_published_at (incremental) |
| limit | number | No | Máximo de resultados (1-100, default 50) |

### schedule_post

Agenda una publicación a partir de un borrador en un canal y fecha determinados.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| draft_id | number | Sí | ID del borrador |
| channel | string | Sí | — |
| scheduled_at | string | Sí | Fecha/hora ISO de publicación |

### social_list_inbound

Lista mensajes entrantes de redes sociales (comentarios, menciones, DMs) filtrados por red, estado y fecha. Devuelve id, red, tipo, autor, texto, permalink y timestamp.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| channel | string | No | Red social |
| status | string | No | Estado del mensaje |
| since | string | No | Fecha ISO mínima de recepción |
| limit | number | No | Máximo de resultados (1-100, default 20) |

### social_reply

Encola una respuesta a un mensaje entrante de red social. Por defecto queda pendiente de aprobación humana (HITL); no publica automáticamente.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| platform | string | Sí | Red social |
| target_id | string | Sí | ID interno o external_item_id del mensaje |
| text | string | Sí | Texto de la respuesta |
| auto_approve | boolean | No | Aprobar automáticamente (requiere configuración explícita; default false) |

### tenant.enable

Propone (HITL, no escribe) activar o crear un tenant (scope owner; canal MCP inverso Odoo). Devuelve la propuesta AWAITING_HUMAN_APPROVAL con el diff exacto; un humano la aplica en el panel (Co-Work). Con tenant_ref reactiva ese tenant (404 si no existe); sin tenant_ref acuña un slug opaco único y lo crea. Persiste plan/flags en entitlement_snapshots (flags restringidos a las claves conocidas del bundle). Idempotente por idempotency_key.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| idempotency_key | string | Sí | Clave de idempotencia (replay = 409 con el resultado original) |
| tenant_ref | string | No | Slug/id del tenant a reactivar (opcional; sin él se crea uno nuevo) |
| partner_id | string | No | Partner comercial de Odoo (opcional) |
| plan | string | Sí | Plan comercial a persistir |
| flags | object | No | Overrides de flags conocidos del bundle (claves desconocidas se ignoran) |
| effective_at | string | No | Fecha efectiva ISO (opcional, informativo) |
| reason | string | No | Motivo comercial (opcional, informativo) |

### tenant.set_plan

Propone (HITL, no escribe) cambiar el plan/flags de un tenant existente (scope owner; canal MCP inverso Odoo); un humano la aplica en el panel (Co-Work), conservando su status actual. Upsert del snapshot de entitlement_snapshots. 404 si el tenant no existe. Idempotente por idempotency_key.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| idempotency_key | string | Sí | Clave de idempotencia (replay = 409 con el resultado original) |
| tenant_ref | string | Sí | Slug/id del tenant |
| plan | string | Sí | Nuevo plan comercial |
| flags | object | No | Overrides de flags conocidos del bundle (claves desconocidas se ignoran) |
| effective_at | string | No | Fecha efectiva ISO (opcional, informativo) |
| reason | string | No | Motivo comercial (opcional, informativo) |

### tenant.suspend

Propone (HITL, no escribe) suspender un tenant (soft; scope owner; canal MCP inverso Odoo); un humano la aplica en el panel (Co-Work). reason "debt" marca suspended_debt; cualquier otro motivo, suspended_voluntary. Conserva plan/flags del último snapshot. PROHIBIDO suspender el tenant "default" (409). Idempotente por idempotency_key.

| Parámetro | Tipo | Requerido | Descripción |
|---|---|---|---|
| idempotency_key | string | Sí | Clave de idempotencia (replay = 409 con el resultado original) |
| tenant_ref | string | Sí | Slug/id del tenant a suspender |
| reason | string | Sí | Motivo: "debt" (deuda) o cualquier otro (voluntario) |
| effective_at | string | No | Fecha efectiva ISO (opcional, informativo) |

## 🪝 Webhooks salientes

El panel puede notificar eventos a URLs configuradas por el usuario en **Administrar → Avisos automáticos**. Los eventos soportados incluyen cambios de estado en publicaciones, generaciones completadas y reportes listos. Para más detalles ver la guía de Webhooks.

## 🔄 Regenerar esta referencia

```bash
cd /home/claude/comway-FINAL/panel
bun run scripts/generate-api-docs.ts
```

Esto actualiza `docs/api/openapi.json` y `docs/guides/API_REFERENCE.md` a partir del código fuente actual.

---

_Generado el 2026-11-12 para Reteia Panel API 1.0.0._
