---
title: Ads Dashboard
description: El Ads Dashboard (/admin/ads) gestiona campañas publicitarias pagas: campañas, ad sets, audiencias, creativos, ads, métricas, A/B tests, boost de posts…
audience: user
tags: [guides, ads, dashboard]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> El Ads Dashboard centraliza campañas pagas de Meta, LinkedIn, X, TikTok y Pinterest. Todo se crea localmente primero; solo al hacer **Push** se envía a la red real.

# 💰 Ads Dashboard

El **Ads Dashboard** (`/admin/ads`) gestiona campañas publicitarias pagas: campañas, ad sets, audiencias, creativos, ads, métricas, A/B tests, boost de posts orgánicos y recomendaciones con IA.

![Ads dashboard](/admin/help-screenshots/dashboard.png)

## ¿Qué hace esta pantalla?

- Muestra KPIs globales: cantidad de campañas, ad sets, ads, cuentas conectadas y spend acumulado.
- Permite crear y administrar campañas, ad sets, audiencias, creativos y ads.
- Sincroniza métricas reales desde las APIs de cada red.
- Ofrece recomendaciones de IA (`/admin/ads/recommendations`).
- Soporta A/B testing de ads.
- Permite impulsar borradores o publicaciones orgánicas (`/admin/ads/boost/:draft_id`).
- Muestra reporte combinado paid + organic (`/admin/ads/combined-report`).

## ¿Por qué es útil?

Unifica la gestión de publicidad pagada sin tener que entrar a cada plataforma nativa: planificás, creás, publicás, medís y optimizás desde el mismo lugar.

## Requisitos previos

- Tener la feature flag `ads` habilitada.
- Permisos `ads.view` para ver y `ads.manage` para crear/editar/publicar.
- Cuentas de ads conectadas en `/admin/ad-accounts` con tokens OAuth válidos.
- Para sincronizar métricas: permiso `ads.metrics.sync`.

## Estructura de objetos

| Nivel | Descripción |
|---|---|
| **Cuenta de Ads** | Vinculación con la plataforma (Meta, LinkedIn, etc.). |
| **Campaña** | Objetivo, presupuesto y fechas. |
| **Ad Set** | Audiencia, targeting, placements y puja. |
| **Audiencia** | Segmentos custom, lookalike, saved o retargeting. |
| **Creativo** | Imagen, video, carrusel o texto del anuncio. |
| **Ad** | Unión de ad set + creativo + URL de tracking. |

## Paso a paso

### 1. Conectar una cuenta de Ads

1. Andá a **Redes sociales → Cuentas de publicidad** (`/admin/ad-accounts`).
2. Hacé clic en **Nueva cuenta**.
3. Seleccioná la red, completá el Ad Account ID externo y el access token.
4. Guardá y hacé clic en **Probar conexión**.

### 2. Crear una campaña

1. Andá a **Redes sociales → Publicidad → Campañas**.
2. Hacé clic en **Nueva campaña**.
3. Seleccioná la cuenta, nombre, objetivo, estado, presupuesto, fechas y red.
4. Guardá.

### 3. Crear ad set, audiencia, creativo y ad

1. En **Redes sociales → Publicidad → Conjuntos de anuncios**, creá un conjunto vinculado a la campaña.
2. En **Redes sociales → Publicidad → Audiencias**, creá o seleccioná una audiencia.
3. En **Redes sociales → Publicidad → Creativos**, creá el creativo (imagen, video, carrusel, texto).
4. En **Redes sociales → Publicidad → Anuncios**, uní el conjunto, el creativo y la URL de tracking.

### 4. Publicar en la red (Push)

1. Abrí el detalle de campaña, ad set, creativo o ad.
2. Hacé clic en **Push**.
3. El sistema crea el objeto en la API externa y guarda el ID externo.

### 5. Sincronizar métricas

1. Andá a **Redes sociales → Publicidad → Métricas**.
2. Seleccioná rango de fechas.
3. Hacé clic en **Sincronizar métricas**.

### 6. Boost de un post orgánico

1. Desde el detalle de un borrador aprobado o una publicación exitosa, hacé clic en **Promocionar**.
2. Completá presupuesto, objetivo y audiencia.
3. Revisá y hacé **Push**.

### 7. A/B testing

1. Abrí el detalle de un ad.
2. Andá a **A/B Test**.
3. Elegí la métrica a evaluar y la cantidad de variantes.
4. El sistema genera variantes; cuando tengas métricas, seleccioná el ganador.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "No hay conector para este canal" | El canal de la cuenta no tiene conector implementado. | Verificá que sea Meta, LinkedIn, X, TikTok o Pinterest. |
| "Permisos insuficientes" | Faltan scopes en el token OAuth. | Revisá los scopes y regenerá el token. |
| Métricas vacías | Token expirado o rango sin datos. | Probar conexión y verificar fechas. |
| A/B test no genera variantes | No hay LLM configurado. | Verificá [LLM_SETUP](/admin/docs/guides/LLM_SETUP.md). |
| "El ad no tiene creativo base" | Se intentó crear un A/B test sin creativo. | Asigná un creativo al ad primero. |

## Guías relacionadas

- [ads](/admin/docs/guides/ads.md) — Guía técnica completa del módulo Ads.
- [UTM_ROI](/admin/docs/guides/UTM_ROI.md) — URLs con tracking para campañas.
- [ANALYTICS_DASHBOARD](/admin/docs/guides/ANALYTICS_DASHBOARD.md) — Métricas orgánicas y paid.
- [INDEX](/admin/docs/guides/INDEX.md) — Índice general.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
