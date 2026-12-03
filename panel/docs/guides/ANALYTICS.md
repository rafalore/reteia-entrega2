---
title: Analytics Y KPIs
description: Cómo leer el Panel de control (/admin) y las métricas detalladas (/admin/analytics), exportar datos, configurar alertas personalizadas y recibir reportes por email.
audience: user
tags: [guides, analytics, kpis]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> El panel centraliza las métricas de todas las redes para que no tengas que entrar a cada plataforma.

# 📊 Analytics y KPIs

## 🏠 Panel de control (`/admin`)

Es la entrada principal después de iniciar sesión. Muestra:

- **Accesos rápidos** a las secciones más usadas.
- **Contadores**: borradores totales y aprobados, publicaciones totales y del mes, artículos de blog y cuentas activas por red.
- **Sparklines** (mini gráficos) de engagement total e impresiones.
- **Alertas** automáticas (ver más abajo).

## 📈 Analytics detallado (**Administrar → Estadísticas** — `/admin/analytics`)

1. Elegí el **rango de fechas**: 7, 30 o 90 días.
2. Vas a ver:
   - **Scorecards** de KPIs clave (Meta y semáforo de estado).
   - **Comparativa** del período actual contra el anterior.
   - **Tendencias** por canal.
   - **Heatmap** de día y hora (cuándo te rinde más publicar).
   - **Top contenido** y publicaciones recientes.

## 📤 Exportar

1. Elegí el rango (7/30/90 días).
2. Hacé clic en **Exportar CSV** o **Exportar PDF**: el archivo usa el rango elegido.
3. Descargá el archivo.

> [!WARNING]
> Exportar requiere el permiso `analytics.export`. Si no ves los botones, tu rol no lo incluye.

## 🚨 Alertas

Hay dos tipos:

- **Automáticas** (las genera el panel): un KPI fuera de la meta que configuraste, publicaciones que fallaron y cuentas inactivas o desconectadas. Aparecen en el Panel de control y en **Ver qué pasó → Notificaciones** (`/admin/notifications`).
- **Personalizadas** (las creás vos): en **Administrar → Estadísticas** (`/admin/analytics`) definí alertas por KPI con condición (por debajo de, por encima de, caída brusca, pico) y umbral. El panel te avisa cuando se cumplen.

> [!TIP]
> Las alertas también pueden llegar por email si te suscribiste a los eventos correspondientes desde `/admin/email`.

## 📧 Reportes por email

1. Andá a **Configurar → Email** (`/admin/email`).
2. Configurá:
   - **Resumen diario**: a qué hora te llega.
   - **Reporte semanal**: qué día y a qué hora, con asunto personalizable.
3. Podés suscribir direcciones de email a eventos puntuales: generación completada o fallida, publicación programada exitosa o fallida, resumen diario, reporte semanal y aprobación de cliente.

> [!INFO]
> No hay reporte mensual: las frecuencias disponibles son diaria y semanal.

## Errores comunes

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| No aparecen los botones de exportar | Tu rol no tiene el permiso `analytics.export` | Pedile a un administrador que lo agregue a tu rol |
| Las métricas de una red están vacías | La cuenta está desconectada o no sincronizó | Revisá la conexión de la cuenta; el panel te alerta si está desconectada |
| El heatmap no muestra datos | No hay publicaciones suficientes en el rango elegido | Ampliá el rango a 30 o 90 días |

## Guías relacionadas

- [PUBLISH_CONTENT](/admin/docs/guides/PUBLISH_CONTENT.md) — De dónde salen las publicaciones que medís.
- [EDITORIAL_CALENDAR](/admin/docs/guides/EDITORIAL_CALENDAR.md) — Programación según los mejores horarios.
