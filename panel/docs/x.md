---
title: Configurar X / Twitter
description: Conexión de cuentas sociales
audience: public
tags: [configurar, twitter]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> X/Twitter requiere una app en su portal de desarrollador. El acceso gratuito tiene limitaciones; para publicar frecuentemente puede ser necesario un plan de pago.

# 🐦 Configurar X / Twitter

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de X.
- Proyecto y app en 👉 [developer.twitter.com](https://developer.twitter.com/en/portal/dashboard).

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
5. Agregá la callback URL (reemplazá `<TU_PANEL_URL>` por la URL pública de tu panel):
   - `https://<TU_PANEL_URL>/admin/twitter/callback`
6. Guardá.

---

## Paso 3 — Obtener keys

1. Andá a **Keys and tokens**.
2. Copiá:
   - **API Key**
   - **API Secret Key**
   - **Access Token**
   - **Access Token Secret**

> [!WARNING]
> Guardá estos valores en un lugar seguro. No los compartas.

---

## Paso 4 — Cargar en el panel

1. Andá a `/admin/community`.
2. Hacé clic en **🐦 Conectar X/Twitter**.
3. Pegá los 4 valores.
4. Hacé clic en **💾 Guardar** y luego **🧪 Probar**.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Forbidden" o "Unauthorized" | Verificá que el Access Token tenga permisos de escritura. |
| No publica | El tier gratuito de X API limita publicaciones. Considerá upgradear. |
