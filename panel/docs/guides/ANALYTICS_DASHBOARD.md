---
title: Analytics Dashboard
description: El Analytics Dashboard (/admin/analytics) es el centro de métricas del panel. Muestra KPIs, comparativas por canal, tendencias, top posts, metas configurables,…
audience: user
tags: [guides, analytics, dashboard]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> El dashboard muestra KPIs consolidados de todas las redes. Usá metas y alertas para convertir métricas en acciones concretas.

# 📊 Analytics Dashboard

El **Analytics Dashboard** (`/admin/analytics`) es el centro de métricas del panel. Muestra KPIs, comparativas por canal, tendencias, top posts, metas configurables, alertas y exportaciones en CSV y PDF.

![Analytics dashboard](/admin/help-screenshots/dashboard.png)

## ¿Qué hace esta pantalla?

- KPIs principales: engagement rate, CTR, approval rate, error rate, impresiones, engagement, clicks.
- Comparativa del período actual vs. el período anterior.
- Métricas por canal (blog, LinkedIn, X, Facebook, Instagram, Bluesky, TikTok, Pinterest).
- Tendencias diarias de impresiones, engagement y clicks.
- Top posts por engagement score.
- Configuración de **goals** (`/admin/analytics/goals`) y **alertas** (`/admin/analytics/alerts`).
- Exportación a CSV y PDF (`/admin/analytics/export/csv`, `/admin/analytics/export/pdf`).
- Botón para refrescar métricas manualmente.

## ¿Por qué es útil?

Permite tomar decisiones basadas en datos: detectás qué canales funcionan, si cumplís metas y cuándo una métrica se desvía de lo esperado.

## Requisitos previos

- Permiso `analytics.view` para ver.
- Permiso `analytics.refresh` para refrescar métricas, crear metas y alertas.
- Permiso `analytics.export` para descargar CSV/PDF.
- Tener publicaciones y métricas sincronizadas.

## Paso a paso

### Ver el dashboard

1. Andá a **Administrar → Estadísticas** (`/admin/analytics`).
2. Elegí el rango de días: 7, 30 o 90.
3. Revisá las tarjetas de KPI, la comparativa, los canales y las tendencias.

### Refrescar métricas

1. Hacé clic en **Actualizar métricas**.
2. El sistema recopila métricas de LinkedIn, blog y Ads.
3. Aparecerá un mensaje con el resultado.

### Crear una meta (goal)

1. Usá la sección **Metas** del dashboard.
2. Seleccioná el KPI (`engagement_rate`, `ctr`, `approval_rate`, `publication_error_rate`).
3. Definí el valor objetivo y el tipo (`fixed`).
4. Guardá. La meta aparece en la tarjeta correspondiente.

### Crear una alerta

1. Andá a **Alertas**.
2. Elegí el KPI, la condición (`below`, `above`, `drop`, `spike`) y el umbral.
3. Activá la alerta.
4. Cuando se dispare, aparecerá en el dashboard y podés marcarla como leída.

### Exportar reportes

- **CSV**: `/admin/analytics/export/csv?days=30` descarga métricas comparativas y detalle por publicación.
- **PDF**: `/admin/analytics/export/pdf?days=30` genera un HTML imprimible con comparativas, canales y top posts.

## KPIs disponibles

| KPI | Descripción |
|---|---|
| Engagement rate | Engagement / impresiones. |
| CTR | Clicks / impresiones. |
| Approval rate | Borradores aprobados / total. |
| Error rate publicaciones | Publicaciones con error / total. |
| Impresiones | Suma del período seleccionado. |
| Engagement | Reacciones + comentarios + shares. |

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Sin permiso" | El rol no tiene `analytics.view`. | Pedile a un administrador el permiso. |
| Métricas en cero | No hay publicaciones o no se sincronizaron. | Publicá contenido o hacé clic en **Actualizar métricas**. |
| "goal_value inválido" | Se ingresó un número negativo o no numérico. | Usá un valor positivo. |
| Alerta no se dispara | La condición no se cumple o está desactivada. | Revisá el umbral y el estado `enabled`. |

## Guías relacionadas

- [ANALYTICS](/admin/docs/guides/ANALYTICS.md) — Guía general de métricas y KPIs.
- [HASHTAGS](/admin/docs/guides/HASHTAGS.md) — Biblioteca de hashtags.
- [COMPETITOR_BENCHMARK](/admin/docs/guides/COMPETITOR_BENCHMARK.md) — Benchmarking de competidores.
- [ADS_DASHBOARD](/admin/docs/guides/ADS_DASHBOARD.md) — Métricas de publicidad pagada.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
