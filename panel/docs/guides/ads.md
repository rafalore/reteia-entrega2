---
title: Guía — Publicidad Pagada (Ads)
description: Este módulo permite gestionar campañas publicitarias pagas de Meta, LinkedIn, X, TikTok y Pinterest desde el panel Reteia, incluyendo creación real en las…
audience: user
tags: [guides, ads, guia, publicidad, pagada]
last_verified: 2026-11-12
status: draft
---
# Guía — Publicidad pagada (Ads)

Este módulo permite gestionar campañas publicitarias pagas de Meta, LinkedIn, X, TikTok y Pinterest desde el panel Reteia, incluyendo creación real en las APIs, sincronización de métricas, boost de posts orgánicos, reportes combinados paid + organic, A/B testing de anuncios y optimización automática.

> [!TIP]
> Todo se crea primero en el panel y solo se envía a la red real al hacer clic en **Push**: podés armar y revisar campañas completas sin gastar presupuesto.

## Qué incluye

- **Cuentas de Ads**: se gestionan desde `/admin/ad-accounts` y se almacenan en la tabla `ad_accounts` (compartida con el sync de comentarios de ads).
- **Onboarding guiado**: wizard de 6 pasos para configurar objetivo, plataformas, OAuth, cuentas, settings y review.
- **Campañas**: objetivo, presupuesto, fechas, estrategia de puja y red.
- **Ad Sets / Audiencias**: segmentos, targeting y ubicaciones.
- **Creativos**: imágenes, videos, carruseles y texto.
- **Ads**: unión de ad set + creativo + URL de tracking.
- **Push a plataformas**: botón para crear/actualizar campañas, ad sets, creativos y ads en Meta, LinkedIn, X, TikTok y Pinterest.
- **Métricas**: impresiones, clics, gasto, conversiones, CTR, CPC, CPM, alcance, frecuencia, vistas de video y engagement.
- **Boost de posts**: convertir un borrador o publicación orgánica en un ad pagado.
- **Reporte combinado**: dashboard que une métricas paid (`ad_metrics`) + organic (`social_metrics` / `publications`).
- **A/B testing de ads**: crear variantes de un anuncio, medir y elegir ganador automáticamente.
- **Optimización automática**: pausar ads con CTR bajo o gasto sin conversiones y generar notificaciones.
- **Cola de jobs async**: sincronización de métricas y optimización ejecutadas por jobs en segundo plano.

## URLs del módulo

- Dashboard: `/admin/ads`
- Onboarding: `/admin/onboarding/ads`
- Campañas: `/admin/ads/campaigns`
- Ad Sets: `/admin/ads/adsets`
- Audiencias: `/admin/ads/audiences`
- Creativos: `/admin/ads/creatives`
- Ads: `/admin/ads/ads`
- Métricas: `/admin/ads/metrics`
- Cola de jobs: `/admin/ads/queue`
- Recomendaciones IA: `/admin/ads/recommendations`
- Reporte combinado: `/admin/ads/combined-report`
- Boost desde borrador: `/admin/ads/boost/:draft_id`
- Boost desde publicación: `/admin/ads/boost-publication/:publication_id`

## Permisos necesarios

| Permiso | Rol admin | Rol editor | Descripción |
|---|---|---|---|
| `ads.view` | ✅ | ✅ | Ver el módulo y listados. |
| `ads.manage` | ✅ | ❌ | Crear, editar, eliminar, publicar y optimizar campañas/ad sets/audiencias/creativos/ads. |
| `ads.metrics.sync` | ✅ | ❌ | Forzar sincronización de métricas desde las APIs. |

## 1. Onboarding de Ads

