---
title: Configurar Instagram Business
description: Conexión de cuentas sociales
audience: public
tags: [instagram, configurar, business]
last_verified: 2026-10-21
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

1. En **Facebook Login > Settings**, agregá (reemplazá `<TU_PANEL_URL>` por la URL pública de tu panel):
   - `https://<TU_PANEL_URL>/admin/instagram/callback`
2. Copiá **App ID** y **App Secret**.

---

## Paso 4 — Cargar en el panel

1. Andá a `/admin/community`.
2. Hacé clic en **📷 Conectar Instagram**.
3. Pegá las credenciales.
4. Autorizá y seleccioná la cuenta business.
5. Hacé clic en **🧪 Probar**.

---

## 📊 Insights de audiencia

En el detalle de cada cuenta conectada (`/admin/instagram/<id>`) hay una card **Audiencia** con los datos que Instagram comparte sobre tus seguidores:

- **Datos actualizados**: fecha y hora de la última consulta a Instagram.
- **Mejores horarios para publicar**: los 3 momentos de la semana con más seguidores en línea (hora local de la cuenta), según el métrico `online_followers` de la Instagram Graph API.
- **Segmentos de audiencia (edad/género)**: los 5 rangos más frecuentes según `follower_demographics`.

Si la cuenta todavía no tiene datos, la card lo avisa y muestra el botón **Actualizar insights de audiencia**: un formulario que dispara `POST /admin/instagram/<id>/insights/refresh` (requiere el permiso `accounts.manage`). El panel consulta la Graph API con el token de la cuenta y guarda el resultado localmente (en la metadata de la cuenta), así la card, el módulo de mejor horario y el estudio de contenido leen datos locales en vez de golpear la API en cada request.

> [!NOTE]
> Los insights de audiencia requieren permisos de la Graph API sobre la cuenta y pueden no devolver desglose si la cuenta está bajo los umbrales de Meta. Si Instagram devuelve la consulta sin desglose usable (ni horarios ni segmentos), la card lo indica: esperá y probá actualizar más tarde. Si la actualización falla, el mensaje de error te dice qué pasó y los datos anteriores (si los hay) se conservan.

> [!IMPORTANT]
> El desglose por país existe en la API pero el panel lo omite a propósito: la regla de producto es **cero georreferencia** en toda la interfaz.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| No aparece la cuenta | Verificá que la cuenta sea Business y esté vinculada a una página de Facebook. |
| No publica | La app puede necesitar revisión de Meta para usuarios públicos. |
