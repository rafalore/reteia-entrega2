---
title: Configurar Facebook Pages
description: Conexión de cuentas sociales
audience: public
tags: [facebook, configurar, pages]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> Facebook e Instagram usan la plataforma de desarrollador de Meta. Necesitás una página de Facebook vinculada a una cuenta de Instagram Business.

# 📘 Configurar Facebook Pages

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de Facebook.
- Página de Facebook de la empresa.
- App en 👉 [developers.facebook.com/apps](https://developers.facebook.com/apps/).

---

## Paso 1 — Crear app de Meta

1. Andá a 👉 [developers.facebook.com/apps](https://developers.facebook.com/apps/).
2. Hacé clic en **Create App**.
3. Seleccioná el tipo **Business**.
4. Ingresá el nombre de la app.

> [!TIP]
> Documentación oficial: [developers.facebook.com/docs/apps](https://developers.facebook.com/docs/apps)

---

## Paso 2 — Agregar productos

Agregá estos productos a la app:
- **Facebook Login**
- **Pages**

---

## Paso 3 — Configurar OAuth

1. Andá a **Facebook Login > Settings**.
2. En **Valid OAuth Redirect URIs**, agregá (reemplazá `<TU_PANEL_URL>` por la URL pública de tu panel):
   - `https://<TU_PANEL_URL>/admin/facebook/callback`
3. Guardá.

---

## Paso 4 — Obtener credenciales

1. Andá a **Settings > Basic**.
2. Copiá:
   - **App ID**
   - **App Secret**

---

## Paso 5 — Cargar en el panel

1. Andá a `/admin/community`.
2. Hacé clic en **📘 Conectar Facebook**.
3. Pegá App ID y App Secret.
4. Autorizá la app y seleccioná la página.
5. Hacé clic en **🧪 Probar**.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Invalid redirect URI" | Verificá que la URI coincida exactamente con la de Facebook Login Settings. |
| No puede publicar | Para producción, la app puede necesitar revisión de Meta. |