1. Andá a **Redes sociales → Publicidad → Panel de publicidad** (`/admin/ads`).
2. Tocá **Alta** (en Accesos rápidos) o navegá directo a `/admin/onboarding/ads`.
3. Completá los 6 pasos:
   - **Objetivo principal**: elegí el objetivo (awareness, traffic, engagement, leads, sales).
   - **Plataformas publicitarias**: seleccioná las redes donde querés publicar (Meta, LinkedIn, X, TikTok, Pinterest). Las redes sin cuenta conectada aparecen deshabilitadas.
   - **OAuth y prueba de conexión**: seguí los links de autenticación de cada red para obtener el token con los scopes correctos.
   - **Selección de cuentas publicitarias**: vinculá una cuenta de `ad_accounts` por cada plataforma seleccionada.
   - **Moneda, zona horaria, presupuesto y audiencia**: moneda, timezone, presupuesto diario sugerido y audiencia sugerida.
   - **Revisar y finalizar**: resumen de la configuración.
4. Guardá. El progreso se persiste en `wizard_progress` y podés retomarlo en cualquier momento.

## 2. Conectar una cuenta de Ads

1. Andá a **Redes sociales → Cuentas de publicidad** (`/admin/ad-accounts`).
2. Click en **Nueva cuenta**.
3. Seleccioná la red:
   - `meta_ads` — Meta Ads (Facebook / Instagram)
   - `linkedin_ads` — LinkedIn Campaign Manager
   - `x_ads` — X Ads
   - `tiktok_ads` — TikTok Ads
   - `pinterest_ads` — Pinterest Ads
4. Completá el **Ad Account ID** externo (por ejemplo `act_123456789` para Meta, el URN de sponsoredAccount para LinkedIn, etc.).
5. Pegá el **Access Token** encriptado del OAuth de la red.
6. Guardá.
7. Desde el dashboard de Ads (`/admin/ads`) o desde el listado de cuentas, click en **Probar conexión**. El sistema desencripta el token y valida contra la API correspondiente.

> **Seguridad**: el token se almacena encriptado con `PANEL_ENCRYPTION_KEY`. Nunca se muestra en la UI.

## 3. Crear una campaña

1. Andá a **Redes sociales → Publicidad → Campañas**.
2. Click en **Nueva campaña**.
3. Seleccioná la cuenta de Ads.
4. Completá: nombre, objetivo (`AWARENESS`, `TRAFFIC`, `CONVERSIONS`, etc.), estado, presupuesto, tipo de presupuesto (`daily` / `lifetime`), fechas, estrategia de puja y red.
5. Guardá. La campaña se crea localmente en `ad_campaigns`.
6. Para publicarla en la plataforma real, usá el botón **Push**. El conector creará la campaña en la API y guardará el `external_campaign_id`.

### Cambiar estado

Desde el detalle de campaña usá **Pausar / Activar**. Esto alterna entre `ACTIVE` y `PAUSED` tanto localmente como en la plataforma externa (si ya tiene `external_campaign_id`).

## 4. Crear Ad Sets

1. **Redes sociales → Publicidad → Conjuntos de anuncios**.
2. **Nuevo conjunto**.
3. Seleccioná la campaña.
4. Definí: nombre, estado, audiencia (opcional), presupuesto, puja, objetivo de optimización.
5. Los campos **Targeting JSON** y **Placement JSON** aceptan un objeto JSON (por ejemplo `{"age_min":18,"age_max":65}`).
6. Guardá y usá **Push** para crearlo en la plataforma.

## 5. Crear audiencias

1. **Redes sociales → Publicidad → Audiencias**.
2. **Nueva audiencia**.
3. Seleccioná la cuenta y el tipo: `custom`, `lookalike`, `saved` o `retargeting`.
4. Completá origen, ID externo y estimación de tamaño.
5. Para audiencias custom en Meta/LinkedIn podés subir listas de usuarios vía el conector (`addAudienceUsers`).

## 6. Crear creativos

1. **Redes sociales → Publicidad → Creativos**.
2. **Nuevo creativo**.
3. Seleccioná la cuenta, el tipo (`image`, `video`, `carousel`, `text`) y la red.
4. Completá título, cuerpo, CTA, URL y el array de IDs de assets en `asset_ids_json` (por ejemplo `["asset1","asset2"]`).
5. Guardá y usá **Push** para crearlo en la plataforma.

