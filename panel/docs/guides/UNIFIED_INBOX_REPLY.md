---
title: Unified Inbox: Respuestas
description: El Unified Inbox (/admin/inbox) centraliza comentarios, menciones, mensajes directos y reseñas de todas las redes. Esta guía se enfoca en responder…
audience: user
tags: [guides, unified, inbox, reply, respuestas]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Las respuestas manuales se guardan siempre; solo Google Business intenta enviarlas por API. Los demás canales quedan como "pendiente manual" hasta que un operador las envíe desde la red nativa o desde SgChat.

# 💬 Unified Inbox: Respuestas

El **Unified Inbox** (`/admin/inbox`) centraliza comentarios, menciones, mensajes directos y reseñas de todas las redes. Esta guía se enfoca en responder manualmente, usar plantillas guardadas y activar la respuesta automática de SgChat.

![Unified inbox](/admin/help-screenshots/dashboard.png)

## ¿Qué hace esta pantalla?

- Lista todos los `social_inbox_items` con filtros por estado, canal, cuenta, tipo, fecha y búsqueda.
- Permite marcar items como leídos, archivados o respondidos.
- Abre una vista de detalle con el historial de respuestas y un composer.
- Soporta **respuestas manuales** con texto libre o plantillas guardadas.
- Permite sugerir una respuesta con IA.
- Integra con SgChat para respuesta automática por canal.

## ¿Por qué es útil?

Evita tener que entrar a cada red social por separado: leés, clasificás y respondés todo desde un solo lugar, con colaboración en equipo y trazabilidad.

## Requisitos previos

- Permiso `social.view` para ver.
- Permiso `social.edit` para responder.
- (Opcional) Cuentas sociales conectadas y mensajes sincronizados por webhooks o fetch.

## Estados de un item

| Estado | Significado |
|---|---|
| `unread` | No leído. |
| `read` | Leído. |
| `replied` | Respondido. |
| `archived` | Archivado. |
| `pending` | Pendiente de respuesta manual. |
| `pending_approval` | Respuesta preparada esperando aprobación. |
| `auto` | Derivado automáticamente a SgChat. |

## Paso a paso

### Responder manualmente

1. Andá a **Redes sociales → Mensajes** (`/admin/inbox`).
2. Filtrá por canal, estado o tipo para encontrar el mensaje.
3. Hacé clic en **Responder**.
4. En el detalle:
   - Escribí la respuesta en el composer.
   - O seleccioná una **plantilla guardada** del menú desplegable.
5. Hacé clic en **Enviar respuesta**.
6. El sistema guarda la respuesta e intenta enviarla:
   - **Google Business**: envío real por API si hay token vigente.
   - **Otros canales**: estado `pending_manual` y notificación para envío manual.

### Usar plantillas guardadas

1. Andá a **Redes sociales → Respuestas guardadas** (`/admin/saved-replies`).
2. Creá plantillas con nombre, red, contenido y placeholders.
3. Desde el inbox, al abrir un item, elegí la plantilla en el composer.
4. Personalizá el texto antes de enviar.

### Sugerir respuesta con IA

1. Dentro del detalle de un item, hacé clic en **Sugerir respuesta**.
2. El sistema usa el LLM configurado para proponer un texto.
3. Revisá y enviá la sugerencia, o descartala y escribí una propia.

### Activar respuesta automática de SgChat

1. Andá a **Configurar → Conexión con SgChat** (`/admin/settings/mcp`).
2. Habilitá **Habilitar conexión con SgChat** y **Puente social con SgChat**.
3. En la sección **Automatización SgChat por red**, activá los canales que querés que respondan automáticamente.
4. Asegurate de que SgChat tenga configurado el webhook inbound con el secreto correcto (ver [[WEBHOOKS_INBOUND]]).

> Por defecto todo está **OFF**: los mensajes quedan en `pending` para respuesta humana.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "La respuesta no puede estar vacía" | Se intentó enviar sin texto. | Escribí algo en el composer. |
| "Respuesta guardada como pendiente manual" | El canal no tiene conector de envío. | Enviá la respuesta desde la red nativa o configurá SgChat. |
| "Alguien más está respondiendo" | Hay un lock de colisión activo. | Esperá o pedile al compañero que cierre el item. |
| SgChat no responde automáticamente | MCP o social bridge deshabilitados, o el canal está OFF. | Verificá `/admin/settings/mcp`. |

## Guías relacionadas

- [[UNIFIED_INBOX]] — Guía general del inbox unificado.
- [[mcp-sgchat]] — Integración con SgChat.
- [[WEBHOOKS_INBOUND]] — Webhook inbound para mensajes de SgChat.
- [[COLLISION_LOCKS]] — Bloqueos de edición en equipo.

→ Volvé al [[INDEX|Índice de guías]].
