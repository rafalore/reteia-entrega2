---
title: Tour Interactivo Del Panel
description: El recorrido guiado que saluda a los usuarios nuevos la primera vez que entran al panel, cómo repetirlo y cómo personalizar sus pasos.
audience: user
tags: [guides, product, tour, interactivo, panel]
last_verified: 2026-11-12
status: draft
---

# 🗺️ Tour interactivo del panel

El **tour interactivo** (o "recorrido") es una visita guiada por las secciones principales del panel: un recuadro oscurece el resto de la pantalla y un cartelito te explica cada parte, paso a paso.

## Cómo se inicia

- **Solo**: la primera vez que entrás con tu usuario. Si nunca completaste el recorrido, arranca automáticamente al cargar el panel.
- **A mano**: cuando quieras repetirlo, tocá el botón **Reiniciar recorrido** que está al pie del menú lateral, junto a **Tema** y **Salir**.

> [!TIP]
> No hay ningún interruptor de "inicio automático" en la configuración: el recorrido arranca solo mientras no esté marcado como completado para tu usuario.

## Los pasos del recorrido

El recorrido por defecto tiene 7 pasos:

| # | Paso | Qué te muestra |
|---|------|----------------|
| 1 | Bienvenido a Reteia | Pantalla completa, con el botón **Empezar recorrido**. |
| 2 | Menú lateral | El menú de la izquierda, tu mapa del panel. |
| 3 | Compositor de contenido | El acceso a **Generar**, con un botón para probarlo. |
| 4 | Calendario social | Dónde ver y programar publicaciones. |
| 5 | Revisión y aprobación | Dónde revisar, editar y aprobar borradores. |
| 6 | Analytics | Dónde analizar el rendimiento de lo publicado. |
| 7 | Centro de ayuda | El botón de ayuda de la barra superior, con acceso a guías y a este recorrido. |

Los textos de cada paso existen en español e inglés; el recorrido sigue el idioma con el que estés usando el panel.

## Cómo se usa

- **Siguiente** avanza; en el último paso el botón dice **Finalizar**.
- **Anterior** vuelve al paso previo (en el primero está deshabilitado).
- **Omitir** o la **×** cierran el recorrido.
- También podés cerrarlo con la tecla **Esc**, avanzar y retroceder con las **flechas ← →**, o haciendo clic en el fondo oscuro.
- La barra de puntitos de abajo marca en qué paso estás.
- Al cerrarlo (lo completes u omitas), el panel guarda que ya lo viste y no vuelve a arrancar solo. **Reiniciar recorrido** lo vuelve a mostrar cuando quieras: no borra ni cambia ningún dato.

## Comportamiento del recuadro

- El elemento activo se resalta con un borde y el resto de la pantalla queda oscurecida.
- El cartelito muestra título, explicación, botones de navegación y, en algunos pasos, un botón de acción (por ejemplo **Probar generar**, que te lleva a esa pantalla).
- Si un paso apunta a un elemento que no existe en la pantalla (porque tu menú es distinto), el recorrido resalta la página completa en vez de romperse.
- Si agrandás o achicás la ventana, el recuadro se recalcula solo.
- En pantallas chicas (celular), el cartelito se muestra abajo, centrado y en versión compacta.

## Personalizar los pasos (avanzado)

Los pasos por defecto viven en el código, pero podés reemplazarlos por los tuyos guardando un JSON en la configuración de la aplicación, bajo la clave `tour_steps`. Si la clave no existe o el JSON es inválido, el panel usa los pasos por defecto.

Cada paso tiene esta forma:

```json
{
  "target": "a[href=\"/admin/review\"]",
  "title": "Revisión y aprobación",
  "content": "Revisá, editá y aprobá borradores antes de publicar.",
  "position": "right",
  "action": { "label": "Ir a revisar", "href": "/admin/review" }
}
```

| Campo | Descripción |
|---|---|
| `target` | Selector CSS del elemento a resaltar (`"body"` para toda la pantalla). |
| `title` | Título del paso. |
| `content` | Texto explicativo. |
| `position` | Dónde aparece el cartel: `top`, `bottom`, `left`, `right` o `center`. Opcional. |
| `action` | Botón opcional: `label` (texto) más `href` (link) o `click` con la forma `window.nombreFuncion()`. |

## API del recorrido

Todos los endpoints requieren sesión iniciada.

```http
GET  /admin/api/tour/steps?locale=es
GET  /admin/api/tour/completed
POST /admin/api/tour/complete
```

- **`GET /admin/api/tour/steps?locale=es`** — devuelve los pasos activos: `{ steps, locale, source }`. `source` es `config` si hay pasos personalizados en `tour_steps` o `default` si son los del código. `locale` acepta `es` o `en`.
- **`GET /admin/api/tour/completed`** — responde `{ completed: true|false }` para tu usuario.
- **`POST /admin/api/tour/complete`** — marca el recorrido como completado (es lo que hace el panel al cerrarlo). Requiere el header `x-csrf-token`, igual que cualquier cambio del panel.

> [!NOTE]
> No existe un endpoint de "reiniciar": reiniciar es simplemente volver a iniciar el recorrido desde el botón **Reiniciar recorrido**, que funciona aunque ya lo hayas completado.

## Archivos relacionados

- `src/tour.ts`: definición de pasos, renderizado del recuadro y lógica del recorrido.
- `public/tour.js`: la versión que se sirve al navegador en `/tour.js`.
- `src/index.ts`: endpoints `/admin/api/tour/*`.
- `src/views.ts`: inicio automático en el layout y botón **Reiniciar recorrido** del menú lateral.

## Relacionado

- [[GETTING_STARTED]] — Primeros pasos en el panel.
- [[INDEX|Centro de ayuda]] — Índice completo de guías.