## 7. Crear Ads

1. **Redes sociales → Publicidad → Anuncios**.
2. **Nuevo anuncio**.
3. Vinculá un ad set y un creativo.
4. Completá nombre, estado, URL de tracking y ID externo si ya existe.
5. Guardá y usá **Push** para publicarlo.

## 8. Boost de posts

Convertí un borrador o una publicación orgánica ya publicada en un anuncio pagado.

### Desde un borrador

1. Andá a **Revisar y publicar → Revisar** y abrí el detalle del borrador (`/admin/review/:id`).
2. Click en **Promocionar**.
3. Seleccioná la cuenta de Ads, objetivo, presupuesto y audiencia.
4. El sistema crea localmente una campaña, ad set, creativo y ad usando el contenido del borrador.
5. Revisá y hacé **Push** para publicar en la plataforma.

### Desde una publicación ya publicada

1. Andá a **Publicaciones →** detalle (`/admin/publications/:id`).
2. Click en **Promocionar** (`/admin/ads/boost-publication/:publication_id`).
3. Completá los campos y guardá.
4. Revisá y hacé **Push**.

> El boost crea objetos locales primero; no gasta dinero real hasta que se hace push. Ojo: el push ya es publicación real en la red (ver abajo).

### Boost de Instagram (promocionar un post existente)

Además de crear un anuncio nuevo con imagen + texto, el form de boost permite promocionar un post de Instagram ya publicado:

1. Conectá una **cuenta de Instagram business** desde Integraciones (Conexiones) y publicá al menos un post desde el panel.
2. Abrí el boost desde un borrador aprobado/publicado o desde una publicación (`/admin/ads/boost/:draft_id` o `/admin/ads/boost-publication/:publication_id`).
3. En **Contenido a promocionar** elegí **Post existente de Instagram** y seleccioná la cuenta de Instagram y el post.
4. Completá cuenta de Ads, objetivo y presupuesto, y guardá.

Requisitos y comportamiento:

- La **cuenta de Ads de Meta tiene que estar vinculada a la misma página de Facebook/Instagram** que la cuenta de Instagram: el panel valida que el `page_id` de la cuenta IG coincida con el `network_account_id` (página) de la ad account y muestra un error amigable si no.
- El ad set se crea con placements solo de Instagram (`publisher_platforms: ['instagram']`, `instagram_positions: ['stream', 'story', 'reels', 'explore']`).
- El creativo usa `object_story_id = {page_id}_{ig_media_id}`, el formato de Meta para promocionar media existente.
- Al hacer **Push to network**, la publicación corre en segundo plano via el job `boost_push` de la cola de ads: crea campaña → ad set → creativo → ad en la Marketing API, guardando cada external ID apenas se crea. Si una etapa falla, el error queda registrado por etapa (p.ej. `Etapa 'ad set': ...`) y el reintento solo crea lo que falta, sin duplicar lo ya publicado.

> **Tutorial para dummies (¿dónde se cobra?):** el gasto del boost se cobra en el **billing de la cuenta publicitaria de Meta** (la que elegís en el form), con el método de pago configurado en el Administrador comercial de Meta — no pasa por el panel ni por ninguna tarjeta cargada en Reteia. Los objetos se crean en estado `PAUSED` en Meta; el gasto empieza cuando la campaña se activa allá.

## 9. Sincronizar métricas

1. **Redes sociales → Publicidad → Métricas**.
2. Seleccioná rango de fechas.
3. Click en **Sincronizar métricas**.
4. El sistema encola jobs `sync_metrics` para cada cuenta activa. Los jobs se procesan en segundo plano, llaman al conector correspondiente e insertan/actualizan filas en `ad_metrics`.

