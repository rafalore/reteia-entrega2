---
title: Configurar Facebook Pages
description: Conexión de cuentas sociales
audience: user
tags: [guides, facebook, configurar, pages]
last_verified: 2026-11-12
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

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectar Facebook** desde [Configurar → Asistentes guiados](/admin/wizards) y desplegá **"¿Cómo consigo estas credenciales?"**. El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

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
2. En **Valid OAuth Redirect URIs**, agregá:
   - `{PANEL_URL}/admin/facebook/callback` (reemplazá `{PANEL_URL}` por la URL pública de tu panel)
3. Guardá.

---

## Paso 4 — Obtener credenciales

1. Andá a **Settings > Basic**.
2. Copiá:
   - **App ID**
   - **App Secret**

---

## Paso 5 — Cargar credenciales y conectar

1. Editá el archivo `.env` de tu instalación del panel y agregá:
   ```env
   FACEBOOK_APP_ID=tu-app-id
   FACEBOOK_APP_SECRET=tu-app-secret
   ```
   (Si tu panel no corre en `http://localhost:4322`, agregá también `FACEBOOK_REDIRECT_URI=http://<tu-servidor>:4322/admin/facebook/callback`.)
2. Reiniciá el servicio del panel.
3. Andá a `/admin/facebook` y hacé clic en **Conectar página de Facebook**.
4. Autorizá en Facebook. El panel importa automáticamente todas las páginas donde sos administrador.
5. En cada cuenta, hacé clic en **Test conexión**.

> [!WARNING]
> Errores reales y su causa:
> - **"Facebook app credentials no configuradas"** → faltan `FACEBOOK_APP_ID`/`FACEBOOK_APP_SECRET` en `.env`, o no reiniciaste el servicio después de agregarlas.
> - **"Error de autenticación con Facebook"** → la ventana de autorización estuvo abierta más de 10 minutos o no volviste por el mismo navegador. Empezá de nuevo.
> - **"Facebook (sin páginas)"** → tu usuario de Facebook no administra ninguna página. Creá una página o pedile acceso de administrador.
> - La app usa por defecto los permisos `pages_manage_posts`, `pages_read_engagement` y `pages_show_list`. Si Meta los rechaza, revisá que la app tenga los productos **Facebook Login** y **Pages** agregados.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Invalid redirect URI" | Verificá que la URI coincida exactamente con la de Facebook Login Settings. |
| No puede publicar | Para producción, la app puede necesitar revisión de Meta. |

> [!WARNING]
> Ojo con esto:
> - Crear apps en Meta exige una **cuenta de Meta (Business)**: si el portal te pide crear una, seguí el asistente; es gratuito.
> - La app arranca en **modo desarrollo**: solo funciona para admins de la app. Para producción, pasala a **modo Live** desde el selector de arriba a la derecha.
> - Los permisos de página (`pages_manage_posts`, `pages_read_engagement`, `pages_show_list`) solo funcionan sin app review para cuentas administradoras de la app; para cualquier otro usuario Meta exige la **revisión de la app**.
> - El App Secret es la contraseña de tu app: no lo pegues en chats ni capturas.
