---
title: Mensajes (Unified Inbox)
description: La bandeja Mensajes es el centro unificado del panel para leer, clasificar y responder mensajes entrantes de todas las redes sociales: comentarios, menciones,…
audience: user
tags: [guides, unified, inbox]
last_verified: 2026-11-12
status: draft
---
# 📥 Mensajes (Unified Inbox)

La bandeja **Mensajes** (el Unified Inbox del panel) es el centro unificado para leer, clasificar y responder mensajes entrantes de todas las redes sociales: comentarios, menciones, mensajes directos y reseñas.

> [!TIP]
> Todo llega a la misma bandeja: no hace falta entrar a cada red por separado para revisar mensajes.

## Acceso

Andá a **Redes sociales → Mensajes** en el menú lateral.

## Qué muestra

- Todos los items de `social_inbox_items` en una sola lista.
- Filtros por:
  - **Estado**: unread, read, replied, archived, pending_approval, pending, auto.
  - **Canal**: LinkedIn, X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business, YouTube, Threads, Mastodon, WhatsApp.
  - **Cuenta**: filtra por cuenta social vinculada.
  - **Tipo**: comentario, mención, mensaje directo, reseña.
  - **Fecha**: rango desde/hasta.
  - **Búsqueda**: texto libre en autor o contenido.

## Acciones rápidas

En la lista podés:
- **Marcar leído**: cambia el estado a `read`.
- **Archivar**: cambia el estado a `archived`.
- **Responder**: abre la vista de detalle con el historial y el composer.
- **Ver**: abre el post original si hay URL.

## Vista de detalle

La pantalla `/admin/inbox/:id` muestra:
- Información completa del mensaje: autor, canal, cuenta, tipo, estado, contenido y sentimiento.
- Historial de respuestas guardadas en `social_inbox_replies`.
- Un composer para responder manualmente con plantillas guardadas.

## Respuesta manual

1. Escribí la respuesta o seleccioná una plantilla guardada.
2. Hacé clic en **Enviar respuesta**.
3. El panel guarda la respuesta en `social_inbox_replies` y:
   - **Google Business reviews**: intenta enviarla directamente por la API si la cuenta tiene token vigente y la reseña está sincronizada localmente.
   - **Otros canales**: guarda la respuesta con estado `pending_manual` y genera una notificación para que un operador la envíe desde la red nativa o desde SgChat cuando el conector esté listo.

## Estados de un item

- `unread`: no leído.
- `read`: leído.
- `replied`: respondido.
- `archived`: archivado.
- `pending_approval`: respuesta encolada por SgChat esperando aprobación humana (flujo HITL legacy).
- `pending`: pendiente de respuesta manual.
- `auto`: derivado automáticamente a SgChat porque el canal tiene auto-reply ON.

## Estados de una respuesta

- `sending`: en proceso.
- `sent`: enviada correctamente.
- `pending_manual`: guardada pero requiere envío manual (canal sin conector).
- `failed`: falló el envío.
- `auto_queued`: item derivado a SgChat automáticamente.

## Detección de colisiones

Si dos miembros del equipo intentan responder el mismo item al mismo tiempo, el panel muestra **"Alguien más está respondiendo"** y bloquea el composer. El lock se libera automáticamente al enviar, cancelar o cerrar la pestaña. Ver guía completa: [`COLLISION.md`](./COLLISION.md).

## Automatización con SgChat

La respuesta automática por SgChat se controla por canal desde **Configurar → Conexión con SgChat** (`/admin/settings/mcp`), sección **Automatización SgChat por red**.

- Por defecto todo está **OFF** (HITL).
- Solo un admin puede cambiar los toggles.
- Cuando un canal está ON, los mensajes entrantes por webhook se marcan como `auto` y SgChat puede listarlos y responder.
- Si el canal está OFF, los mensajes quedan en `pending` para respuesta manual.

Ver también: [`mcp-sgchat.md`](./mcp-sgchat.md).

## De dónde salen los mensajes (fetch por red)

El botón **Refrescar inbox** (`POST /admin/api/social/inbox/fetch`) llama a la API real de cada red con las credenciales vinculadas y guarda lo nuevo en `social_inbox_items` (sin duplicados). El resultado informa por cada cuenta si se pudo traer (`fetched`), si la API no lo permite (`unsupported`, con explicación) o si falló (`error`).

| Red | Qué trae | Qué NO trae (y por qué) |
|---|---|---|
| Bluesky | Menciones, respuestas y citas (`app.bsky.notification.listNotifications`) | — |
| X / Twitter | Menciones de la cuenta | DMs: X no los da por API en el plan estándar |
| Facebook | Comentarios de las publicaciones de la página; mensajes privados si la app tiene el permiso `pages_messaging` | DMs si falta ese permiso (se avisa en el resultado) |
| Instagram | Comentarios de tus publicaciones | DMs: requieren aprobación avanzada de Meta |
| LinkedIn | Comentarios de tus publicaciones recientes hechas desde el panel | Mensajes privados: LinkedIn solo los da con el producto "Community Management" (aprobación de LinkedIn) |
| Google Business | Reseñas de la ubicación vinculada | Mensajes privados: no están en la API estándar |
| TikTok | — | **No soportado por la API**: comentarios y DMs requieren aprobación especial de TikTok |
| Pinterest | — | **No soportado por la API**: Pinterest v5 no expone inbox ni mensajes |
