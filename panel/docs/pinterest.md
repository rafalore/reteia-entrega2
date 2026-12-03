---
title: Configurar Pinterest
description: Conexión de cuentas sociales
audience: public
tags: [pinterest, configurar]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> Pinterest requiere una cuenta Business y una app de desarrollador. Con ella podés publicar pines y leer analytics.

# 📌 Configurar Pinterest

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de Pinterest Business.
- App en 👉 [developers.pinterest.com/apps](https://developers.pinterest.com/apps/).

---

## Paso 1 — Crear app de Pinterest

1. Andá a 👉 [developers.pinterest.com/apps](https://developers.pinterest.com/apps/).
2. Iniciá sesión con tu cuenta business.
3. Hacé clic en **Create app**.
4. Vinculala a una cuenta de Pinterest Business.

> [!TIP]
> Documentación oficial: [developers.pinterest.com/docs/getting-started](https://developers.pinterest.com/docs/getting-started/)

---

## Paso 2 — Configurar redirección

Agregá la redirect URI (reemplazá `<TU_PANEL_URL>` por la URL pública de tu panel):
- `https://<TU_PANEL_URL>/admin/pinterest/callback`

---

## Paso 3 — Obtener credenciales

Copiá:
- **App ID**
- **App Secret**

---

## Paso 4 — Cargar en el panel

1. Andá a `/admin/community`.
2. Hacé clic en **📌 Conectar Pinterest**.
3. Pegá las credenciales.
4. Autorizá la cuenta.
5. Hacé clic en **🧪 Probar**.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Invalid redirect_uri" | Verificá que la URI coincida exactamente con la configurada en Pinterest. |
| No lee analytics | Revisá que los scopes incluyan permisos de lectura. |
