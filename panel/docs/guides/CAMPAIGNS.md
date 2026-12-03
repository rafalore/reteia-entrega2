---
title: Campañas editoriales
description: Planificá y generá una secuencia de posts relacionados bajo un mismo objetivo con /admin/campaigns, y creá hilos para X vinculados a la campaña desde el Centro omnicanal.
audience: user
tags: [guides, campaigns, campanas, editoriales]
last_verified: 2026-11-12
status: draft
---
# 📢 Campañas editoriales

El módulo **Campañas** (`/admin/campaigns`) te permite planificar y generar una secuencia de posts relacionados bajo un mismo objetivo. La IA crea cada post respetando un ángulo distinto y la memoria de los anteriores para construir una narrativa coherente.

> [!TIP]
> `/admin/campaigns` gestiona campañas editoriales **orgánicas**. Las campañas pagas se administran desde el Ads Dashboard (`/admin/ads`).

## ¿Qué hace esta pantalla?

- Lista las campañas con su estado, cantidad de posts y progreso.
- Permite crear campañas con nombre, objetivo, público, keywords y cantidad de posts deseados (entre 2 y 20).
- Genera posts uno a uno, respetando un plan con ángulos predefinidos.
- Permite generar un **hilo para X** vinculado a la campaña, desde el Centro omnicanal.
- Soporta estados: **Activa**, **Pausada**, **Completada** y **Archivada**.

## ¿Por qué es útil?

En lugar de pedir posts sueltos, armás una narrativa de campaña: cada pieza se conecta con la anterior, evita repetir argumentos y mantiene el mensaje de marca.

## Requisitos previos

- Tener permiso `posts.create`.
- Tener al menos un LLM configurado ([LLM_SETUP](/admin/docs/guides/LLM_SETUP.md)).

## Crear una campaña

1. Andá a **Crear → Campañas** (`/admin/campaigns`).
2. Presioná **Nueva campaña**.
3. Completá:
   - **Nombre** (obligatorio).
   - **Descripción** (opcional).
   - **Objetivo**.
   - **Público objetivo**.
   - **Keywords**.
   - **Cantidad de posts deseados** (2 a 20; viene 5 por defecto).
4. Presioná **Crear campaña**. Se crea en estado **Activa** y entras a su detalle.

## Generar un post de la campaña

1. En el detalle de la campaña (`/admin/campaigns/<número>`), buscá la tarjeta **Generar siguiente post**.
2. Si tenés varios modelos de IA, elegí uno en **Modelo de IA** (o dejá "Auto").
3. Presioná **Generar post N de M** (por ejemplo, "Generar post 1 de 5").
4. El sistema crea un borrador con el ángulo correspondiente y te lleva a la pantalla de revisión (`/admin/review/<número>`).

> [!NOTE]
> Cuando la campaña alcanza la cantidad de posts deseados, la tarjeta avisa "Se alcanzó la cantidad de posts deseados." y no deja generar más. Creá una campaña nueva con más posts o generá un hilo (abajo).

## Generar un hilo para X

Los hilos se crean en el **Centro omnicanal**, ya vinculados a la campaña:

1. En el detalle de la campaña, buscá la tarjeta **Generar hilo** (aparece solo si la campaña está **Activa**) y presioná el botón **Generar hilo**.
2. Se abre el Centro omnicanal (`/admin/omni`) en el tab **Crear**, con dos cosas ya listas:
   - el aviso **"Campaña vinculada: <nombre>"**, que confirma que el hilo va a quedar asociado a esta campaña;
   - el campo **Brief** prellenado con la descripción de la campaña.
3. Desplegá **Opciones avanzadas**, marcá **Modo hilo para X** y elegí la cantidad de posts (de 3 a 10).
4. Ajustá el brief si querés y presioná **Generar para todos los canales**.
5. Los posts del hilo quedan enlazados entre sí, ordenados dentro de la campaña, y van a la cola de revisión (`/admin/review`).

## Cambiar el estado o eliminar

- En el detalle, la tarjeta **Cambiar estado** tiene los botones **Activar**, **Pausar**, **Completar** y **Archivar** (se muestran los que no aplican al estado actual).
- Para eliminar, andá al listado (`/admin/campaigns`) y presioná **Eliminar** en la fila de la campaña.

## Qué más muestra el detalle

- **Tarjetas de resumen**: estado, objetivo, público y progreso (posts creados sobre deseados).
- **ROI de campaña**: si creaste links UTM, ves clicks, impresiones, CTR, conversiones, costo, ingreso y ROI, con acceso a los links.
- **Posts de la campaña**: la tabla con todos los posts generados, con acceso directo a revisar cada uno.

## Programación

Los posts generados entran al flujo de revisión. Una vez aprobados, se publican o programan desde [PUBLISH_CONTENT](/admin/docs/guides/PUBLISH_CONTENT.md) o el [EDITORIAL_CALENDAR](/admin/docs/guides/EDITORIAL_CALENDAR.md).

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "La campaña ya alcanzó la cantidad de posts deseados." | Se intentó generar más posts de los configurados | Creá una campaña nueva o generá un hilo |
| "La campaña no está activa." | Está pausada, completada o archivada | Usá **Activar** en la tarjeta **Cambiar estado** |
| "Estado inválido" | Se envió un estado no permitido | Usá Activar, Pausar, Completar o Archivar |
| "No se pudo generar el post..." | Falló la IA | Probá de nuevo en unos minutos; si vuelve a fallar, revisá la configuración de IA |
| No aparece la tarjeta **Generar hilo** | La campaña no está activa | Activá la campaña primero |

## Guías relacionadas

- [ADS_DASHBOARD](/admin/docs/guides/ADS_DASHBOARD.md) — campañas publicitarias pagas.
- [OMNICHANNEL](/admin/docs/guides/OMNICHANNEL.md) — el Centro omnicanal, donde se generan los hilos.
- [REVIEW_WORKFLOW](/admin/docs/guides/REVIEW_WORKFLOW.md) — aprobación de borradores.
- [PUBLISH_CONTENT](/admin/docs/guides/PUBLISH_CONTENT.md) — publicar o programar posts aprobados.
- [EDITORIAL_CALENDAR](/admin/docs/guides/EDITORIAL_CALENDAR.md) — calendario editorial.
- [UTM_ROI](/admin/docs/guides/UTM_ROI.md) — links UTM y ROI de campaña.