También podés ver el estado de los jobs en **Redes sociales → Publicidad → Cola de publicidad** (`/admin/ads/queue`).

Las métricas se asocian a `ad_id`, `campaign_id` y `adset_id`. Si una fila ya existe para la misma combinación + fecha + red, se actualiza (`upsert`).

## 10. Reporte combinado paid + organic

1. Andá a **Redes sociales → Publicidad → Reporte combinado** (`/admin/ads/combined-report`).
2. Seleccioná el rango de fechas.
3. El dashboard muestra:
   - KPIs agregados: impresiones, clics, gasto, conversiones, engagement.
   - Gráfico SVG de evolución temporal.
   - Tabla de posts/campañas con métricas paid + organic juntas.
   - Filtros por red y tipo de contenido.

> Las métricas organicas vienen de `social_metrics` y `publications`; las paid de `ad_metrics`.

## 11. A/B testing de ads

1. Andá al detalle de un ad (`/admin/ads/ads/:id`).
2. Click en **Crear A/B Test**.
3. Definí: nombre, hipótesis, métrica a evaluar (`clicks`, `engagement`, `reach`, `conversions`) y duración.
4. El sistema genera variantes (`generateAdVariants`) y las vincula al test.
5. Iniciá el test. Las variantes se publican como ads independientes.
6. Desde el mismo detalle podés ver resultados y elegir ganador manualmente o dejar que la optimización automática lo haga al completarse.

Los resultados incluyen impresiones, clics, CTR, gasto, conversiones y un score ponderado por la métrica elegida.

## 12. Optimización automática

Cada hora corre un job que:

- Revisa ads activos con métricas sincronizadas.
- Pausa ads con CTR muy bajo o gasto elevado sin conversiones.
- Genera notificaciones con las acciones tomadas.
- Escribe `audit_logs` para trazabilidad.

La optimización respeta umbrales configurables y no elimina objetos, solo cambia el estado a `paused`.

## 13. Cola de jobs de Ads

Accedé en **Redes sociales → Publicidad → Cola de publicidad** (`/admin/ads/queue`).

Tipos de jobs:

- `sync_metrics`: sincroniza métricas de una cuenta.
- `create_campaign`, `create_adset`, `create_creative`, `create_ad`: crean el objeto remoto cuando se dispara el Push de cada entidad.
- `sync_campaigns`: sincroniza campañas existentes desde la red.
- `boost_push`: publica en la red la cadena completa de un boost (campaña → ad set → creativo → ad), guardando cada external ID por etapa. Reintento idempotente: solo crea las etapas que falten.

La optimización automática **no** pasa por esta cola: corre cada hora por programación (ver sección 12).

Acciones disponibles:

- Ver listado con filtros y conteos por estado.
- Reintentar un job fallido.
- Eliminar un job.
- Procesar jobs manualmente.

La cola se procesa automáticamente cada 5 minutos y las métricas se encolan cada 6 horas.

## 14. Recomendaciones con IA

En `/admin/ads/recommendations` el sistema sugiere:

- Objetivo y presupuesto para nuevas campañas basado en datos históricos.
- Segmentos de audiencia.
- Variantes de creativos.
- Palancas de optimización.

Las sugerencias usan el LLM configurado y fallback heurístico si el modelo no responde.

## Credenciales y scopes por red

### Meta Marketing API

- Base URL: `https://graph.facebook.com/v18.0`
- Endpoints clave:
  - Cuentas: `/me/adaccounts`
  - Campañas: `/act_<id>/campaigns`
  - Ad sets: `/act_<id>/adsets`
  - Ads: `/act_<id>/ads`
  - Creativos: `/act_<id>/adcreatives`
  - Insights: `/act_<id>/insights`
- Scopes necesarios: `ads_management`, `ads_read`, `business_management`.
- Docs: https://developers.facebook.com/docs/marketing-api

### LinkedIn Campaign Manager API

