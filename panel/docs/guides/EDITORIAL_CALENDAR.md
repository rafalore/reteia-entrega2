---
title: Calendario Editorial
description: El Calendario Editorial (/admin/social/calendar) muestra todas las publicaciones programadas y publicadas en una vista de calendario. Permite arrastrar y soltar items para reprogramarlos y detecta conflictos por límite diario de posts.
audience: user
tags: [guides, editorial, calendar, calendario]
last_verified: 2026-11-12
status: verified
---
> [!TIP]
> Solo se pueden mover publicaciones programadas. Las ya publicadas aparecen en gris y no se pueden reubicar.

# 📅 Calendario Editorial

El **Calendario Editorial** (`/admin/social/calendar`) muestra todas las publicaciones programadas y publicadas en una vista de calendario. Permite arrastrar y soltar items para reprogramarlos y detecta conflictos por límite diario de posts.

## ¿Qué hace esta pantalla?

- Muestra items de tipo `scheduled` (programadas, estado `pending`) y `published` (ya publicadas, estado `success`).
- Cada item indica canal, título, estado y campaña asociada (con color distintivo).
- Permite filtrar por campaña.
- Soporta **drag-and-drop** (y navegación por teclado) para cambiar la fecha/hora de una publicación programada.
- Valida el límite máximo de posts por día (setting `calendar_max_posts_per_day`, por defecto 5).

## ¿Por qué es útil?

Te da una vista visual de todo lo que va a salir publicado, evita saturar un mismo día y permite reordenar rápidamente sin editar cada publicación individualmente.

## Requisitos previos

- Permiso `social.view`.
- Permiso `social.edit` para mover items.
- Tener publicaciones con `scheduled_at` o `published_at` definidos.

## Paso a paso

### Abrir el calendario

1. Andá a **Ver qué pasó → Calendario** (`/admin/social/calendar`).
2. Navegá el mes con los controles del calendario.
3. (Opcional) Filtrá por campaña usando el selector (se aplica como parámetro `campaign` en la URL, así que podés compartir el link filtrado).

### Reprogramar una publicación

1. Buscá el item programado que querés mover.
2. Arrastralo a una nueva casilla de fecha/hora (también podés enfocarlo con el teclado y moverlo).
3. Soltalo.
4. El sistema envía la nueva fecha a `/admin/api/social/calendar/:id/move`.
   - Si hay cupo disponible, el item se mueve.
   - Si se alcanzó el límite diario, aparece el error y el item vuelve a su lugar.

### Detectar conflictos

- Cada día tiene un límite configurable de posts programados (se cuentan las publicaciones `pending` de ese día).
- Si intentás pasar el límite, el movimiento se rechaza y se muestra el mensaje: "Límite de N posts programados para el YYYY-MM-DD".

### Ver detalle

- Hacé clic en un item para abrir un popover con el resumen y un enlace **Ver borrador** que te lleva al detalle asociado.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "No se puede mover una publicación ya publicada" | El item tiene estado `success`. | Las publicadas son de solo lectura en el calendario. |
| "Límite de N posts programados para el YYYY-MM-DD" | Se alcanzó el máximo de posts para ese día. | Elegí otro día. El límite se configura con el setting `calendar_max_posts_per_day` (default 5); por ahora no tiene campo en la interfaz, así que el cambio se hace sobre la base de datos. |
| "Publicación no encontrada" | El item fue eliminado mientras interactuabas. | Recargá el calendario. |
| No se actualiza la vista | El drag-and-drop falló silenciosamente. | Recargá y revisá el mensaje de error. |

## Guías relacionadas

- [PUBLISH_CONTENT](/admin/docs/guides/PUBLISH_CONTENT.md) — Cómo programar publicaciones.
- [CAMPAIGNS](/admin/docs/guides/CAMPAIGNS.md) — Asociar publicaciones a campañas.
- [REVIEW_WORKFLOW](/admin/docs/guides/REVIEW_WORKFLOW.md) — Aprobar borradores antes de programar.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
