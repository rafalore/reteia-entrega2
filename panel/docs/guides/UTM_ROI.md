---
title: UTM Builder + ROI Tracking
description: El panel Reteia incluye un generador de URLs con parámetros UTM y un módulo básico de ROI para medir el rendimiento de campañas y publicaciones.
audience: user
tags: [guides, utm, roi, builder, tracking]
last_verified: 2026-11-12
status: draft
---
# UTM Builder + ROI Tracking

El panel Reteia incluye un generador de URLs con parámetros UTM y un módulo básico de ROI para medir el rendimiento de campañas y publicaciones.

> [!TIP]
> Usá siempre los mismos nombres de fuente y campaña en tus links: así el ROI agrupa los resultados sin mezclar canales.

## Funcionalidades

- **UTM Builder**: crea URLs con `utm_source`, `utm_medium`, `utm_campaign`, `utm_term` y `utm_content`.
- **Vinculación**: asocia links UTM a campañas (`campaign_id`) y/o borradores (`draft_id`).
- **Métricas diarias**: registra clicks, impresiones, conversiones, costo e ingreso por día.
- **KPIs derivados**: CTR, CPC y ROI simple.
- **Dashboard de campañas**: muestra ROI agregado en el detalle de cada campaña.
- **Integración en publicación**: al publicar un borrador con link UTM asociado, la URL se agrega al final del contenido como CTA.

## Permisos

- `utm.view`: ver links UTM y métricas.
- `utm.edit`: crear, eliminar links y registrar métricas.

El rol `admin` tiene ambos permisos; `editor` solo `utm.view`.

## Uso

### Crear un link UTM

1. Ir a **Administrar → Enlaces de campaña** (`/admin/utm`).
2. Completar URL base, source, medium y campaign.
3. Opcional: term, content, canal, campaña y borrador asociados.
4. El preview muestra la URL final antes de guardar.

### Registrar métricas

1. Desde la tabla de links, hacer clic en **Métricas**.
2. Completar fecha, clicks, impresiones, conversiones, costo e ingreso.
3. Si se registra otra fila para la misma fecha, se reemplaza (upsert).

### Asociar a un borrador

1. Ir a **Revisar y publicar → Revisar** y abrir el detalle del borrador (`/admin/review/:id`).
2. En la sección **Link UTM**, seleccionar uno existente o crear uno nuevo.
3. Al publicar, el link se agrega automáticamente al contenido.

### Ver ROI de campaña

1. Ir a **Crear → Campañas → Ver campaña** (`/admin/campaigns/:id`).
2. La sección **ROI de campaña** muestra links, clicks, impresiones, CTR, costo, ingreso y ROI.
3. Hacer clic en **Ver links →** para filtrar el UTM Builder por esa campaña.

## Fórmulas

- **CTR** = clicks / impresiones
- **CPC** = costo / clicks
- **ROI** = (ingreso - costo) / costo

Si no hay impresiones, CTR es `null`; si no hay clicks, CPC es `null`; si no hay costo, ROI es `null`.

## Tablas en SQLite

- `utm_links`: almacena cada URL UTM y sus relaciones.
- `utm_metrics`: almacena métricas diarias por link.

## API interna

El módulo `src/utm.ts` expone:

- `buildUtmUrl(baseUrl, params)`
- `createUtmLink(fields)`
- `getUtmLinks(filters)`
- `getUtmLink(id)`
- `deleteUtmLink(id)`
- `recordUtmMetrics(utmLinkId, metrics)`
- `aggregateUtmMetrics(utmLinkId)`
- `getCampaignRoi(campaignId)`

## Tests

Los tests están en `src/utm.test.ts` y cubren construcción de URLs, CRUD de links, upsert de métricas, agregaciones y ROI de campaña.
