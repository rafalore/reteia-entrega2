---
title: Configurar Reddit
description: Conexión de cuentas sociales
audience: user
tags: [guides, reddit, configurar]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Reddit usa el flujo OAuth para **apps instaladas**: solo necesitás el **Client ID** y una Redirect URI exacta. No se usa client secret.

# 🐽 Configurar Reddit

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Una cuenta de Reddit (por ejemplo `u/tuempresa`).
- El conector habilitado en el panel (`REDDIT_ENABLED=true`).
- Una app de tipo **installed app** creada en [Reddit → Apps](https://www.reddit.com/prefs/apps).

---

## Paso 1 — Habilitar el conector

Asegurate de tener en el `.env`:

```bash
REDDIT_ENABLED=true
REDDIT_CLIENT_ID=tu_client_id_de_reddit
REDDIT_REDIRECT_URI=https://tudominio.com/admin/reddit/callback
REDDIT_SCOPE="identity submit read"
REDDIT_USER_AGENT="ReteiaPanel/1.0 (by /u/tuempresa)"
```

- `REDDIT_REDIRECT_URI` debe coincidir exactamente con la URL pública del panel + `/admin/reddit/callback`.
- `REDDIT_SCOPE` debe ser exactamente `identity submit read` (identidad, publicación e inbox).

Reiniciá el servidor para que lea las variables.

---

## Paso 2 — Crear la app instalada en Reddit

1. Iniciá sesión en Reddit y andá a [Preferencias → Apps](https://www.reddit.com/prefs/apps).
2. Hacé clic en **crear otra app...** y seleccioná **installed app**.
3. Completá el nombre, por ejemplo `Reteia Panel`.
4. Pegá la Redirect URI exacta que figura en el paso 1.
5. Guardá la app y copiá el **Client ID** (la cadena alfanumérica debajo del nombre de la app).
6. Pegá ese Client ID en `REDDIT_CLIENT_ID` y reiniciá el panel.

> [!WARNING]
> La Redirect URI debe ser **idéntica** a la configurada en Reddit. Diferencias de barra final, `http`/`https` o dominio harán fallar el OAuth.

---

## Paso 3 — Conectar la cuenta

1. Andá a `/admin/reddit`.
2. Hacé clic en **Conectar Reddit**.
3. Revisá que el Client ID esté configurado y hacé clic en **Iniciar OAuth**.
4. Autorizá al panel en Reddit.
5. Volvés al panel y la cuenta aparece en `/admin/reddit`.

---

## Paso 4 — Probar y publicar

1. Desde `/admin/reddit`, hacé clic en **Ver** sobre la cuenta.
2. Hacé clic en **Test conexión** para validar el token.
3. La publicación corre por el conector (`publishRedditPost`): el panel publica en el subreddit que elijas con la cuenta conectada.

### Qué se publica

- **Posts de texto** (`self`) en el subreddit que elijas.
- **Posts de enlace** (`link`) con una URL externa.
- **Posts de imagen o video** (`image` / `video`) usando una URL pública.
- Opcionalmente marcado como `nsfw` o `spoiler`.

> [!WARNING]
> Cada subreddit tiene sus propias reglas, límites de karma mínimo y moderación. El panel envía el post pero no puede saltar restricciones de la comunidad.

---

## 📥 Inbox

El conector puede leer:

- Mensajes privados.
- Menciones y respuestas que lleguen al inbox de la cuenta.

Los datos se normalizan y pueden integrarse al **inbox unificado** del panel.

---

## Runtime Devvit (CW-119, opt-in)

Además del conector clásico, el panel soporta una **modalidad Devvit** para cuando desarrollás una app que corre en la infraestructura de Reddit. Viene **apagada por defecto**: activala desde **Módulos → Redes sociales adicionales → Runtime Devvit para Reddit**.

### ¿Cuándo conviene cada modalidad?

| Modalidad | Conviene cuando... |
|---|---|
| **App clásica (OAuth instalado)** — el default | Querés publicar posts e leer el inbox de tu cuenta desde el panel. Es la modalidad por defecto por *Responsible Builder Policy*. |
| **Runtime Devvit** — opt-in | Desarrollás una app Devvit (triggers, jobs, posts interactivos Blocks) que corre en la infra de Reddit y querés que el panel valide y empaquete sus configuraciones. |

### Qué valida el panel (CW-119)

- **Triggers**: eventos soportados (`PostSubmit`, `CommentSubmit`, `PostDelete`, `CommentDelete`, `PostEdit`, `CommentEdit`, `AppInstall`, `AppUpgrade`) con su handler; rechaza eventos fuera de la lista.
- **Jobs programados**: expresiones cron de **5 campos** (minuto hora día mes día-de-semana) con su handler.
- **Webhooks entrantes**: verificación de firma **HMAC-SHA256** (header `X-Devvit-Signature`, secreto compartido) y **allowlist** de tipos de evento aceptados — todo lo que no esté en la allowlist se rechaza.
- **Posts interactivos**: descriptor Blocks (título + descripción) que la app Devvit renderiza.

> [!WARNING]
> Devvit corre en la infraestructura de Reddit: el panel **no instala triggers ni jobs remotamente**. El panel valida y empaqueta las configuraciones; tu app Devvit (generada aparte) las registra con `Devvit.addTrigger` y `Devvit.addSchedulerJob`. Si buscás publicar desde el panel, usá el conector clásico.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Falta configurar REDDIT_CLIENT_ID" | Revisá que `REDDIT_CLIENT_ID` esté cargada y que el servidor se haya reiniciado. |
| "Error de autenticación con Reddit: state no coincide" | La cookie de state expiró (10 minutos) o la URL de callback se abrió en otro navegador. Reintentá el flujo. |
| "invalid_grant" o "Unauthorized" | El código expiró o la Redirect URI no coincide exactamente con Reddit. |
| "SUBREDDIT_NOTALLOWEDTORATE" o similar | El subreddit no permite publicar desde la cuenta. Revisá karma, reglas o baneos. |
| "Cuenta de Reddit no activa" | Hacé **Test conexión** o reconectá la cuenta. |
| No se publica desde la revisión de borradores | El conector de Reddit no se expone (todavía) como destino en el selector de la pantalla de revisión. | Publicá a través del conector (`publishRedditPost`) o de agentes que lo usen. |
| "Activalo desde Módulos → Redes" (Devvit) | El módulo Runtime Devvit está apagado. Activá el toggle desde **Módulos → Redes sociales adicionales**. |
| "Evento Devvit no soportado" | El evento no está en la lista soportada; usá uno de `PostSubmit`, `CommentSubmit`, `PostDelete`, `CommentDelete`, `PostEdit`, `CommentEdit`, `AppInstall`, `AppUpgrade`. |
| "El cron de Devvit debe tener 5 campos" | Usá el formato cron clásico de 5 campos, por ejemplo `30 9 * * *` (todos los días a las 9:30). |
| "Tipo de webhook Devvit rechazado por allowlist" | El evento entrante no está en tu allowlist de tipos aceptados; agregalo a la configuración o descartalo. |
