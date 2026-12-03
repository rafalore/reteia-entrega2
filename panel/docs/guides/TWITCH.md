---
title: Configurar Twitch
description: Conexión de cuentas sociales
audience: user
tags: [guides, twitch, configurar]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> El conector de Twitch permite publicar mensajes en el chat de un canal, crear clips y consultar el estado del stream desde el panel Reteia.

# 🎮 Configurar Twitch

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Una cuenta de Twitch (la cuenta que autoriza la app).
- Acceso a [Twitch Developer Console](https://dev.twitch.tv/console).
- Las variables de entorno `TWITCH_CLIENT_ID` y `TWITCH_CLIENT_SECRET` configuradas en el panel.

---

## Paso 1 — Crear la aplicación en Twitch

1. Andá a [https://dev.twitch.tv/console](https://dev.twitch.tv/console).
2. Iniciá sesión con la cuenta de Twitch que querés usar.
3. Hacé clic en **Applications → Register Your Application**.
4. Completá:
   - **Name:** un nombre descriptivo, por ejemplo `Reteia Panel`.
   - **OAuth Redirect URL:** `{PANEL_URL}/admin/twitch/callback` (reemplazá `{PANEL_URL}` por la URL pública de tu panel).
   - **Category:** por ejemplo `Application Integration`.
5. Guardá la aplicación.
6. Copiá el **Client ID** y hacé clic en **New Secret** para obtener el **Client Secret**.

> [!WARNING]
> El Client Secret solo se muestra una vez. Guardalo en un lugar seguro.

---

## Paso 2 — Configurar variables de entorno

Agregá o actualizá estas variables en el archivo `.env` del panel:

```bash
TWITCH_CLIENT_ID=tu-client-id
TWITCH_CLIENT_SECRET=tu-client-secret
TWITCH_REDIRECT_URI={PANEL_URL}/admin/twitch/callback
TWITCH_SCOPE=user:read:email channel:manage:clips chat:read chat:edit moderator:read:chatters
TWITCH_BOT_LOGIN=
```

- `TWITCH_REDIRECT_URI` debe coincidir exactamente con la URL registrada en Twitch.
- `TWITCH_SCOPE` define los permisos solicitados.
- `TWITCH_BOT_LOGIN` es opcional; se usa como fallback cuando una cuenta no tiene `broadcaster_id` propio.

Reiniciá el panel para que tome las nuevas variables.

---

## Paso 3 — Conectar el canal desde el panel

1. Andá a `/admin/twitch`.
2. Ingresá un **nombre descriptivo** para la cuenta (por ejemplo `Canal principal`).
3. Hacé clic en **Conectar Twitch**.
4. Iniciá sesión en Twitch si es necesario y autorizá la aplicación.
5. Al finalizar, el panel redirige de vuelta y la cuenta aparece en la lista.

> [!TIP]
> También podés usar el wizard desde `/admin/wizard/twitch` para ver la guía paso a paso.

---

## Funciones disponibles

| Función | Descripción | Scope requerido |
|---|---|---|
| Ver estado del stream | Muestra si el canal está en vivo, título, juego y espectadores. | `user:read:email` |
| Enviar mensaje de chat | Publica un mensaje en el chat del canal. | `chat:edit` |
| Crear clip | Genera un clip de la transmisión en vivo. | `channel:manage:clips` |
| Clip factory desde VOD (CW-116) | Propone clips desde los VODs archivados y los crea solo tras aprobación humana. | `channel:manage:clips` |
| Ver suscripciones EventSub | Lista suscripciones activas de EventSub. | `user:read:email` |

> [!INFO]
> Si la cuenta no tiene permiso de chat (`chat:edit`), el botón de publicar mensaje crea un clip y devuelve su URL como fallback.

---

## 🎬 Clip factory desde VOD con aprobación (CW-116)

El módulo **"Clip factory desde VOD con aprobación (HITL)"** (Módulos → Redes, apagado por defecto) convierte los VODs archivados del canal en propuestas de clips con revisión humana:

1. Activá el módulo desde **Módulos → Redes**.
2. Abrí el detalle de la cuenta de Twitch y hacé clic en **Clips VOD** (`/admin/twitch/:id/vods`).
3. El panel lista los VODs archivados (GET `/helix/videos?type=archive`) y propone 3 segmentos de 60 s espaciados dentro de cada VOD (con un margen del 5% al inicio y al final).
4. Cada propuesta se **envía a aprobación**: se encola como ítem `review` pending en la bandeja unificada (`social_inbox_items`), con el VOD y el segmento serializados. **El clip todavía no se crea.**
5. En la misma página, una persona aprueba la solicitud con **"Aprobar y crear clip"**: recién ahí el panel llama a la API de clips y marca la solicitud como procesada.

> [!WARNING]
> La API pública de clips de Twitch captura el momento desde el **stream en vivo**; no acepta timestamps de inicio/fin sobre un VOD offline. Los tiempos de la propuesta quedan guardados en el ítem de aprobación para la edición manual del clip en Twitch. Si el canal no está en vivo, la creación del clip falla con el error de la API.

---

## API del panel

El conector expone endpoints JSON bajo `/admin/api/twitch`:

- `GET /admin/api/twitch/accounts` — lista las cuentas conectadas.
- `DELETE /admin/api/twitch/accounts/:id` — elimina una cuenta.
- `POST /admin/api/twitch/:id/test` — testea la conexión.
- `POST /admin/api/twitch/:id/publish` — publica un mensaje de chat (body: `message`).
- `GET /admin/api/twitch/:id/stream` — consulta el estado del stream y del canal.
- `GET /admin/twitch/:id/vods` — página del clip factory: VODs archivados, propuestas y solicitudes pendientes (CW-116, requiere módulo activo).
- `POST /admin/api/twitch/:id/clips/request` — encola una propuesta de clip para aprobación HITL (body: `vod_id`, `vod_title`, `vod_url`, `vod_duration`, `index`).
- `POST /admin/api/twitch/:id/clips/approve` — aprueba la solicitud y crea el clip (body: `review_item_id`).

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| `Invalid client` o `Client ID invalid` | Verificá que `TWITCH_CLIENT_ID` y `TWITCH_CLIENT_SECRET` sean correctos y que no tengan espacios. |
| `Redirect URI mismatch` | Asegurate de que `TWITCH_REDIRECT_URI` coincida exactamente con la URL registrada en Twitch Developer Console. |
| `Forbidden` al enviar chat | La cuenta que autorizó debe ser la misma que el `broadcaster_id` o tener permisos de editor/moderador en el canal destino. |
| No se puede crear clip | El canal debe estar transmitiendo en vivo y la cuenta debe tener el scope `channel:manage:clips`. |
| "Activalo desde Módulos → Redes" en Clips VOD | El módulo CW-116 viene apagado por defecto; activalo desde Módulos → Redes. |
| La aprobación de un clip falla con el canal offline | La API de clips captura desde el stream en vivo: transmití en vivo o editá el clip a mano en Twitch con los tiempos guardados en la solicitud. |
| Token expirado | Usá el botón **Test** en el detalle de la cuenta; el panel actualiza el estado y podés reconectar si es necesario. |

---

## Enlaces útiles

- [Twitch Developer Console](https://dev.twitch.tv/console)
- [Autenticación de Twitch](https://dev.twitch.tv/docs/authentication/)
- [Scopes de Twitch](https://dev.twitch.tv/docs/authentication/scopes/)
- [Referencia de la API de Twitch](https://dev.twitch.tv/docs/api/reference/)
