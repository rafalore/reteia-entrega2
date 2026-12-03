---
title: Bloqueos De Edición En Equipo (Collision Locks)
description: Esta guía describe cómo el panel evita que dos usuarios editen o respondan el mismo item al mismo tiempo, qué ver en la UI y cómo funciona el heartbeat…
audience: user
tags: [guides, collision, locks, bloqueos, edicion, equipo]
last_verified: 2026-11-12
status: draft
---
# 🔒 Bloqueos de edición en equipo (Collision Locks)

Esta guía describe cómo el panel evita que dos usuarios editen o respondan el mismo item al mismo tiempo, qué ver en la UI y cómo funciona el heartbeat automático.

> [!INFO]
> Para la referencia técnica completa de la tabla `collision_locks` y los endpoints genéricos, ver [COLLISION](/admin/docs/guides/COLLISION.md).

## ¿Qué protege?

| Recurso | UI afectada | Ejemplo de colisión |
|---|---|---|
| Borrador | `/admin/review/:id` | Dos editores abren el mismo borrador. |
| Campaña | `/admin/campaigns/:id` (futuro) | Dos usuarios ajustan presupuesto/creativos. |
| Mensaje de inbox | `/admin/inbox/:id`, `/admin/social/inbox` | Dos agentes responden el mismo mensaje. |

## Flujo de usuario

1. **Abrir**: al entrar en la pantalla de edición o en el composer de respuesta, el panel intenta adquirir un lock exclusivo.
2. **Banner**: si alguien más ya tiene el lock, aparece un aviso con el nombre de usuario y se deshabilitan los botones **Guardar** y **Aprobar**.
3. **Heartbeat**: mientras la pestaña permanezca abierta, el frontend envía `POST /admin/api/lock/heartbeat` cada 60 segundos para renovar el lock.
4. **Liberar**: al guardar, cancelar, enviar la respuesta o cerrar la pestaña se libera el lock.
5. **Expiración**: si el usuario cierra el navegador, el lock expira tras el TTL y otro usuario puede tomarlo.

## Estados del banner

| Estado | Mensaje típico | Acción del usuario |
|---|---|---|
| Lock propio | — | Editar y guardar normalmente. |
| Lock de otro | "Editando por @ana" / "Alguien más está respondiendo" | Solo lectura; esperar o pedirle al usuario que cierre. |

## Endpoints principales

```http
POST /admin/api/locks/acquire
POST /admin/api/locks/release
GET  /admin/api/locks/:resource_type/:resource_id
POST /admin/api/lock/heartbeat
POST /admin/api/drafts/:id/lock
POST /admin/api/drafts/:id/lock/refresh
DELETE /admin/api/drafts/:id/lock
```

### Adquirir lock

```http
POST /admin/api/locks/acquire
Content-Type: application/json

{
  "resource_type": "draft",
  "resource_id": "42",
  "ttl_seconds": 900
}
```

**Éxito (`200`)**

```json
{
  "ok": true,
  "lock": {
    "id": 1,
    "resource_type": "draft",
    "resource_id": "42",
    "username": "luis",
    "expires_at": "2026-08-11T13:24:00.000Z"
  }
}
```

**Conflicto (`409`)**

```json
{
  "ok": false,
  "error": "Recurso bloqueado por ana.",
  "username": "ana"
}
```

## Heartbeat y timeout

- TTL por defecto: **15 minutos** para borradores, **2 minutos** para respuestas de inbox.
- Heartbeat frontend: cada **60 segundos**.
- El lock expira cuando pasa el TTL sin un heartbeat que lo renueve: con TTL de 120 segundos, alcanzan un par de heartbeats perdidos seguidos.

## Preguntas frecuentes

**¿Puede un administrador forzar el lock de otro usuario?**
No desde la UI. Solo el propietario del lock (o una intervención directa en base de datos) puede liberarlo antes de tiempo.

**¿El lock impide ver el borrador?**
No. La vista de lectura sigue disponible; solo se bloquean guardar/aprobar/responder.

**¿Qué pasa si el navegador se cierra inesperadamente?**
El lock expira por TTL y otro usuario puede tomarlo.

## Archivos relacionados

- `src/db.ts`: helpers `acquireLock`, `releaseLock`, `refreshLock`, `isLocked`, `getActiveLocks`.
- `src/index.ts`: rutas `/admin/api/locks/*` y `/admin/api/lock/heartbeat`.
- `src/views.ts`: banner de colisión en detalle de borrador e inbox.
- `src/collision-integration.test.ts`: tests de integración.

## Relacionado

- [COLLISION](/admin/docs/guides/COLLISION.md) — Referencia técnica de detección de colisiones.
- [REVIEW_MANAGEMENT](/admin/docs/guides/REVIEW_MANAGEMENT.md) — Flujo de revisión y aprobación.
- [UNIFIED_INBOX](/admin/docs/guides/UNIFIED_INBOX.md) — Centro de mensajes unificado.
