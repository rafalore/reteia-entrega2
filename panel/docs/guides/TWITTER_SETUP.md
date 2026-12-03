---
title: Configurar X / Twitter
description: Conexión de cuentas sociales
audience: user
tags: [guides, twitter, configurar]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> X/Twitter requiere una app en su portal de desarrollador. El acceso gratuito tiene limitaciones; para publicar frecuentemente puede ser necesario un plan de pago.

# 🐦 Configurar X / Twitter

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de X.
- Proyecto y app en 👉 [developer.twitter.com](https://developer.twitter.com/en/portal/dashboard).

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectar X / Twitter** desde [Configurar → Asistentes guiados](/admin/wizards) y desplegá **"¿Cómo consigo estas credenciales?"**. El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

---

## Paso 1 — Crear proyecto y app

1. Andá a 👉 [developer.twitter.com/en/portal/dashboard](https://developer.twitter.com/en/portal/dashboard).
2. Iniciá sesión con tu cuenta de X.
3. Hacé clic en **Create Project**.
4. Dentro del proyecto, hacé clic en **Create App**.

> [!TIP]
> Guía oficial: [developer.twitter.com/en/docs/apps/overview](https://developer.twitter.com/en/docs/apps/overview)

---

## Paso 2 — Configurar permisos

1. Entrá en la configuración de la app.
2. Andá a **User authentication settings**.
3. Habilitá **Read and Write**.
4. Configurá el tipo de app: **Web App**.
5. Agregá la callback URL:
   - `{PANEL_URL}/admin/twitter/callback` (reemplazá `{PANEL_URL}` por la URL pública de tu panel)
6. Guardá.

---

## Paso 3 — Obtener credenciales de la app

1. En la app de X Developer Portal, copiá:
   - **Client ID**
   - **Client Secret**
2. Guardalas en un lugar seguro. No las compartas.

> [!WARNING]
> El panel usa **OAuth 2.0 con PKCE**: no necesitás ni API Key/Secret de app ni Access Tokens manuales. Solo Client ID y Client Secret, más el permiso **Read and Write** en la app.

---

## Paso 4 — Cargar credenciales en el panel

1. Editá el archivo `.env` de tu instalación del panel y agregá:
   ```env
   TWITTER_CLIENT_ID=tu-client-id
   TWITTER_CLIENT_SECRET=tu-client-secret
   ```
   (Si tu panel no corre en `http://localhost:4322`, agregá también `TWITTER_REDIRECT_URI=http://<tu-servidor>:4322/admin/twitter/callback`.)
2. Reiniciá el servicio del panel para que tome las variables.

---

## Paso 5 — Conectar la cuenta

1. Andá a `/admin/twitter`.
2. Hacé clic en **Conectar cuenta de X**.
3. Se abre una ventana de X. Iniciá sesión y autorizá la app.
4. Volvés al panel con la cuenta ya cargada.
5. Hacé clic en **Test conexión** para verificar.

> [!WARNING]
> Errores reales y su causa:
> - **"Twitter error: access_denied"** → rechazaste la autorización en X. Volvé a intentar y aceptá.
> - **"Error de autenticación con Twitter. code=missing / state=mismatch"** → la ventana de autorización estuvo abierta más de 10 minutos y expiró el código temporal. Cerrá y empezá de nuevo.
> - **"HTTP 401 / 403"** al probar → la app de X no tiene habilitado **Read and Write**. Corregilo en *User authentication settings* de X Developer Portal y reconectá la cuenta.
> - **Token expirado** → la columna *Expiración token* de `/admin/twitter` muestra la fecha. La app pide el permiso `offline.access` para renovarlo; si igual expira, reconectá la cuenta.

---

## Paid label, edición de tuits y Owned Reads (CW-118)

Tres módulos extra, todos **apagados por defecto**. Activálos desde **Módulos → Redes sociales adicionales**:

| Módulo | Qué hace |
|---|---|
| Etiqueta de contenido pagado en X | Al consultar un tuit, detecta si fue promovido leyendo sus `promoted_metrics` (esas métricas solo existen para cuentas con inversión en ads). |
| Edición de tuits (menos de 1 h) | Editá el texto de un tuit dentro de la primera hora desde su publicación. El panel lee `created_at` y rechaza tuits más viejos antes de llamar a la API. |
| Lecturas propias (Owned Reads) en X | Resumen de impresiones de tus tuits recientes (hasta 25) con `non_public_metrics`: total, cantidad de tuits y detalle por tuit. |

> [!WARNING]
> La edición de tuits depende del plan de X: si tu cuenta o app no la tiene habilitada, la API responde con error y el panel lo muestra tal cual. Los promoted_metrics solo se devuelven para cuentas con campañas de ads activas.

---

## Artículos largos y comunidades (CW-121)

Un módulo más, **apagado por defecto** (`twitter_articles` en **Módulos → Redes sociales adicionales**):

| Función | Qué hace |
|---|---|
| `createTwitterArticleDraft()` | Crea un draft de Article (longform) en la API v2 de X (`POST /2/articles`) con título y contenido HTML. Devuelve el `article_id` y la URL del draft. |
| Publicación con aprobación (HITL) | `requestTwitterArticleApproval()` **no publica**: encola un ítem de revisión `pending` en la bandeja. Recién cuando una persona lo aprueba, `publishApprovedTwitterArticle()` llama a `POST /2/articles/:id/publish` y marca el ítem como procesado. |
| Posts de comunidad | `postToTwitterWithMedia()` acepta `community_id` y `share_with_followers` para publicar dentro de una comunidad de X. |

> [!WARNING]
> **Articles (longform) requiere X Premium**: es una función de suscripción y la valida X, no el panel; sin Premium la API rechaza la creación del draft. Los posts de comunidad exigen además ser **miembro de la comunidad destino**: si la cuenta no pertenece a la comunidad, X rechaza el tuit con error de permisos.

---

## ❌ Solución de problemas

> [!WARNING]
> Ojo con esto:
> - Sin **Read and write** la conexión funciona pero no puede publicar: es el error más común.
> - El scope `offline.access` es el que permite que el panel renueve el token solo; sin él vas a tener que reconectar cada poco.
> - El plan gratuito del portal de X tiene límites mensuales de publicación: si el panel devuelve errores de límite, el motivo está en tu plan de X, no en la configuración.
> - Si cambiás la Redirect URI en X, cambiala también en el panel (o en `.env` con `TWITTER_REDIRECT_URI`): tienen que coincidir exactamente.


| Error | Solución |
|---|---|
| "Forbidden" o "Unauthorized" | Verificá que el Access Token tenga permisos de escritura. |
| No publica | El tier gratuito de X API limita publicaciones. Considerá upgradear. |
| "Activalo desde Módulos → Redes" (paid label / edición / Owned Reads) | El módulo correspondiente está apagado. Activá el toggle desde **Módulos → Redes sociales adicionales**. |
| La edición de un tuit falla con 403 | Tu plan de X o la app no habilita la edición de tuits, o el tuit ya tiene más de 1 hora. Revisá los requisitos del plan en X Developer Portal. |
| "Solo se puede editar un tuit dentro de la primera hora" | Pasó la ventana de edición. Publicá una corrección como tuit nuevo. |
| El paid label siempre devuelve "no pagado" | Los `promoted_metrics` solo existen si la cuenta tiene inversión en ads de X; para tuits orgánicos el resultado correcto es `isPaid: false`. |
| Owned Reads devuelve impresiones 0 | Verificá que el token tenga acceso a `non_public_metrics` (métricas no públicas del propio usuario). |
| "Activalo desde Módulos → Redes" (artículos / community post) | El módulo `twitter_articles` está apagado. Activá "Artículos largos (longform) y posts de comunidad en X". |
| La creación del draft de Article falla con 403 | La cuenta no tiene X Premium (Articles es de suscripción). Verificá el plan de la cuenta. |
| El community post falla con 403 | La cuenta no es miembro de la comunidad `community_id`, o el token no tiene permiso de escritura. |
