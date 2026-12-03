---
title: Mejor horario para publicar
description: Descubrí en qué día y hora rinden mejor tus publicaciones según tu propio historial de engagement, con mapa de calor y top 5 de horarios recomendados por red.
audience: user
tags: [analytics, engagement, programación, recomendaciones]
last_verified: 2026-11-12
status: verified
---

# ⏰ Mejor horario para publicar

La pantalla **Mejor horario** (`/admin/best-time-to-post`) analiza tus publicaciones ya exitosas y te dice qué días y horarios tuvieron mejor respuesta (visitas, clics, likes, comentarios y compartidos). Con eso podés programar los próximos posts en los momentos en que tu audiencia más interactúa.

## Para qué sirve

- **Mapa de calor día/hora**: una grilla de 7 días × 24 horas donde el color más intenso marca los horarios con mejor engagement. Pasando el mouse (o el dedo) sobre cada casilla ves el día, la hora y el puntaje exacto.
- **Top 5 recomendaciones**: la tabla con los mejores horarios encontrados, con su puntaje y un indicador de **confianza** (Alta, Media o Baja).
- Podés filtrar por **red social** o ver el promedio de **todas juntas**, y elegir cuántos días de historial analizar (30, 60 o 90; por defecto 90).

## Cómo usarlo

1. Andá a **Administrar → Mejor horario** (`/admin/best-time-to-post`).
2. En los filtros elegí:
   - **Red**: dejá "Todas las redes" o elegí una (Blog, LinkedIn personal, LinkedIn página, LinkedIn comunidad, X / Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business).
   - **Días de historial**: últimos 30, 60 o 90 días.
3. Tocá **Aplicar**. Se recalculan el mapa de calor y las recomendaciones.
4. En la tabla **Top 5 recomendaciones**, mirá el día, la hora, el puntaje y la confianza de cada horario sugerido.
5. Tocá **Programar en este horario** junto al horario que te interese: el panel copia ese día y hora al portapapeles (el botón cambia a "Copiado").
6. Para usarlo, andá al **borrador aprobado** que querés publicar y usá el botón *Programar en este horario* en la sección de mejores horarios del propio borrador, pegando el valor copiado.

## Consejos

> [!TIP] 💡
> **Mirá la confianza antes de decidir.** Es *Alta* cuando ese horario acumula 10 o más publicaciones exitosas, *Media* con 3 a 9, y *Baja* con menos de 3. Un horario con confianza Baja es solo una primera pista.

> [!TIP] 💡
> **Si recién empezás, vas a ver horarios genéricos.** Cuando todavía no hay datos suficientes, el panel usa horarios típicos (días de semana a las 9, 12 y 18 h; fines de semana a las 10 h) siempre con confianza Baja. A medida que publicás, las recomendaciones se ajustan a tu audiencia real.

> [!TIP] 💡
> **Los compartidos pesan más.** El puntaje suma las interacciones con distinto peso: compartir vale 3, clics y comentarios 2, y visitas, likes e impresiones 1. Por eso un horario con pocos posts pero muy compartidos puede superar a uno con más volumen.

## Problemas comunes

> [!WARNING] ⚠️
> **"No hay recomendaciones disponibles"** — No hay publicaciones exitosas en el período elegido. Publicá algunos posts primero, o ampliá el historial a 90 días. Si la cuenta es nueva, vas a ver los horarios genéricos de confianza Baja.

> [!WARNING] ⚠️
> **Todas las confianzas en Baja** — Todavía no acumulás 3 publicaciones exitosas en ningún horario. Seguí publicando de forma variada y volvé en unas semanas; el mapa se va a ir llenando con tus datos reales.

> [!WARNING] ⚠️
> **El mapa de calor se ve casi vacío** — Lo normal si publicás en pocos horarios distintos: solo se pintan las casillas donde hay publicaciones exitosas. No es un error del panel.

> [!WARNING] ⚠️
> **No puedo entrar a la pantalla** — Necesitás el permiso de ver analytics (`analytics.view`). Pedile a un administrador que te lo habilite en Usuarios y roles.

## Guías relacionadas

- [ANALYTICS](/admin/docs/guides/ANALYTICS.md) — Panel general de métricas por red.
- [PUBLISH_CONTENT](/admin/docs/guides/PUBLISH_CONTENT.md) — Programar una publicación en la fecha elegida.
- [HASHTAGS](/admin/docs/guides/HASHTAGS.md) — Complementar el horario con hashtags por red.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
