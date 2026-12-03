---
title: Guía: Notificaciones Y Alertas De Slack
description: Reteia puede enviar alertas automáticas a un canal de Slack usando un Incoming Webhook. Es completamente opcional: si no lo configurás, el panel sigue…
audience: user
tags: [guides, slack, notifications, guia, notificaciones, alertas]
last_verified: 2026-11-12
status: draft
---
# 🔕 Guía: Notificaciones y alertas de Slack

Reteia puede enviar alertas automáticas a un canal de Slack usando un **Incoming Webhook**. Es completamente opcional: si no lo configurás, el panel sigue funcionando igual y no falla nada.

> [!TIP]
> La webhook URL se cifra en la base de datos (`app_settings`). No se muestra en la UI tras guardarse.

---

## 1. Crear una app de Slack

1. Entrá a [https://api.slack.com/apps](https://api.slack.com/apps) con tu cuenta de Slack.
2. Hacé clic en **Create New App**.
3. Elegí **From scratch**.
4. Completá:
   - **App Name**: por ejemplo, `Reteia Alerts`.
   - **Workspace**: el workspace donde querés recibir las alertas.
5. Hacé clic en **Create App**.

---

## 2. Activar Incoming Webhooks

1. En la barra lateral de la app, andá a **Incoming Webhooks**.
2. Pasá el toggle a **On**.
3. Hacé clic en **Add New Webhook to Workspace**.
4. Seleccioná el canal donde querés recibir las alertas (por ejemplo `#alertas` o `#devops`).
5. Autorizá la app.
6. Copiá la URL que empieza con:
   ```
   https://hooks.slack.com/services/T.../B.../...
   ```

---

## 3. Configurar Reteia

1. Entrá al panel como admin: **Configurar → Config. avanzada → Slack** (`/admin/settings/slack`).
2. Marcá **Activar alertas de Slack**.
3. Pegá la **Webhook URL** obtenida en el paso anterior.
4. Opcionalmente configurá:
   - **Canal**: si querés sobreescribir el canal por defecto de la webhook (ej. `#alertas-reteia`).
   - **Nombre del bot**: el nombre que aparecerá como remitente.
   - **Emoji del bot**: el icono del mensaje (ej. `:rotating_light:`).
5. Seleccioná qué alertas querés recibir:
   - **Errores del sistema**: publicaciones agendadas fallidas, backups fallidos, etc.
   - **Publicaciones programadas exitosas**: confirmación de publicaciones automáticas.
   - **Alertas de seguridad**: login fallido repetido, scanning de paths, 403 repetidos.
   - **Watchdog cooldown / rate limit**: cuando el watchdog detecta rate limits o quotas.
   - **Reportes agendados generados**: cuando se generan y envían reportes diarios/semanales.
6. Guardá la configuración.

---

## 4. Probar la conexión

1. En la misma pantalla, hacé clic en **Test de conexión**.
2. Slack debería recibir un mensaje como:
   > 🔔 Slack connection test from Reteia Panel
3. Si ves el mensaje en el canal, la configuración está lista.

---

## 5. Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Error: Slack alerts are disabled" | No marcaste **Activar alertas de Slack** | Marcá el toggle y guardá. |
| "Error: Slack webhook URL is not configured" | Falta la URL | Revisá que la webhook URL esté guardada y no sea de solo lectura. |
| "HTTP 400 / invalid_payload" | Malformación del payload o canal inválido | Revisá el canal (debe empezar con `#` o ser un ID) y el emoji. |
| "HTTP 403" | La webhook fue revocada | Generá una nueva webhook en Slack y actualizala en Reteia. |
| No llega ninguna alerta | El tipo de alerta está desactivado | Revisá los toggles de tipos de alerta. |

---

## 6. Seguridad y buenas prácticas

- No compartas la webhook URL: cualquiera que la tenga puede publicar en tu canal.
- Creá un canal dedicado para alertas de infraestructura.
- Si dejás de usar Slack, desactivá las alertas desde la UI en lugar de borrar la URL a mano.

---

## Links oficiales

- Slack API — Incoming Webhooks: <https://api.slack.com/messaging/webhooks>
- Slack API — Your Apps: <https://api.slack.com/apps>
