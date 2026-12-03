---
title: Configurar Instagram Business
description: Conexión de cuentas sociales
audience: user
tags: [guides, instagram, configurar, business]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> Instagram Business requiere una cuenta profesional vinculada a una página de Facebook. Se configura desde la plataforma de Meta.

# 📷 Configurar Instagram Business

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de Instagram convertida a **Business**.
- Página de Facebook vinculada.
- App de Meta con **Instagram Graph API**.

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectar Instagram** desde [Configurar → Asistentes guiados](/admin/wizards) y desplegá **"¿Cómo consigo estas credenciales?"**. El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

---

## Paso 1 — Convertir Instagram a Business

1. En la app de Instagram, andá a **Configuración > Cuenta**.
2. Tocá **Cambiar a cuenta profesional**.
3. Seleccioná **Empresa**.
4. Vinculá una página de Facebook.

> [!TIP]
> Guía oficial: [help.instagram.com](https://help.instagram.com/502981923235522)

---

## Paso 2 — App de Meta

1. Andá a 👉 [developers.facebook.com/apps](https://developers.facebook.com/apps/).
2. Usá una app existente o creá una nueva.
3. Agregá el producto **Instagram Graph API**.

---

## Paso 3 — Configurar OAuth

1. En **Facebook Login > Settings**, agregá:
   - `{PANEL_URL}/admin/instagram/callback` (reemplazá `{PANEL_URL}` por la URL pública de tu panel)
2. Copiá **App ID** y **App Secret**.

---

## Paso 4 — Cargar credenciales y conectar

1. Editá el archivo `.env` de tu instalación del panel (son las mismas credenciales de Facebook):
   ```env
   FACEBOOK_APP_ID=tu-app-id
   FACEBOOK_APP_SECRET=tu-app-secret
   ```
2. Reiniciá el servicio del panel.
3. Andá a `/admin/instagram` y hacé clic en **Conectar Instagram**.
4. Autorizá en Facebook. El panel lista las cuentas business vinculadas a tus páginas.
5. En cada cuenta, hacé clic en **Test conexión**.

> [!WARNING]
> Errores reales y su causa:
> - **"Instagram/Facebook app credentials no configuradas"** → faltan `FACEBOOK_APP_ID`/`FACEBOOK_APP_SECRET` en `.env`, o no reiniciaste el servicio. Instagram usa las mismas credenciales que Facebook.
> - **No aparece ninguna cuenta business** → la cuenta de Instagram no es Business/Profesional o no está vinculada a una página de Facebook que administres.
> - **No puede publicar en producción** → Meta exige *app review* para publicar con cuentas que no sean administradoras de la app. El panel lo advierte en la propia pantalla de conexión.

---

## Alt text de accesibilidad (CW-113)

Con el módulo **Alt text en Instagram** activo (`instagram_alt_text`, en Módulos → Redes, OFF por defecto), el panel agrega el texto alternativo del borrador a las fotos publicadas:

1. Cargá el campo `alt_text` (o `image_alt`) en el borrador.
2. Al publicar, el panel lo envía como parámetro `alt_text` del container (máx. 500 caracteres).
3. Con el módulo apagado (default), el comportamiento es el histórico: la foto se publica sin alt_text.

> [!TIP]
> El alt_text mejora la accesibilidad (lectores de pantalla) y el SEO interno de Instagram. En videos REELS no aplica y el panel lo omite con un aviso en el log.

---

## Videos REELS y subida resumible (CW-113)

Con el módulo **Video resumible en Instagram** activo (`instagram_resumable_video`, en Módulos → Redes, OFF por defecto), los videos se publican como **REELS** por la Instagram Graph API:

1. **Por URL pública**: si el video tiene `video_url` accesible, el panel crea un container `media_type=REELS&video_url=...`.
2. **Desde archivo local**: si el video existe como archivo en `public/` del sitio, el panel usa la **Resumable Upload API**: crea el container con `upload_type=resumable`, sube el archivo en chunks de 8 MB (headers `Authorization: OAuth`, `Content-Range`, `file_offset`) y publica.
3. En ambos casos el panel espera el procesamiento (`status_code: FINISHED`, hasta 10 reintentos de 1 s) y publica con `media_publish`.

> [!WARNING]
> - Con el módulo apagado (default), un `video_url` se ignora como antes y la publicación pide una imagen: el comportamiento histórico queda intacto.
> - Requisitos: cuenta profesional, scope `instagram_content_publish` y formatos de video soportados por REELS.
> - La URL del video por el método 1 debe ser pública y accesible para los servidores de Meta.

---

## Login de Instagram (CW-124)

El módulo **"Login de Instagram"** (`instagram_login`, en Módulos → Redes, OFF por defecto) ofrece un flujo alternativo a Facebook Login: la **Instagram API with Instagram Login**, que autoriza directamente en Instagram sin depender de la página de Facebook vinculada.

1. **App y credenciales propias**: en Meta Developers habilitá Instagram Login en tu app y usá credenciales separadas del flujo clásico:
   ```env
   INSTAGRAM_LOGIN_APP_ID=tu-app-id
   INSTAGRAM_LOGIN_APP_SECRET=tu-app-secret
   # opcionales:
   # INSTAGRAM_LOGIN_REDIRECT_URI=http://<tu-servidor>:4322/admin/instagram/login-callback
   # INSTAGRAM_LOGIN_SCOPE=instagram_business_basic,instagram_business_content_publish
   ```
2. **Autorizar**: `getInstagramLoginAuthUrl()` arma la URL de `instagram.com/oauth/authorize` con los scopes `instagram_business_*`.
3. **Tokens**: `exchangeInstagramLoginCode()` cambia el código por un token corto (~1 h) en `api.instagram.com/oauth/access_token`; `exchangeInstagramLoginLongLivedToken()` lo cambia por uno de larga duración (~60 días) en `graph.instagram.com` con `grant_type=ig_exchange_token`.
4. **Detección por cuenta**: `detectInstagramAuthFlow()` lee el campo `auth_flow` de la cuenta (`instagram_login` vs `facebook_login`) y sugiere la migración cuando la cuenta todavía usa Facebook Login.

> [!WARNING]
> - La cuenta sigue siendo **profesional**; el Graph API clásico (Facebook Login) requiere además que esté vinculada a una página de Facebook administrada por la app.
> - Los dos flujos conviven: activar `instagram_login` no desactiva el flujo clásico ni rompe cuentas ya conectadas.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| No aparece la cuenta | Verificá que la cuenta sea Business y esté vinculada a una página de Facebook. |
| No publica | La app puede necesitar revisión de Meta para usuarios públicos. |
| "Instagram no devolvió upload_url para la subida resumible" | La respuesta del init resumible no trajo `upload_url` ni header `uri`; reintentá o verificá permisos de la app. |
| "Instagram no terminó de procesar el media a tiempo" | Meta tardó más de ~10 s en procesar el container; el video suele estar muy pesado o en formato no óptimo. Reintentá más tarde. |
| "Error procesando el media en Instagram" | El container quedó en `status_code: ERROR`; revisá formato/peso del media y los logs del panel. |
| El video no se publica como REEL | Activá el módulo **Video resumible en Instagram** en Módulos → Redes; sin él el panel sigue pidiendo una imagen. |
| "Activalo desde Módulos → Redes" en Login de Instagram | El módulo `instagram_login` (CW-124) viene apagado por defecto; activalo desde Módulos → Redes. |
| "Instagram Login app credentials no configuradas" | Faltan `INSTAGRAM_LOGIN_APP_ID`/`INSTAGRAM_LOGIN_APP_SECRET` en `.env`, o no reiniciaste el servicio. |
