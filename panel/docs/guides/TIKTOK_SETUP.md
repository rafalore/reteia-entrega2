---
title: Configurar TikTok
description: Conexión de cuentas sociales
audience: user
tags: [guides, tiktok, configurar]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> TikTok requiere una cuenta Business y una app de desarrollador. Publicar puede requerir verificación business.

# 🎵 Configurar TikTok

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de TikTok Business.
- App en 👉 [developers.tiktok.com](https://developers.tiktok.com/).

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectar TikTok** desde [Configurar → Asistentes guiados](/admin/wizards) y desplegá **"¿Cómo consigo estas credenciales?"**. El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

---

## Paso 1 — Crear app de TikTok

1. Andá a 👉 [developers.tiktok.com](https://developers.tiktok.com/).
2. Iniciá sesión con tu cuenta business.
3. Hacé clic en **Create app**.
4. Seleccioná los scopes necesarios:
   - `user.info.basic`
   - `video.list`
   - `video.publish`

---

## Paso 2 — Configurar redirección

Agregá la redirect URI (reemplazá `{PANEL_URL}` por la URL pública de tu panel):
- `{PANEL_URL}/admin/tiktok/callback`

---

## Paso 3 — Obtener credenciales

Copiá:
- **Client Key**
- **Client Secret**

---

## Paso 4 — Cargar en el panel

1. Editá el archivo `.env` de tu instalación del panel y agregá:
   ```env
   TIKTOK_CLIENT_KEY=tu-client-key
   TIKTOK_CLIENT_SECRET=tu-client-secret
   ```
   (Si tu panel no corre en `http://localhost:4322`, agregá también `TIKTOK_REDIRECT_URI=http://<tu-servidor>:4322/admin/tiktok/callback`.)
2. Reiniciá el servicio del panel.
3. Andá a `/admin/tiktok` y hacé clic en **Conectar TikTok**.
4. Autorizá la cuenta en TikTok.
5. En la lista, hacé clic en **Test conexión**.

> [!WARNING]
> Errores reales y su causa:
> - **"TikTok credentials no configuradas"** → faltan `TIKTOK_CLIENT_KEY`/`TIKTOK_CLIENT_SECRET` en `.env`, o no reiniciaste el servicio.
> - **"Error de autenticación con TikTok"** → la ventana de autorización expiró (más de 10 minutos) o cambiaste de navegador. Empezá de nuevo.
> - **"Publicación de video a TikTok requiere aprobación de la app (scope video.publish)"** → TikTok no aprobó tu app para publicar. La creaste con los scopes, pero el permiso `video.publish` hay que solicitarlo y aprobarlo en TikTok for Developers antes de poder subir videos.

---

## Content Posting API v2 (CW-111)

La publicación usa la **Content Posting API v2**:

- **Videos**: `POST /post/publish/video/init/` con `DIRECT_POST` (default). El `post_info` (título, privacidad) viaja en el init y el video queda publicado al terminar la subida, sin llamada extra. Soporta dos orígenes:
  - `PULL_FROM_URL`: el video ya está en una URL pública (CDN).
  - `FILE_UPLOAD`: el panel sube el binario al `upload_url` pre-firmado (PUT con `Content-Range`).
- **Fotos (PHOTO_MODE)**: `POST /post/publish/content/init/` con `post_mode: 'PHOTO_MODE'` y las URLs públicas en `source_info.photo_images`. En el borrador, el campo `tiktok_photos` es un array de URLs públicas; si no está, el panel usa la imagen principal (`hero_image`) como URL pública.
- **Estado del post**: `POST /post/publish/status/fetch/` recibe hasta 20 `publish_id` y devuelve el estado de cada uno (`PUBLISH_COMPLETE`, `FAILED`, etc.). La **programación horaria** la maneja la cola del panel: TikTok no programa, el panel publica cuando corresponde y el `publish_id` queda disponible para tracking.
- **Requisito**: scope `video.publish` con app aprobada en TikTok for Developers.

---

## Borrador a bandeja de revisión (módulo `tiktok_draft_inbox`)

Cuando un borrador de TikTok no se puede publicar (falta el video, la app no está aprobada u otro error), el panel puede dejarlo automáticamente en la **bandeja de revisión** (`/admin/inbox`) como ítem `review` pendiente, para publicarlo a mano después.

- Viene **apagado por defecto**: activalo en **Módulos → Redes → "Borrador a bandeja de TikTok"** si querés esa cola por defecto.
- Con el módulo activo, el error de publicación indica `→ El borrador quedó en la bandeja de revisión (item #N)`.

---

## ❌ Solución de problemas

> [!WARNING]
> Ojo con esto:
> - La URL de callback debe coincidir **exactamente** (protocolo, dominio y barra final incluidos) con la registrada en la app de TikTok.
> - Los errores de scope al publicar (`video.publish`) significan que la app todavía no pasó el **app review**: el login funciona, la publicación no.
> - TikTok Shop usa credenciales distintas (app_key/app_secret de Partner), no estas: no las mezcles.

| Error | Solución |
|---|---|
| "App not approved" | La app de TikTok puede necesitar aprobación para publicar. |
| "Invalid redirect_uri" | Verificá que la URI coincida exactamente. |
| "Publicación de fotos/video a TikTok requiere aprobación de la app" | El scope `video.publish` no está aprobado todavía: completá el app review en TikTok for Developers. |
| "TikTok no permite publicar texto sin video" | Adjuntá un video, una URL pública de video o fotos (`tiktok_photos`). |
| "TikTok no devolvió publish_id" | Reintentá la publicación; si persiste, revisá el estado de la API en TikTok for Developers. |