- Base URL: `https://api.linkedin.com/rest`
- Header requerido: `LinkedIn-Version: 202507` y `X-Restli-Protocol-Version: 2.0.0`
- Endpoints clave:
  - Cuenta: `/adAccounts/(urn:li:sponsoredAccount:<id>)`
  - Campañas: `/adAccounts/(...)/campaigns`
  - Creativos: `/adAccounts/(...)/creatives`
  - Analytics: `/adAnalytics`
- Scopes necesarios: `r_ads`, `r_ads_reporting`, `w_ads`.
- Requiere aplicación aprobada en LinkedIn Developer Portal.
- Docs: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/ads-overview

### X Ads API

- Base URL: `https://ads-api.twitter.com/12`
- Endpoints clave:
  - Cuenta: `/accounts/<id>`
  - Campañas: `/accounts/<id>/campaigns`
  - Line items (ad sets): `/accounts/<id>/line_items`
  - Promoted tweets (ads): `/accounts/<id>/promoted_tweets`
- Scopes necesarios: `ads:read`, `ads:write`.
- Puede requerir nivel de acceso Basic+ o Enterprise para métricas.
- Docs: https://developer.x.com/en/docs/x-ads

### TikTok Marketing API

- Base URL: `https://business-api.tiktok.com/open_api/v1.3`
- Endpoints clave:
  - Advertiser info: `/advertiser/info`
  - Campañas: `/campaign/get`
  - Ad groups: `/adgroup/get`
  - Ads: `/ad/get`
  - Creativos: `/creative/get`
  - Reportes: `/report/integrated/get`
- Scopes necesarios: `ads:read`, `ads:write`.
- Docs: https://ads.tiktok.com/marketing_api/docs

### Pinterest Ads API

- Base URL: `https://api.pinterest.com/v5`
- Endpoints clave:
  - Cuenta: `/ad_accounts/<id>`
  - Campañas: `/ad_accounts/<id>/campaigns`
  - Ad groups: `/ad_accounts/<id>/ad_groups`
  - Ads: `/ad_accounts/<id>/ads`
- Scopes necesarios: `ads:read`, `ads:write`, `pins:read`, `pins:write`, `user_accounts:read`.
- Requiere app aprobada para scopes avanzados.
- Docs: https://developers.pinterest.com/docs/api/v5

## Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| "No hay conector para este canal" | El `channel` de la cuenta no coincide con una red soportada. | Verificá que sea `meta_ads`, `linkedin_ads`, `x_ads`, `tiktok_ads` o `pinterest_ads`. |
| "Permisos insuficientes" al hacer push | Falta algún scope en el token OAuth. | Revisá los scopes de la app y regenerá el token. |
| Métricas vacías | Token expirado, cuenta sin spend o rango de fechas sin datos. | Probar conexión, verificar fechas y permisos de reporting. |
| Error 401/403 | Token inválido o scopes insuficientes. | Regenerar token OAuth y confirmar scopes asignados. |
| Job `sync_metrics` fallado | Rate limit o error temporal de la API. | Reintentar manualmente desde `/admin/ads/queue`. |
| A/B test no genera variantes | LLM no configurado o sin créditos. | Verificá la configuración de LLM en **Configurar → Proveedores de IA** (`/admin/settings/llm`). |
| Optimización no pausa ads | No hay métricas recientes o los umbrales no se cumplen. | Sincronizá métricas primero y revisá los criterios en `src/ads-jobs.ts`. |

## Notas importantes

- El módulo no publica contenido orgánico. No modifica los conectores existentes de LinkedIn, X, Facebook, etc.
- La creación remota de campañas/ad sets/ads/creativos ahora usa las APIs reales de cada red, pero solo cuando se hace click en **Push**.
- Las métricas reales dependen de tener tokens OAuth válidos y, en algunas redes, acceso de nivel superior.
- La optimización automática es conservadora: nunca elimina objetos ni gasta presupuesto; solo pausa ads que no cumplen criterios.
