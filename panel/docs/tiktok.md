---
title: Configurar TikTok
description: Conexión de cuentas sociales
audience: public
tags: [tiktok, configurar]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> TikTok requiere una cuenta Business y una app de desarrollador. Publicar puede requerir verificación business.

# 🎵 Configurar TikTok

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de TikTok Business.
- App en 👉 [developers.tiktok.com](https://developers.tiktok.com/).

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

Agregá la redirect URI (reemplazá `<TU_PANEL_URL>` por la URL pública de tu panel):
- `https://<TU_PANEL_URL>/admin/tiktok/callback`

---

## Paso 3 — Obtener credenciales

Copiá:
- **Client Key**
- **Client Secret**

---

## Paso 4 — Cargar en el panel

1. Andá a `/admin/community`.
2. Hacé clic en **🎵 Conectar TikTok**.
3. Pegá las credenciales.
4. Autorizá la cuenta.
5. Hacé clic en **🧪 Probar**.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "App not approved" | La app de TikTok puede necesitar aprobación para publicar. |
| "Invalid redirect_uri" | Verificá que la URI coincida exactamente. |
