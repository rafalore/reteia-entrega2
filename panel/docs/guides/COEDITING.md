---
title: Co-Edición En Tiempo Real De Borradores
description: Esta guía explica cómo funciona la co-edición en tiempo real del panel Reteia, cómo se integra con el sistema de locks de colisión existente y qué esperar como…
audience: user
tags: [guides, coediting, co, edicion, tiempo, real]
last_verified: 2026-11-12
status: draft
---
# Co-edición en tiempo real de borradores

Esta guía explica cómo funciona la co-edición en tiempo real del panel Reteia,
cómo se integra con el sistema de locks de colisión existente y qué esperar
como usuario del composer de borradores.

> [!TIP]
> La API de co-edición no requiere configuración y ya está activa. La integración del cliente en el composer está pendiente: hasta que el script se incluya en las pantallas de edición, los cursores y ediciones remotas no se ven en la UI. Ver [Integración futura](#integración-futura).

## Resumen

La co-edición permite que dos o más usuarios trabajen simultáneamente sobre el
mismo borrador sin pisarse los cambios. El sistema muestra:

- La posición del cursor de cada editor remoto como una etiqueta de color.
- Las ediciones de campo que hacen otros usuarios, aplicadas con un pequeño
  retardo (debounce) para no interrumpir la escritura local.
- El estado actual de los locks de colisión, para saber quién tiene el recurso
  bloqueado.

## Cómo se activa

Los endpoints de co-edición ya están registrados y funcionando. El script de
cliente (`src/coediting-views.ts`) todavía no se incluye en las páginas del
composer, así que la experiencia en vivo (cursores y ediciones remotas) no es
visible en la UI hasta que se integre. No requiere configuración adicional por
parte del usuario.

Al abrir un borrador, el navegador:

1. Conecta un stream de eventos del servidor (SSE) a
   `/admin/api/coediting/stream?draft_id=...`.
2. Envía periódicamente la posición del cursor a
   `/admin/api/coediting/cursor`.
3. Envía el valor de los campos editados a
   `/admin/api/coediting/field`.

## API de co-edición

### `POST /admin/api/coediting/cursor`

Publica la posición actual del cursor del usuario.

```json
{
  "draft_id": 42,
  "cursor_range": {
    "field": "content",
    "start": 120,
    "end": 135
  }
}
```

### `POST /admin/api/coediting/field`

Publica el valor actual de un campo editado.

```json
{
  "draft_id": 42,
  "field_name": "content",
  "value": "Texto actualizado por otro editor"
}
```

### `GET /admin/api/coediting/state?draft_id=...`

Devuelve el estado completo de co-edición del borrador:

```json
{
  "success": true,
  "state": {
    "draftId": 42,
    "cursors": [
      {
        "id": 1,
        "draftId": 42,
        "userId": 3,
        "username": "ana",
        "cursorRange": { "field": "content", "start": 120, "end": 135 },
        "updatedAt": "2026-08-24T00:15:00.000Z"
      }
    ],
    "fieldEdits": [
      {
        "id": 1,
        "draftId": 42,
        "userId": 3,
        "username": "ana",
        "fieldName": "content",
        "value": "Texto actualizado por otro editor",
        "appliedAt": "2026-08-24T00:15:05.000Z"
      }
    ],
    "lock": null
  }
}
```

### `GET /admin/api/coediting/stream?draft_id=...`

Stream de eventos SSE que emite:

- `connected`: confirmación de conexión.
- `cursor-moved`: un editor movió el cursor.
- `field-edited`: un editor modificó un campo.
- `lock-acquired` / `lock-released`: eventos de locks de colisión reutilizados
  desde el canal existente.

## Modelo de datos

Se agregaron dos tablas en `src/db.ts`:

- `draft_cursor_positions`: guarda la última posición del cursor de cada usuario
  por borrador (`draft_id`, `user_id`, `cursor_range`, `updated_at`).
- `draft_field_edits`: guarda la última edición de cada campo por usuario
  (`draft_id`, `user_id`, `field_name`, `value`, `applied_at`).

Ambas tablas tienen referencias foráneas a `drafts` y `users` con eliminación en
cascada, y se limpian automáticamente las entradas más antiguas que 60 minutos.

## Convivencia con los locks de colisión

La co-edición no reemplaza el sistema de locks: lo complementa. Si un usuario
adquiere el lock de un borrador, los demás siguen recibiendo eventos de cursor y
cambios de campo, pero el banner de solo lectura sigue indicando quién tiene el
control.

El canal SSE de co-edición reutiliza el mismo `EventEmitter` del sistema de
locks, por lo que los eventos de lock se transmiten también por
`/admin/api/coediting/stream`.

## Limitaciones y buenas prácticas

- Los cambios remotos no se aplican mientras el cursor local esté en el mismo
  campo, para evitar que se pierda lo que se está escribiendo.
- Los eventos de campo se aplican con un debounce de 250 ms.
- La posición del cursor se aproxima visualmente; en textareas grandes puede no
  coincidir exactamente con la línea real del editor remoto.
- Se recomienda no editar el mismo campo al mismo tiempo; usar la co-edición
  para revisar y comentar, no para reescribir simultáneamente un mismo párrafo.

## Integración futura

El equipo de frontend debe incluir el script generado por
`coeditingComposerScript(draftId, user, fields)` en la plantilla del composer.
Los endpoints ya están disponibles en `src/coediting-routes.ts` y se registran
con `registerCoeditingRoutes(app, requireAuth)`.
