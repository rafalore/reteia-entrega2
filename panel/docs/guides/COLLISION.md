---
title: Detección De Colisiones En Equipo
description: Esta guía explica cómo el panel evita que dos miembros del equipo editen o respondan el mismo item al mismo tiempo.
audience: user
tags: [guides, collision, deteccion, colisiones, equipo]
last_verified: 2026-11-12
status: draft
---
# Detección de colisiones en equipo

> [!INFO]
> Para la versión centrada en la UI de adquisición/liberación de locks, ver [COLLISION_LOCKS](/admin/docs/guides/COLLISION_LOCKS.md).

Esta guía explica cómo el panel evita que dos miembros del equipo editen o respondan el mismo item al mismo tiempo.

## ¿Qué es la detección de colisiones?

Cuando varias personas trabajan en **Mensajes** o en **borradores**, puede pasar que dos usuarios intenten responder el mismo mensaje o editar el mismo borrador simultáneamente. El panel detecta estas colisiones y muestra un aviso para evitar respuestas duplicadas o ediciones perdidas.

## Recursos protegidos

| Tipo de recurso | Ejemplo | UI afectada |
|---|---|---|
| `inbox_item` | Mensaje de inbox unificado | `/admin/inbox/:id`, `/admin/social/inbox` |
| `draft` | Borrador en revisión | `/admin/review/:id` |
| `campaign` | Campaña (disponible para uso futuro) | — |

## Cómo funciona

1. **Adquisición de lock**: cuando un usuario abre un formulario de respuesta o empieza a editar un borrador, el panel intenta obtener un lock exclusivo para ese recurso.
2. **Aviso de colisión**: si otro usuario ya tiene el lock activo, se muestra el mensaje **"Alguien más está respondiendo"** (o "Editando por ...") y el formulario se bloquea.
3. **Heartbeat**: mientras el usuario siga en la página, el navegador envía un heartbeat cada 60 segundos para mantener el lock vivo.
4. **Liberación**: el lock se libera automáticamente al enviar la respuesta, cancelar, cerrar la pestaña o perder la sesión.
5. **Expiración**: si el usuario cierra el navegador sin liberar, el lock expira después de unos minutos y otro usuario puede tomarlo.

## Endpoints de la API

### Heartbeat

```http
POST /admin/api/lock/heartbeat
```

Refresca todos los locks activos de la sesión actual.

**Respuesta:**

```json
{
  "ok": true,
  "refreshed": 2,
  "user_id": 5
}
```

### Adquirir un lock genérico

```http
POST /admin/api/locks/acquire
Content-Type: application/json

{
  "resource_type": "inbox_item",
  "resource_id": "123",
  "ttl_seconds": 120
}
```

**Respuesta exitosa (`200`):**

```json
{
  "ok": true,
  "lock": {
    "id": 1,
    "resource_type": "inbox_item",
    "resource_id": "123",
    "locked_by": 5,
    "username": "ana",
    "expires_at": "2026-08-10T12:05:00.000Z",
    "session_id": "..."
  }
}
```

**Respuesta de conflicto (`409`):**

```json
{
  "ok": false,
  "error": "Recurso bloqueado por ana.",
  "locked_by": 7,
  "username": "ana"
}
```

### Liberar un lock

```http
POST /admin/api/locks/release
Content-Type: application/json

{
  "resource_type": "inbox_item",
  "resource_id": "123"
}
```

### Consultar estado de un lock

```http
GET /admin/api/locks/inbox_item/123
```

**Respuesta:**

```json
{
  "locked": true,
  "lock": {
    "id": 1,
    "resource_type": "inbox_item",
    "resource_id": "123",
    "username": "ana",
    "expires_at": "..."
  }
}
```

## Locks de borradores

Los borradores usan el mismo mecanismo de colisiones detrás de cámaras, manteniendo compatibilidad con el sistema anterior:

- `POST /admin/api/drafts/:id/lock`
- `POST /admin/api/drafts/:id/lock/refresh`
- `DELETE /admin/api/drafts/:id/lock`

El banner de "Editando por otro usuario" sigue apareciendo en `/admin/review/:id` cuando corresponda.

## Preguntas frecuentes

**¿Qué pasa si se me corta internet?**
El lock expira solo después del TTL (por defecto 120 segundos para inbox, 15 minutos para borradores). Otro usuario podrá tomarlo cuando expire.

**¿Puedo forzar el lock de otro usuario?**
No. Solo el usuario que lo adquirió (o un administrador con acceso directo a la base de datos) puede liberarlo antes de tiempo.

**¿El lock impide que alguien más vea el item?**
No. El lock solo bloquea la acción concurrente (responder o editar). La vista de lectura sigue disponible.

## Relacionado

- [UNIFIED_INBOX](/admin/docs/guides/UNIFIED_INBOX.md) — Centro de mensajes unificado.
- [REVIEW_MANAGEMENT](/admin/docs/guides/REVIEW_MANAGEMENT.md) — Flujo de revisión y aprobación de borradores.
