---
title: Conector Slack
description: Este conector guarda la configuración de OAuth de Slack en la base de datos. Las llamadas reales a la API de Slack están bloqueadas hasta que se configuren…
audience: user
tags: [guides, slack, connector, conector]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Conectá un workspace de Slack para enviar notificaciones y mensajes desde el panel.

# 🔌 Conector Slack

## 📝 Antes de empezar

Este conector guarda la configuración de OAuth de Slack en la base de datos. **Las llamadas reales a la API de Slack están bloqueadas hasta que se configuren credenciales válidas.**

> [!WARNING]
> Este conector es independiente de la configuración de notificaciones Slack en `/admin/settings/slack`. Acá se guarda una conexión OAuth de bot/workspace completa.

Necesitás:

- Un workspace de Slack donde seas administrador.
- Una app en [Slack API](https://api.slack.com/apps).
- Client ID y Client Secret de la app.

---

## 🚀 Crear una conexión

1. Andá a **Integraciones → Slack** (`/admin/integrations/slack`).
2. Hacé clic en **Agregar conexión**.
3. Completá:
   - **Nombre identificatorio**: ej. *Slack principal*.
   - **App ID**: opcional, el ID de la app de Slack.
   - **Client ID**: el ID de cliente OAuth.
   - **Client Secret**: el secreto de cliente OAuth.
   - **Team ID**: opcional, ej. `T00XXXXXX`.
   - **Nombre del workspace**: opcional, para referencia.
   - **Channel ID**: opcional, el canal por defecto, ej. `C00XXXXXX`.
   - **Redirect URI**: `https://<tu-panel>/admin/integrations/slack/oauth/callback`.
   - **Scopes**: `chat:write,channels:read,team:read` (o los que necesites).
4. Marcá **Activo** si querés que la conexión esté habilitada.
5. Guardá.

> [!INFO]
> Client ID, Client Secret, tokens y webhook URL se cifran con `PANEL_ENCRYPTION_KEY` antes de guardarse.

---

## 🧪 Probar la conexión

1. En la lista de conexiones, hacé clic en **Test**.
2. El panel verifica que la conexión exista y esté activa.
3. Mientras no haya credenciales reales, el test indica que se ejecuta en **modo esqueleto**.

---

## ✏️ Editar o eliminar

- Hacé clic en **Editar** para cambiar nombre, canal o estado.
- El campo **Client Secret** se deja en blanco si no querés cambiarlo.
- Hacé clic en **Eliminar** para borrar la conexión. Se solicita confirmación.

---

## 🔐 Permisos

- `crm.view`: ver conexiones Slack.
- `crm.manage`: crear, editar, eliminar y probar conexiones.

---

## ⚠️ Notas

- El callback de OAuth es un esqueleto: no intercambia códigos reales con Slack hasta que se configuren credenciales.
- Para envío real de mensajes se requerirá implementar los métodos `chat.postMessage` y manejo de eventos en una etapa posterior.
