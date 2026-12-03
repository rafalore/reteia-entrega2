---
title: Guía De Conexión De Redes Sociales
description: Esta guía describe paso a paso cómo conectar cada red social al panel para poder publicar, recibir inbox y medir performance desde un solo lugar.
audience: internal
tags: [redes, sociales, guia, conexion]
last_verified: 2026-09-04
status: draft
---
# Guía de conexión de redes sociales

Esta guía describe paso a paso cómo conectar cada red social al panel para poder publicar, recibir inbox y medir performance desde un solo lugar.

## Conceptos comunes

- **Redirect URI / Callback:** URL a la que la red social redirige después del OAuth. Siempre debe coincidir exactamente con lo configurado en la app del proveedor.
- **Scope:** permisos que solicita la app. El panel ya envía los scopes por defecto; si los cambiás, asegurate de incluir los mínimos indicados.
- **Cuenta de servicio / app:** en todas las redes se recomienda crear una app de desarrollador dedicada en lugar de reutilizar apps personales.

## LinkedIn

### LinkedIn personal

1. Ir a [LinkedIn Developers](https://developer.linkedin.com/) y crear una app.
2. En **Auth** agregar el redirect URI:
   ```
   https://<TU_PANEL_URL>/admin/linkedin/callback
   ```
3. Solicitar los productos **Share on LinkedIn** y **Sign In with LinkedIn**.
4. Scopes mínimos:
   - `openid`
   - `profile`
   - `w_member_social`
5. Copiar `Client ID` y `Client Secret` en `.env`:
   ```env
   LINKEDIN_CLIENT_ID=tu_client_id
   LINKEDIN_CLIENT_SECRET=tu_secret
   LINKEDIN_REDIRECT_URI=https://<TU_PANEL_URL>/admin/linkedin/callback
   ```
6. En el panel ir a `/admin/accounts` y clickear **Conectar LinkedIn personal**.

### LinkedIn página empresa

1. Crear o usar una app de LinkedIn (puede ser la misma de personal).
2. El usuario que conecta debe ser administrador de la página en LinkedIn.
3. Solicitar el producto **Share on LinkedIn** con permiso de organización.
4. Scopes mínimos:
   - `w_organization_social`
   - `r_organization_social`
5. Redirect URI:
   ```
   https://<TU_PANEL_URL>/admin/linkedin/page-callback
   ```
6. Guardar en `.env`:
   ```env
   LINKEDIN_PAGE_CLIENT_ID=tu_client_id
   LINKEDIN_PAGE_CLIENT_SECRET=tu_secret
   LINKEDIN_PAGE_REDIRECT_URI=https://<TU_PANEL_URL>/admin/linkedin/page-callback
   ```
7. Durante la conexión el panel pedirá seleccionar la organización/página.

### LinkedIn Community Management API (analytics)

1. En la misma app de LinkedIn solicitar el producto **Community Management API**.
2. Scopes mínimos:
   - `r_organization_social`
   - `w_organization_social`
3. Redirect URI:
   ```
   https://<TU_PANEL_URL>/admin/linkedin/community-callback
   ```
4. Variables de entorno:
   ```env
   LINKEDIN_COMMUNITY_CLIENT_ID=tu_client_id
   LINKEDIN_COMMUNITY_CLIENT_SECRET=tu_secret
   LINKEDIN_COMMUNITY_REDIRECT_URI=https://<TU_PANEL_URL>/admin/linkedin/community-callback
   ```

## X / Twitter

1. Ir a [Twitter Developer Portal](https://developer.twitter.com/en/portal/dashboard) y crear un proyecto + app.
2. Habilitar **User authentication settings** con OAuth 2.0.
3. Tipo de app: **Web App**.
4. Redirect URI:
   ```
   https://<TU_PANEL_URL>/admin/twitter/callback
   ```
5. Scopes mínimos:
   - `tweet.read`
   - `tweet.write`
   - `users.read`
   - `offline.access`
6. Copiar `Client ID` y `Client Secret` en `.env`:
   ```env
   TWITTER_CLIENT_ID=tu_client_id
   TWITTER_CLIENT_SECRET=tu_secret
   TWITTER_REDIRECT_URI=https://<TU_PANEL_URL>/admin/twitter/callback
   ```
7. Conectar desde `/admin/accounts` → **X / Twitter**.

## Facebook Page

1. Ir a [Meta for Developers](https://developers.facebook.com/) y crear una app tipo **Business**.
2. Agregar el producto **Facebook Login**.
3. Configurar Valid OAuth Redirect URIs:
   ```
   https://<TU_PANEL_URL>/admin/facebook/callback
   ```
4. Scopes por defecto del panel:
   ```
   pages_manage_posts,pages_read_engagement,pages_show_list,instagram_basic,instagram_content_publish
   ```
5. Guardar en `.env`:
   ```env
   FACEBOOK_APP_ID=tu_app_id
   FACEBOOK_APP_SECRET=tu_app_secret
   FACEBOOK_REDIRECT_URI=https://<TU_PANEL_URL>/admin/facebook/callback
   ```
6. Conectar desde `/admin/accounts`. El usuario debe ser administrador de la página.

## Instagram

1. Requiere una cuenta de Instagram Business vinculada a una página de Facebook.
2. En la misma app de Meta habilitar **Instagram Basic Display** y **Instagram Graph API**.
3. Redirect URI:
   ```
   https://<TU_PANEL_URL>/admin/instagram/callback
   ```
4. Scopes mínimos:
   - `instagram_basic`
   - `instagram_content_publish`
   - `pages_show_list`
5. Variables de entorno:
   ```env
   INSTAGRAM_APP_ID=tu_app_id
   INSTAGRAM_APP_SECRET=tu_app_secret
   INSTAGRAM_REDIRECT_URI=https://<TU_PANEL_URL>/admin/instagram/callback
   ```
6. Conectar desde `/admin/accounts` → **Instagram**.

## Bluesky

1. No requiere OAuth ni app de desarrollador.
2. Ir a `/admin/accounts` → **Bluesky**.
3. Ingresar:
   - **Handle:** tu usuario (ej. `empresa.bsky.social`).
   - **App Password:** generar desde la configuración de Bluesky → **App passwords**.
   - **Service:** `https://bsky.social` (por defecto; cambiar si usás un PDS propio).
4. El panel almacena el app password encriptado.

## TikTok

1. Ir a [TikTok for Developers](https://developers.tiktok.com/) y crear una app.
2. En **Products → Login Kit** configurar redirect URI:
   ```
   https://<TU_PANEL_URL>/admin/tiktok/callback
   ```
3. Scopes por defecto:
   ```
   user.info.basic,video.list,video.publish
   ```
4. Variables de entorno:
   ```env
   TIKTOK_CLIENT_KEY=tu_client_key
   TIKTOK_CLIENT_SECRET=tu_client_secret
   TIKTOK_REDIRECT_URI=https://<TU_PANEL_URL>/admin/tiktok/callback
   ```
5. Conectar desde `/admin/accounts`.

## Pinterest

1. Ir a [Pinterest Developers](https://developers.pinterest.com/) y crear una app.
2. Configurar redirect URI:
   ```
   https://<TU_PANEL_URL>/admin/pinterest/callback
   ```
3. Scopes por defecto:
   ```
   pins:read,pins:write,boards:read,boards:write
   ```
4. Variables de entorno:
   ```env
   PINTEREST_APP_ID=tu_app_id
   PINTEREST_APP_SECRET=tu_app_secret
   PINTEREST_REDIRECT_URI=https://<TU_PANEL_URL>/admin/pinterest/callback
   ```
5. Conectar desde `/admin/accounts`.

## Redirect URLs resumen

| Red | Callback |
|-----|----------|
| LinkedIn personal | `/admin/linkedin/callback` |
| LinkedIn página | `/admin/linkedin/page-callback` |
| LinkedIn Community | `/admin/linkedin/community-callback` |
| X / Twitter | `/admin/twitter/callback` |
| Facebook Page | `/admin/facebook/callback` |
| Instagram | `/admin/instagram/callback` |
| Bluesky | sin OAuth |
| TikTok | `/admin/tiktok/callback` |
| Pinterest | `/admin/pinterest/callback` |

## Troubleshooting común

| Síntoma | Causa probable | Solución |
|---------|----------------|----------|
| `redirect_uri mismatch` | La URL no coincide exactamente. | Revisar protocolo (`https` vs `http`), puerto y path. |
| `unauthorized_scope` | El producto no está aprobado. | Solicitar el producto correspondiente en la consola del desarrollador. |
| LinkedIn no publica en página | Falta `w_organization_social` o el usuario no es admin. | Verificar scopes y permisos de administrador de página. |
| Instagram no publica | Cuenta no es Business o no está vinculada a página de Facebook. | Convertir a Business y vincular desde Meta Business Suite. |
| TikTok no publica video | Falta verificación comercial o scope. | Verificar en TikTok Developers que la app tenga permisos de publicación. |
| Token expirado | La red social revocó el token. | Reconectar la cuenta desde `/admin/accounts`. |
| Botón de conectar no hace nada | `PANEL_URL` no coincide con la URL pública. | Ajustar `.env` y reiniciar el servidor. |
