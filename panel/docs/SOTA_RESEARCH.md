---
title: Investigación SOTA - Reteia
description: Avance parcial guardado. Continúa en sección 2.
audience: internal
tags: [sota, research, investigacion, reteia]
last_verified: 2026-09-04
status: draft
---
# Investigación SOTA - Reteia

> Fecha: 2026-08-05
> Ámbito: APIs de ads, wizard UX/onboarding y competidores en social media management
> Ruta: `/home/claude/comway-FINAL/panel/docs/SOTA_RESEARCH.md`

---

## 1. APIs de publicidad de redes sociales

### Tabla comparativa

| Plataforma | URL oficial | Auth | Scopes principales | Jerarquía | Rate limits (aprox.) | Aprobación requerida |
|---|---|---|---|---|---|---|
| **Meta Marketing API** | [developers.facebook.com/docs/marketing-api](https://developers.facebook.com/docs/marketing-api/) | OAuth 2.0 | `ads_read`, `ads_management`, `business_management` | Cuenta → Campaign → Ad Set → Ad → Creative | BUC: ~5.000–190.000+ pts/hora según tier + 40 × audiencias activas; insights ~5 req/min en algunos casos | Sí: App Review + Business Verification para permisos avanzados |
| **LinkedIn Campaign Manager API** | [learn.microsoft.com/en-us/linkedin/marketing](https://learn.microsoft.com/en-us/linkedin/marketing/) | OAuth 2.0 | `r_ads`, `rw_ads`, `r_ads_reporting`, `r_basic_profile` | Cuenta → Campaign Group → Campaign → Creative | Límites diarios y por minuto por app/miembro (documentados por endpoint) | Sí: acceso de partner/developer y rol en cuenta de ads |
| **X Ads API** | [developer.x.com/en/docs/x-ads-api](https://developer.x.com/en/docs/x-ads-api) | OAuth 1.0a | N/A (OAuth 1.0a keys) | Account → Campaign → Line Item → Promoted Tweet/Creative | Por endpoint; documentado por recurso | Sí: registro en developer.x.com + aplicación separada para Ads API |
| **TikTok Marketing API** | [ads.tiktok.com/marketing_api/docs](https://ads.tiktok.com/marketing_api/docs) | OAuth 2.0 | `ads_read`, `ads_management`, etc. vía app partner | Advertiser → Campaign → Ad Group → Ad → Creative | Por endpoint; requiere throttle y retry | Sí: app partner review + vínculo de cuenta publicitaria |
| **Pinterest API v5** | [developers.pinterest.com/docs/api/v5](https://developers.pinterest.com/docs/api/v5/) | OAuth 2.0 | `ads:read`, `ads:write`, `pins:read`, `pins:write`, `user_accounts:read` | Ad Account → Campaign → Ad Group → Ad → Pin | Trial: ~1.000 req/día; Standard: org read 1.000/min, ads read 120.000/min, ads write 400/min | Sí: trial → standard access review |

### 1.1 Meta Marketing API (Facebook/Instagram Ads)

- **URL oficial:** https://developers.facebook.com/docs/marketing-api/
- **Endpoints principales:**
  - `GET|POST /act_<AD_ACCOUNT_ID>/campaigns`
  - `GET|POST /act_<AD_ACCOUNT_ID>/adsets`
  - `GET|POST /act_<AD_ACCOUNT_ID>/ads`
  - `GET|POST /act_<AD_ACCOUNT_ID>/adcreatives`
  - `GET /act_<AD_ACCOUNT_ID>/insights`
- **Autenticación:** OAuth 2.0. Tipos de token: short-lived (~1–2 h), long-lived (60 días), system user (no expira). Se recomienda system user para producción.
- **Scopes:** `ads_read` (lectura), `ads_management` (CRUD), `business_management` (assets de BM).
- **Objetivos de campaña:** AWARENESS, TRAFFIC, ENGAGEMENT, LEADS, SALES, APP_PROMOTION, etc.
- **Audiencias:** Custom Audiences (listas, web, app), Lookalike Audiences, Saved Audiences, Retargeting por engagement.
- **Rate limits:** Business Use Case (BUC). Fórmula reportada para Standard Access: `5.000 + 40 × active custom audiences` por hora por ad account; Advanced Access: `190.000 + 40 × active custom audiences`. Insights tiene límite más restrictivo reportado (~5 req/min por cuenta en algunos contextos).
- **Aprobación:** App Review + Business Verification para `ads_management` y permisos avanzados.

### 1.2 LinkedIn Campaign Manager API

- **URL oficial:** https://learn.microsoft.com/en-us/linkedin/marketing/
- **Endpoints principales:**
  - `GET|POST /adAccounts`
  - `GET|POST /adCampaignGroups`
  - `GET|POST /adCampaigns`
  - `GET|POST /adCreatives`
  - `GET /adAnalytics` (por campaign, creative, etc.)
- **Autenticación:** OAuth 2.0 con tokens de 60 días; requiere re-autenticación.
- **Scopes:** `r_ads` (lectura), `rw_ads` (lectura/escritura), `r_ads_reporting`, `r_basic_profile`.
- **Objetivos:** AWARENESS, CONSIDERATION, CONVERSION.
- **Audiencias:** Matched Audiences (listas de contactos, retargeting web, account targeting), Lookalike, segmentación demográfica/profesional nativa.
- **Rate limits:** Límites diarios y por minuto por aplicación y por miembro; varían por categoría de endpoint.
- **Aprobación:** Sí, requiere aplicación de partner y rol asignado en la cuenta publicitaria.

### 1.3 X Ads API

- **URL oficial:** https://developer.x.com/en/docs/x-ads-api
- **Base:** `https://ads-api.x.com/12/...` (v12 en 2026).
- **Endpoints principales:**
  - `GET|POST /accounts/:account_id/campaigns`
  - `GET|POST /accounts/:account_id/line_items`
  - `GET|POST /accounts/:account_id/promoted_tweets`
  - `GET /stats/accounts/:account_id` (analytics)
- **Autenticación:** OAuth 1.0a (signing por request). No usa OAuth 2.0 para writes.
- **Scopes:** No aplica; se autorizan keys/tokens de app + usuario.
- **Objetivos:** REACH, VIDEO_VIEWS, APP_INSTALLS, WEBSITE_CLICKS, ENGAGEMENTS, FOLLOWERS.
- **Audiencias:** Tailored Audiences (custom), retargeting web/app, targeting por intereses/keywords/seguidores.
- **Rate limits:** Por endpoint; documentados por recurso en la referencia de X.
- **Aprobación:** Registro en developer.x.com + aplicación separada e independiente para acceso a Ads API.

### 1.4 TikTok Marketing API

- **URL oficial:** https://ads.tiktok.com/marketing_api/docs
- **Versión:** v1.3 (base: `https://business-api.tiktok.com/open_api/v1.3/...`).
- **Endpoints principales:**
  - `GET|POST /open_api/v1.3/campaign/get/`, `/campaign/create/`
  - `/adgroup/get/`, `/adgroup/create/`
  - `/ad/get/`, `/ad/create/`
  - `/creative/*`
  - `/report/integrated/get/`
- **Autenticación:** OAuth 2.0 authorization-code flow.
- **Scopes:** `ads_read`, `ads_management`, etc., vía app partner.
- **Objetivos:** TRAFFIC, CONVERSIONS, APP_PROMOTION, VIDEO_VIEWS, REACH, etc.
- **Audiencias:** Custom Audiences (listas, web, app), Lookalike, Saved Audiences.
- **Rate limits:** Por endpoint; TikTok recomienda throttling y retries con backoff.
- **Aprobación:** Sí, la app debe ser aprobada como partner y vincularse a una cuenta publicitaria.

### 1.5 Pinterest API v5

- **URL oficial:** https://developers.pinterest.com/docs/api/v5/
- **Endpoints principales:**
  - `GET|POST /ad_accounts/:ad_account_id/campaigns`
  - `GET|POST /ad_accounts/:ad_account_id/ad_groups`
  - `GET|POST /ad_accounts/:ad_account_id/ads`
  - `GET /ad_accounts/:ad_account_id/analytics`
  - `GET|POST /pins`, `/boards`
- **Autenticación:** OAuth 2.0 con refresh tokens.
- **Scopes:** `ads:read`, `ads:write`, `pins:read`, `pins:write`, `user_accounts:read`, `catalogs:read/write`.
- **Objetivos:** AWARENESS, CONSIDERATION, CONVERSION, OFFLINE_SALES, etc.
- **Audiencias:** Customer lists, actalike (lookalike), retargeting de engagement/Pinterest Tag, intereses/keywords.
- **Rate limits:**
  - Trial: ~1.000 req/día por app.
  - Standard: org read 1.000/min, ads read 120.000/min, ads write 400/min.
- **Aprobación:** Nueva app empieza en trial/sandbox; para producción se solicita standard access review.

---

*Avance parcial guardado. Continúa en sección 2.*

## 2. Wizard UX / onboarding para SaaS

### 2.1 Patrones de UI comprobados

- **Indicador de progreso visible:** barras de progreso, steps numerados o stepper horizontal/vertical. Debe comunicar "Paso X de Y" y permitir volver a pasos previos cuando sea posible.
- **Navegación clara:** botones *Previous* / *Next* con estados deshabilitados cuando hay errores de validación. El botón primario debe indicar la acción (ej. "Conectar cuenta", "Crear campaña").
- **Progresión ganada (*earned progression*):** cada paso debe acercar al usuario a su "ah-ha moment". No mostrar toda la configuración de golpe; revelar opciones avanzadas bajo demanda.
- **Escape hatches:** permitir *Skip* o "Configurar más tarde" en pasos no críticos, pero no en pasos que bloqueen el valor (ej. conexión de cuenta publicitaria).
- **Validación inline:** validar campos antes de avanzar; mostrar errores específicos y accionables. Usar `aria-describedby` y `aria-live="polite"` para lectores de pantalla.

### 2.2 Configuración parcial y persistencia

- **Guardado automático de borrador:** persistir estado en servidor (PATCH `/api/onboarding-drafts`) con fallback a `localStorage`.
- **Modelo de datos sugerido:** `{wizardId, currentStep, data: {step1: {...}, ...}, updatedAt, status}`.
- **Restauración al volver:** al montar el wizard, intentar recuperar del servidor primero; si no existe, usar borrador local.
- **Indicador de estado:** mostrar "Borrador guardado" o "Último guardado a las ..." para reducir ansiedad del usuario.
- **Resumen antes de finalizar:** pantalla de review editable que permita corregir sin retroceder muchos pasos.

### 2.3 Test de conexión dentro del wizard

- **Validación no destructiva:** antes de guardar credenciales, ofrecer un botón "Probar conexión" que haga una llamada de lectura segura (ej. `GET /me` o listar cuentas de ads) sin modificar datos.
- **Feedback inmediato:** spinner + mensaje de éxito/error con detalle técnico mínimo y acción sugerida.
- **Reintentos con backoff:** si la API devuelve 429 o 5xx, mostrar "Reintentando en X segundos...".
- **OAuth integrado:** para Meta/LinkedIn/TikTok/Pinterest, el paso de conexión debe abrir el flujo OAuth en popup o redirect, luego volver al wizard con el token.
- **Selección de cuenta:** tras autenticar, permitir elegir la cuenta publicitaria/ad account a vincular (muchos usuarios tienen varias).

### 2.4 Accesibilidad y responsive

- **WCAG 2.2 AA:** jerarquía de encabezados (`h1` título del wizard, `h2` título del paso), foco determinista al navegar, navegación por teclado completa.
- **Anuncio de progreso:** lectores de pantalla deben escuchar "Paso 2 de 5: Configurar cuenta publicitaria".
- **Mensajes de error accesibles:** asociar errores a campos con `aria-describedby`; usar `role="alert"` para errores globales.
- **Responsive:** stepper horizontal en desktop; stepper vertical o dropdown de progreso en móvil. Controles táctiles ≥ 44×44 px.

### 2.5 Ejemplos de referencia

- **Stripe Connect:** wizard de onboarding con validación de cuenta bancaria, documentación y sandbox para probar.
- **Airtable:** wizard de primera app + checklist post-onboarding; genera datos demo para evitar estados vacíos.
- **Notion/Slack:** onboarding basado en tareas/checklist más que wizard lineal; útil cuando los pasos no son estrictamente secuenciales.
- **Vercel/Linear:** flujos de 3–4 pasos con test de conexión (deploy preview, import repo) integrado.

---

## 3. Competidores en social media management

### 3.1 Tabla comparativa

| Herramienta | Redes soportadas | Maneja ads pagos | Wizard de config. | Precio entrada (2026) | Fortalezas | Debilidades |
|---|---|---|---|---|---|---|
| **Agorapulse** | 11+: FB, IG, X, LI, YT, Pinterest, TikTok, GMB, Threads, Bluesky, Reddit (monitoring) | Sí, en planes altos; ad comments monitor | Limitado | ~$79/usuario/mes | Inbox unificado, ROI calculator, reporting, social listening | Precio alto, escalado por usuario, UX más enterprise |
| **Hootsuite** | FB, IG, LI, X, TikTok, YT, Pinterest, etc. | Sí (AdEspresso para Meta ads; boosting) | Limitado / guías | ~$99/mes (1 usuario, 10 cuentas) | Histórico, social listening amplio, enterprise | Caro, curva de aprendizaje, soporte variable |
| **Buffer** | 12 redes: FB, IG, LI, X, Pinterest, TikTok, YT, Threads, Bluesky, etc. | No campañas completas; boosting limitado | Mínimo (UI simple) | $0 (3 canales) / $5 por canal/mes | Simplicidad, precio transparente, rápido de usar | Sin gestión avanzada de ads, sin inbox unificado, sin listening |
| **Sprout Social** | FB, IG, LI, X, Pinterest, TikTok, YT, Threads, Messenger | Sí (boosting FB, paid promotion) | Guias + product tour | ~$199/usuario/mes | Enterprise, analytics avanzado, listening, IA | Muy caro, complejo, sobre-ingeniería para SMBs |
| **Later** | IG, FB, TikTok, Pinterest, LI, X, YT Shorts | No es su foco; planificación orgánica | Sí, wizard visual de contenido | ~$16.67/mes (plan anual básico) | Planificación visual, calendario drag-and-drop, enfocado en creadores | Débil en ads, reporting limitado, menos redessociales que Hootsuite |
| **Metricool** | IG, TikTok, X, LI, FB, Pinterest, YT, Threads, Bluesky, GMB, Twitch | Sí: Google Ads, Meta Ads (FB/IG), Pinterest Ads | Sí, conexiones guiadas | ~$18/mes (5 marcas) | Precio accesible, all-in-one (social + ads + web), reportes automáticos | Menos profundo en engagement/inbox, UI menos pulida |
| **Taplio** | Solo LinkedIn | No (enfoque en contenido orgánico personal) | Sí, wizard de primeros pasos | Desde ~$39/mes | Especializado en personal branding en LinkedIn, AI writing, lead finder | Solo LinkedIn, no multi-red, no ads |

### 3.2 Análisis por competidor

#### Agorapulse
- **Redes:** amplio soporte incluyendo Threads, Bluesky y Reddit (monitoring).
- **Ads:** ad comments monitoring y ads reports en planes Advanced; no es un DSP completo.
- **Wizard:** no destaca por un wizard de configuración de ads robusto.
- **Fortalezas:** inbox unificado, social CRM, ROI calculator, branded reports.
- **Debilidades:** precio por usuario; onboarding puede sentirse pesado para equipos pequeños.

#### Hootsuite
- **Redes:** cobertura muy amplia.
- **Ads:** AdEspresso para Meta; boosting integrado.
- **Wizard:** guías y templates, no un wizard paso a paso nativo fuerte.
- **Fortalezas:** escala enterprise, listening, integrations.
- **Debilidades:** precio, complejidad, requiere tiempo para configurar.

#### Buffer
- **Redes:** amplio soporte para publishing.
- **Ads:** prácticamente no gestiona campañas pagas.
- **Wizard:** onboarding minimalista; no hay wizard de ads.
- **Fortalezas:** simplicidad extrema, precio por canal.
- **Debilidades:** carece de ads management, social listening e inbox unificado.

#### Sprout Social
- **Redes:** completo.
- **Ads:** paid promotion y boosting; no gestión profunda de campañas multiplataforma.
- **Wizard:** product tour y guías, no wizard de configuración de ads.
- **Fortalezas:** analytics, listening, IA, enterprise.
- **Debilidades:** el más caro del segmento, curva de aprendizaje pronunciada.

#### Later
- **Redes:** fuerte en IG, TikTok, Pinterest; creciendo en LI/X.
- **Ads:** no es su foco.
- **Wizard:** wizard visual de planificación de contenido.
- **Fortalezas:** planificación visual, calendario, enfocado en creadores.
- **Debilidades:** poca profundidad en ads y reporting.

#### Metricool
- **Redes:** amplio, incluyendo Twitch y Threads.
- **Ads:** integra Google Ads, Meta Ads y Pinterest Ads para reporting y gestión básica.
- **Wizard:** sí, conexiones guiadas por marca.
- **Fortalezas:** precio competitivo, all-in-one, reportes automáticos.
- **Debilidades:** menos sofisticado en colaboración/inbox, UX más funcional que pulida.

#### Taplio
- **Redes:** LinkedIn únicamente.
- **Ads:** no aplica.
- **Wizard:** wizard de inicio para personal brand.
- **Fortalezas:** nicho muy definido, AI writing, lead finder, viral post library.
- **Debilidades:** no escala a multi-red ni a ads.

### 3.3 Brechas y oportunidades para Reteia

1. **Wizard de conexión de ads multiplataforma:** ningún competidor ofrece un wizard unificado que guíe paso a paso la conexión de Meta, LinkedIn, X, TikTok y Pinterest con test de conexión y selección de ad account.
2. **Gestión de ads para PYMEs/latam:** la mayoría de las herramientas están pensadas para mercados enterprise (Sprout, Hootsuite) o solo publishing (Buffer). Hay espacio para una solución accesible con ads.
3. **Onboarding contextual por objetivo:** pocos competidores personalizan el wizard según el objetivo del usuario (ej. "quiero vender más", "quiero generar leads", "quiero crecer mi marca personal").
4. **Precio transparente y por uso:** Metricool y Buffer lo hacen bien; Reteia puede diferenciarse con un modelo basado en consumo o número de campañas activas en lugar de usuarios.
5. **Integración contenido orgánico + paid:** la mayoría separa scheduling de ads. Reteia puede unificar la creación de contenido orgánico y su impulso pago en un mismo flujo.
6. **Soporte local e idioma:** herramientas globales tienen soporte limitado en español/latam; soporte localizado y plantillas en español es una ventaja.
7. **IA generativa integrada en el wizard:** sugerir objetivos, audiencias, presupuestos y creativos basados en el sector del usuario durante el setup inicial.

---

*Avance parcial guardado. Continúa en sección 4.*

## 4. Recomendaciones concretas para Reteia

### 4.1 Arquitectura de integración de ads

1. **Crear una capa de adaptadores (`adapters/ads/<platform>.ts`)** que normalice:
   - Jerarquía: `AdAccount → Campaign → AdGroup/AdSet/LineItem → Ad → Creative`.
   - Objetivos comunes: `AWARENESS`, `TRAFFIC`, `ENGAGEMENT`, `LEADS`, `SALES`, `APP_INSTALLS`.
   - Métricas: `impressions`, `clicks`, `spend`, `conversions`, `ctr`, `cpc`, `cpm`, `reach`, `video_views`.
2. **Autenticación modular:** reutilizar el OAuth existente del panel para cada red, pero agregar scopes específicos de ads (ej. `ads_read`, `ads_management` para Meta; `r_ads`, `rw_ads` para LinkedIn).
3. **Manejo centralizado de rate limits:** parsear headers como `x-business-use-case-usage` (Meta), `X-Rate-Limit-*` (LinkedIn/X) y aplicar throttling adaptativo + retry con backoff exponencial.
4. **Almacenamiento de tokens:** extender el modelo `accounts` con campos `ad_account_id`, `ad_access_token`, `token_expires_at`, `scopes`, `connection_status`.
5. **Jobs asíncronos para reporting:** no consultar métricas en tiempo real en cada request; usar workers/cron que pullen insights y guarden en tablas propias (`ad_insights`, `ad_campaigns`).

### 4.2 Wizard de onboarding para ads

1. **Ubicación:** nuevo flujo `/admin/onboarding/ads` accesible desde `/admin/accounts` o al primer login si no hay cuentas de ads conectadas.
2. **Pasos propuestos (5–6):**
   1. **Bienvenida + objetivo:** "¿Qué querés lograr?" (ventas, leads, tráfico, awareness).
   2. **Selección de plataformas:** checklist de Meta, LinkedIn, X, TikTok, Pinterest.
   3. **Conexión OAuth + test:** para cada plataforma seleccionada, abrir popup OAuth, luego "Probar conexión" listando cuentas publicitarias disponibles.
   4. **Selección de ad account:** elegir la cuenta publicitaria por plataforma (muchos usuarios tienen varias).
   5. **Configuración inicial:** moneda, zona horaria, presupuesto diario sugerido, público objetivo inicial (reutilizar datos de campañas editoriales orgánicas).
   6. **Resumen y activación:** pantalla de review editable; botón "Finalizar y crear mi primera campaña".
3. **Persistencia:** guardar borrador del wizard en tabla `onboarding_drafts` con `PATCH /api/onboarding-drafts/:id`; fallback a `localStorage`.
4. **Test de conexión:** endpoint `POST /api/ads/:platform/test-connection` que haga una llamada de lectura segura (ej. listar ad accounts o `GET /me`) y devuelva `{ok, accounts[], error}`.
5. **Feedback visual:** estados "Conectando...", "Conexión exitosa", "Error: scope faltante" con link a documentación de la red.

### 4.3 Diferenciación frente a competidores

1. **Wizard unificado multiplataforma:** ningún competidor ofrece un setup paso a paso de Meta + LinkedIn + X + TikTok + Pinterest en un mismo flujo.
2. **Contenido orgánico → paid:** aprovechar que Reteia ya genera campañas editoriales; agregar un botón "Impulsar campaña" que convierta posts orgánicos en ads con un par de clics.
3. **Presupuesto y audiencias sugeridos por IA:** durante el wizard, usar el LLM para recomendar objetivo, presupuesto inicial y segmentación basado en el sector y campañas previas.
4. **Enfoque PYME/latam:** precio accesible, soporte en español, plantillas localizadas y flujos simplificados vs. Sprout/Hootsuite.
5. **Reporting unificado:** dashboard que combine métricas orgánicas y pagas por campaña, algo que Buffer/Later no hacen y que Hootsuite/Sprout hacen a alto costo.

### 4.4 Roadmap sugerido (MVP → escalado)

| Fase | Alcance | Plataformas | Tiempo estimado |
|---|---|---|---|
| **MVP** | Lectura de campaigns e insights; wizard de conexión; dashboard básico | Meta + LinkedIn | 4–6 semanas |
| **Fase 2** | Crear/editar/pausar campaigns y ad sets; test de conexión mejorado | Meta + LinkedIn + X | +4 semanas |
| **Fase 3** | Soporte completo TikTok + Pinterest; audiencias custom/lookalike | 5 plataformas | +6 semanas |
| **Fase 4** | Optimización automática con IA, reporting avanzado, A/B testing de ads | 5 plataformas | +8 semanas |

### 4.5 Riesgos y mitigaciones

- **Aprobaciones de plataformas:** Meta, LinkedIn, X, TikTok y Pinterest requieren app review. **Mitigación:** iniciar los trámites en paralelo y usar cuentas de desarrollo/sandbox para el MVP.
- **Rate limits agresivos:** especialmente Meta BUC y Pinterest trial. **Mitigación:** jobs asíncronos, caché de métricas y throttling adaptativo.
- **OAuth 1.0a de X:** más complejo que OAuth 2.0. **Mitigación:** usar librerías oficiales o unificadas (como `twitter-api-v2` o un `unified.to`) o dejar X para fase 2.
- **Cambios en APIs:** versionado y deprecaciones. **Mitigación:** abstraer la integración en adapters y monitorear changelogs oficiales.

---

## Referencias y links oficiales citados

### APIs de ads

- Meta Marketing API: https://developers.facebook.com/docs/marketing-api/
- Meta Marketing API - Insights: https://developers.facebook.com/docs/marketing-api/insights
- Meta Graph API Rate Limits: https://developers.facebook.com/docs/graph-api/overview/rate-limiting/
- LinkedIn Marketing API: https://learn.microsoft.com/en-us/linkedin/marketing/
- LinkedIn Marketing API - Rate Limits: https://learn.microsoft.com/en-us/linkedin/marketing/rate-limits
- X Ads API: https://developer.x.com/en/docs/x-ads-api
- X Developer Portal: https://developer.x.com/
- TikTok Marketing API: https://ads.tiktok.com/marketing_api/docs
- TikTok for Developers: https://developers.tiktok.com/
- Pinterest API v5: https://developers.pinterest.com/docs/api/v5/
- Pinterest Rate Limits: https://developers.pinterest.com/docs/api/v5/#section/Rate-limits

### Wizard UX / onboarding

- Stripe API Onboarding: https://docs.stripe.com/connect/api-onboarding
- Airtable Onboarding Wizard: https://www.candu.ai/blog/airtables-best-wizard-onboarding-flow
- Best Practices for Wizard UI Design: https://lollypop.design/blog/2026/january/wizard-ui-design/
- Wizard UI Pattern: https://www.eleken.co/blog-posts/wizard-ui-pattern-explained
- Progressive Disclosure UX: https://lollypop.design/blog/2025/may/progressive-disclosure/
- Onboarding Wizard Design Skill (RampStack): https://rampstack.co/skills/onboarding-wizard-design
- WCAG 2.2 Accessible Forms: https://www.reform.app/blog/wcag-guidelines-accessible-forms
- Utah Design System - Step Indicators: https://designsystem.utah.gov/library/components/widgetsIndicators/stepIndicators
- Visa Accessibility - Progress Steps: https://developer.visa.com/pages/accessibility/navigation/nav-008

### Competidores

- Agorapulse: https://www.agorapulse.com/
- Hootsuite: https://www.hootsuite.com/
- Buffer: https://buffer.com/
- Sprout Social: https://sproutsocial.com/
- Later: https://later.com/
- Metricool: https://metricool.com/
- Taplio: https://taplio.com/
- Comparativa Metricool vs alternativas: https://metricool.com/metricool-vs/
- Zapier - Best social media management tools 2026: https://zapier.com/blog/best-social-media-management-tools/
- Planable - Agorapulse alternatives: https://planable.io/blog/agorapulse-alternatives/

---

> Fin del informe SOTA. Este documento es un insumo para decisiones de producto y diseño técnico; los límites de las APIs deben verificarse contra la documentación oficial actualizada antes de implementar.
