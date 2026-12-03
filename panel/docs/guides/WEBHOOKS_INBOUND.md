---
title: Webhooks: Salientes Y Entrantes
description: El módulo Webhooks (/admin/webhooks) configura endpoints salientes que el panel invoca cuando ocurren eventos. Además, expone el endpoint…
audience: user
tags: [guides, webhooks, inbound, salientes, entrantes]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> El panel envía webhooks salientes ante eventos importantes y recibe un webhook inbound de SgChat. Ambos usan firma HMAC-SHA256 para seguridad.

# 🔌 Webhooks: Salientes y Entrantes

El módulo **Webhooks** (`/admin/webhooks`) configura endpoints salientes que el panel invoca cuando ocurren eventos. Además, expone el endpoint `/webhooks/reteia/inbound` para recibir mensajes de SgChat de forma segura.

![Webhooks](/admin/help-screenshots/settings.png)

## ¿Qué hace esta pantalla?

### Webhooks salientes

- Crea, edita, activa/desactiva y elimina webhooks.
- Suscribe cada webhook a uno o más eventos:
  - `post.published`
  - `post.scheduled`
  - `post.failed`
  - `comment.received`
  - `campaign.completed`
  - `credit.low`
  - `insight.generated`
- Envía un header `X-Webhook-Signature` con HMAC-SHA256 del payload.
- Permite hacer un envío de prueba.

### Webhook inbound de SgChat

- Recibe items (`comment`, `mention`, `dm`, `review`) en un array JSON.
- Verifica la firma con `X-Reteia-Signature` y el secreto configurado.
- Si el canal tiene auto-respuesta activa y el puente SgChat está habilitado, deriva el mensaje a SgChat automáticamente.

## ¿Por qué es útil?

Integrá el panel con sistemas externos (CRM, notificaciones, SgChat) de forma confiable y verificable. Los webhooks salientes avisan de eventos; el inbound centraliza mensajes sociales.

## Requisitos previos

- Permiso `webhooks.view` y `webhooks.manage`.
- Para inbound: tener habilitado el servidor MCP y el puente social en `/admin/settings/mcp`.
- Contar con el secreto de webhook inbound (`reteia_webhook_secret`).

## Paso a paso

### Configurar un webhook saliente

1. Andá a **Administrar → Avisos automáticos** (`/admin/webhooks`).
2. Hacé clic en **Nuevo webhook**.
3. Completá:
   - **Nombre**.
   - **URL** del endpoint externo.
   - **Eventos** a los que te querés suscribir.
   - **Secret** (se encripta en la base de datos).
   - **Activo**.
4. Guardá.
5. Usá el botón **Test** para enviar un evento de prueba y verificar que el receptor valide la firma.

### Configurar el webhook inbound de SgChat

1. Andá a **Seguridad → Conexión con SgChat** (`/admin/settings/mcp`).
2. Habilitá la **conexión con SgChat** y el **puente social**.
3. Generá o cargá el **Webhook secret (Reteia/SgChat)**.
4. En SgChat, configurá la URL `https://panel.tudominio.com/webhooks/reteia/inbound` y el mismo secreto.
5. (Opcional) Activá el **auto-reply por canal** para que los mensajes entrantes se deriven a SgChat automáticamente.

### Verificar una firma inbound

El receptor debe calcular:

```
HMAC-SHA256(secreto, raw_body) == X-Reteia-Signature
```

El panel hace lo mismo para validar que el mensaje proviene de SgChat.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Invalid signature" (inbound) | El secreto no coincide o el body fue modificado. | Revisá el secreto en ambos lados y asegurate de leer el body raw. |
| "Webhook not configured" | Falta `reteia_webhook_secret`. | Configuralo en `/admin/settings/mcp`. |
| No se dispara el webhook saliente | El evento no está suscrito o el webhook está inactivo. | Revisá eventos y estado. |
| "Missing secret" en test | El webhook saliente no tiene secreto. | Cargá uno antes de enviar. |
| Los mensajes no derivan a SgChat | MCP o social bridge deshabilitados, o auto-reply OFF. | Verificá `/admin/settings/mcp`. |

## Guías relacionadas

- [[mcp-sgchat]] — Integración completa con SgChat.
- [[UNIFIED_INBOX_REPLY]] — Responder mensajes entrantes.
- [[API_REFERENCE]] — Referencia de endpoints.

→ Volvé al [[INDEX|Índice de guías]].
