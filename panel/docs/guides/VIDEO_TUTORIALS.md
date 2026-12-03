---
title: Tutoriales En Video
description: La biblioteca de tutoriales de Reteia agrupa videos cortos que muestran paso a paso cómo usar el panel. Desde la primera configuración hasta funciones…
audience: user
tags: [guides, video, tutorials, tutoriales]
last_verified: 2026-11-12
status: draft
---
# Tutoriales en video

La **biblioteca de tutoriales** de Reteia agrupa videos cortos que muestran paso a paso cómo usar el panel. Desde la primera configuración hasta funciones avanzadas, cada tutorial guarda tu progreso automáticamente para que puedas retomarlo donde lo dejaste.

> [!TIP]
> El progreso se guarda solo: podés cerrar el tutorial y volver más tarde; continúa donde lo dejaste.

## Dónde encontrar los tutoriales

1. Ingresá al panel con tu usuario.
2. Andá al menú lateral y seleccioná **Administrar → Ayuda**.
3. Dentro de la sección de tutoriales, elegí el video que quieras ver.

También podés acceder directamente desde **Configurar → Tutoriales** (`/admin/tutorials`).

## Biblioteca de tutoriales

La biblioteca muestra todos los videos activos en una cuadrícula:

- **Miniatura** del video.
- **Duración** en formato `mm:ss`.
- **Categoría** (por ejemplo: `general`, `contenido`, `analytics`, `advocacy`).
- **Barra de progreso** con el porcentaje que ya viste.
- Etiqueta de **Completado** cuando llegás al final.

Podés filtrar mentalmente por categoría o usar el buscador si el panel lo expone.

## Reproductor y seguimiento de progreso

Al hacer clic en un tutorial se abre el **reproductor**:

- El video se reproduce con los controles nativos del navegador.
- Mientras avanzás, el panel envía tu progreso automáticamente cada pocos segundos.
- Cuando el video termina, se marca como **completado**.
- La barra de progreso debajo del video se actualiza en tiempo real.

> **Privacidad:** el progreso se guarda asociado a tu usuario. Nadie más puede ver qué videos viste.

## Tutoriales recomendados por rol

Durante el onboarding o desde los **Wizards de configuración**, Reteia te sugiere tutoriales según tu rol:

- **Admin**: configuración general, usuarios, ads y analytics.
- **Editor**: generación de contenido, calendario, revisión y analytics.
- **Advocate**: employee advocacy y cómo compartir campañas.

## Administrar tutoriales (solo admin)

Los usuarios con permiso `tutorials.manage` pueden crear, editar y eliminar videos:

1. Andá a **Configurar → Tutoriales** (`/admin/tutorials/new`) para cargar uno nuevo.
2. Completá los campos:
   - **Título**: nombre del tutorial.
   - **Categoría**: sirve para agrupar y recomendar por rol.
   - **Duración**: duración en segundos.
   - **Orden**: posición en la biblioteca (menor primero).
   - **URL del video**: link al archivo o streaming.
   - **URL de la miniatura**: imagen de vista previa.
   - **Activo**: si está desmarcado, no aparece en la biblioteca.
3. Guardá los cambios.

Para editar un tutorial existente, abrilo desde la biblioteca y seleccioná **Editar**.

## API JSON

El panel expone endpoints REST bajo `/admin/api/tutorials`:

- `GET /admin/api/tutorials` — listar tutoriales.
- `GET /admin/api/tutorials/:id` — ver un tutorial.
- `POST /admin/api/tutorials/:id/progress` — registrar progreso (`{ progress_pct: number }`).
- `POST /admin/api/tutorials` — crear tutorial (admin).
- `PUT /admin/api/tutorials/:id` — editar tutorial (admin).
- `DELETE /admin/api/tutorials/:id` — eliminar tutorial (admin).

## Consejos prácticos

- Los tutoriales inactivos no se muestran en la biblioteca, pero siguen disponibles por URL directa para admins.
- Si un video no carga, verificá que la **URL del video** sea accesible desde el navegador.
- Usá categorías consistentes para que las recomendaciones por rol funcionen mejor.
