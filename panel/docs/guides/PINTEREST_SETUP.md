---
title: Configurar Pinterest
description: Conexión de cuentas sociales
audience: user
tags: [guides, pinterest, configurar]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> Pinterest requiere una cuenta Business y una app de desarrollador. Con ella podés publicar pines y leer analytics.

# 📌 Configurar Pinterest

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de Pinterest Business.
- App en 👉 [developers.pinterest.com/apps](https://developers.pinterest.com/apps/).

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectar Pinterest** desde [Configurar → Asistentes guiados](/admin/wizards) y desplegá **"¿Cómo consigo estas credenciales?"**. El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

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

Agregá la redirect URI (reemplazá `{PANEL_URL}` por la URL pública de tu panel):
- `{PANEL_URL}/admin/pinterest/callback`

---

## Paso 3 — Obtener credenciales

Copiá:
- **App ID**
- **App Secret**

---

## Paso 4 — Cargar en el panel

1. Editá el archivo `.env` de tu instalación del panel y agregá:
   ```env
   PINTEREST_APP_ID=tu-app-id
   PINTEREST_APP_SECRET=tu-app-secret
   ```
   (Si tu panel no corre en `http://localhost:4322`, agregá también `PINTEREST_REDIRECT_URI=http://<tu-servidor>:4322/admin/pinterest/callback`.)
2. Reiniciá el servicio del panel.
3. Andá a `/admin/pinterest` y hacé clic en **Conectar Pinterest**.
4. Autorizá la cuenta en Pinterest.
5. En la lista, hacé clic en **Test conexión**.

> [!WARNING]
> Errores reales y su causa:
> - **"Pinterest credentials no configuradas"** → faltan `PINTEREST_APP_ID`/`PINTEREST_APP_SECRET` en `.env`, o no reiniciaste el servicio.
> - **"Invalid redirect_uri"** → la URI en la app de Pinterest debe coincidir exactamente (mismo protocolo, host y puerto) con la que usa el panel.

---

## 📈 Ideas de contenido con Trends API (CW-115)

El módulo **"Ideas de contenido con Trends API"** (Módulos → Redes, apagado por defecto) habilita un botón **Tendencias** en el detalle de cada cuenta de Pinterest (`/admin/pinterest/:id/trends`).

1. Activá el módulo desde **Módulos → Redes**.
2. Abrí el detalle de la cuenta y hacé clic en **Tendencias**.
3. El panel consulta la Trends API v5 (`/trends/keywords/{region}/top/{trend_type}`) y lista los keywords en crecimiento con su porcentaje de crecimiento de búsquedas a 7, 30 y 90 días, para inspirar borradores y pines.

> [!TIP]
> Podés cambiar la región y el tipo de tendencia por query: `/admin/pinterest/:id/trends?region=AR&trend_type=top` (`growing` es el valor por defecto).

> [!WARNING]
> La Trends API puede requerir acceso a una cuenta de anuncios (ads) y scopes adicionales. Si devuelve **403 "Ads account access required"**, revisá los permisos de la app en Pinterest Developers y vinculá una cuenta de anuncios.

---

## 🛍️ Catálogos de productos (CW-123)

El módulo **"Catálogos de productos (Shopping) en Pinterest"** (Módulos → Redes, apagado por defecto) expone dos funciones para operar tus feeds de catálogo:

1. **`getPinterestCatalogFeeds(cuenta)`** → `GET /v5/catalogs/feeds`: lista los feeds de catálogo de la cuenta de anuncios con id, nombre, formato (TSV/CSV/XML), estado y configuración regional (país, moneda, idioma).
2. **`getPinterestCatalogFeedStatus(cuenta, feedId)`** → `GET /v5/catalogs/feeds/{id}/status`: estado del último procesamiento del feed (finished/processing/failed), hora de la última importación y cantidad de errores y advertencias, para detectar catálogos rotos antes de que afecten los pines de producto.

> [!WARNING]
> La Catalogs API exige una **cuenta de anuncios con un catálogo vinculado** y los scopes de catálogo. Sin eso vas a ver 403 o una lista vacía. Es de solo lectura: el panel no crea ni modifica feeds (eso se hace en Pinterest Business o mediante partners de feed management).

---

## ❌ Solución de problemas

> [!WARNING]
> Ojo con esto:
> - Las funciones de anuncios (Trends API, catálogos de producto) exigen una **cuenta de anuncios** vinculada con acceso a esos datos: sin ella vas a ver errores 403 aunque el login funcione.
> - Pinterest devuelve un **refresh token** para renovar el access token: aceptá ese permiso cuando el panel lo pida para no tener que reconectar cada poco.
> - Los scopes que usa el panel son `pins:read`, `pins:write`, `boards:read` y `boards:write` (según lo que vayas a hacer).


| Error | Solución |
|---|---|
| "Invalid redirect_uri" | Verificá que la URI coincida exactamente con la configurada en Pinterest. |
| No lee analytics | Revisá que los scopes incluyan permisos de lectura. |
| "Activalo desde Módulos → Redes" en Tendencias | El módulo CW-115 viene apagado por defecto; activalo desde Módulos → Redes. |
| 403 "Ads account access required" en Tendencias | La Trends API v5 exige acceso a cuenta de anuncios: vinculá una cuenta ads en Pinterest Developers y revisá los scopes de la app. |
| "Activalo desde Módulos → Redes" en Catálogos | El módulo `pinterest_catalogs` (CW-123) viene apagado por defecto; activalo desde Módulos → Redes. |
| 403 o lista vacía en Catálogos | La Catalogs API exige cuenta de anuncios con catálogo vinculado y scopes de catálogo: revisá los permisos de la app en Pinterest Developers. |
