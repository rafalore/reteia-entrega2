---
title: Configurar Telegram
description: Conexión de cuentas sociales
audience: user
tags: [guides, telegram, configurar]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Telegram no usa OAuth: conectás un bot a un canal o grupo con su token y chat ID.

# ✈️ Configurar Telegram

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Una cuenta de Telegram.
- Un **bot** creado con [@BotFather](https://t.me/botfather).
- Un canal o grupo donde el bot sea **administrador**.
- El **bot token** y el **chat ID** del destino.

---

## Paso 1 — Crear el bot con @BotFather

1. Abrí Telegram y buscá el contacto 👉 [@BotFather](https://t.me/botfather).
2. Enviá el comando `/newbot`.
3. Elegí un nombre, por ejemplo `Panel IA`.
4. Elegí un username que termine en `bot`, por ejemplo `panelia_miempresa_bot`.
5. Copiá el **token** que te muestra.

> [!WARNING]
> Guardalo bien. BotFather solo lo muestra una vez; si lo perdés, usá `/revoke` para generar uno nuevo.

---

## Paso 2 — Preparar el canal o grupo

1. Creá un canal o grupo nuevo, o usá uno existente.
2. Agregá al bot como **administrador**.
3. Concedele permiso para **enviar mensajes**.
4. Obtené el **chat ID**:
   - Si el canal/grupo tiene username público, podés usar `@username`.
   - Si es privado, obtené el ID numérico (suele empezar con `-100`) enviando un mensaje y consultando `https://api.telegram.org/bot<TOKEN>/getUpdates`.

---

## Paso 3 — Cargar en el panel

1. Andá a **Redes sociales → Canales** y entrá a la tarjeta de Telegram (o directamente a `/admin/telegram`).
2. Hacé clic en **Agregar cuenta Telegram** (o usá el wizard de Telegram).
3. Completá:
   - **Nombre identificatorio:** `Canal de novedades`
   - **Bot token:** el token que copiaste
   - **Chat ID:** `-1001234567890` o `@canalusuario`
   - **Username del canal (opcional):** `@canalusuario` para generar el enlace público
4. Hacé clic en **Crear cuenta** y luego en **Test conexión**.

---

## Aprobación HITL con botones inline (CW-112)

Con el módulo **`telegram_hitl_approval`** activo (Módulos → Redes, viene apagado), los borradores de Telegram **no se publican directo**:

1. El panel envía el borrador al chat con dos **botones inline**: ✅ Aprobar y publicar / ❌ Rechazar.
2. Una persona aprieta un botón en Telegram.
3. El webhook `POST /webhooks/telegram` recibe el `callback_query`, publica (o descarta) el borrador y deja auditoría.

Configuración del webhook:

1. Definí un secreto en `.env`:
   ```env
   TELEGRAM_WEBHOOK_SECRET=un-secreto-largo-y-aleatorio
   ```
2. Registrá el webhook apuntando a la URL pública del panel (Telegram exige HTTPS):
   ```
   https://api.telegram.org/bot<TOKEN>/setWebhook
   {
     "url": "https://<tu-panel>/webhooks/telegram",
     "secret_token": "un-secreto-largo-y-aleatorio"
   }
   ```
3. El panel valida el header `X-Telegram-Bot-Api-Secret-Token` contra el secreto. Sin secreto configurado el webhook responde 503; con secreto inválido, 401.

> [!INFO]
> La bandeja de revisión (`/admin/inbox`) muestra cada solicitud pendiente con su estado (`pending`, `replied` si se publicó, `archived` si se rechazó).

---

## Business Bots (Telegram Business)

Si el bot está conectado a una cuenta con **Telegram Business** (Bot API 7.2+):

- Pasá el `business_connection_id` en el body de `POST /admin/api/telegram/publish` para publicar en modo Business (`business_connection_id` en `sendMessage`/`sendPhoto`).
- El **Test conexión** valida también la conexión de negocio con `getBusinessConnection` cuando se le pasa un `business_connection_id`, e informa el ID en el mensaje de resultado.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Unauthorized" o "Not Found" | Verificá que el bot token sea correcto. |
| "chat not found" | Revisá el chat ID. Si es privado, asegurate de usar el ID numérico. |
| "Forbidden: bot is not a member" | Agregá el bot como administrador del canal/grupo. |
| No publica la imagen | Verificá que el borrador tenga una imagen principal y que el archivo exista en disco. |
| Webhook 503 | Falta `TELEGRAM_WEBHOOK_SECRET` en `.env`; reiniciá el panel. |
| Webhook 401 | El `secret_token` de `setWebhook` no coincide con `TELEGRAM_WEBHOOK_SECRET`. |
| "Business connection not found" | El `business_connection_id` es inválido o la cuenta Business no tiene el bot conectado. |
