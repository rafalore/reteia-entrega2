---
title: Configurar Threads
description: Conexión de cuentas sociales
audience: user
tags: [guides, threads, configurar]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> Threads se conecta a través de una app de Meta Developers. Permite publicar posts de texto, imágenes y video, y leer métricas básicas.

# 🧵 Configurar Threads

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de Threads asociada a una cuenta de Instagram (requerido por la API).
- App en 👉 [developers.facebook.com/apps](https://developers.facebook.com/apps/).

---

## Paso 1 — Crear app de Meta para Threads

1. Andá a 👉 [developers.facebook.com/apps](https://developers.facebook.com/apps/).
2. Hacé clic en **Crear app** → seleccioná **Otro** → **Acceso a la API de negocios** (u otra opción que habilite productos de Threads).
3. Dentro de la app, agregá el producto **Threads API**.
4. Copiá:
   - **App ID** (se usa como client ID)
   - **App Secret**

> [!TIP]
> Documentación oficial: [developers.facebook.com/docs/threads](https://developers.facebook.com/docs/threads)

---

## Paso 2 — Configurar redirección

Agregá la redirect URI en la configuración de OAuth de la app (reemplazá `{PANEL_URL}` por la URL pública de tu panel):
- `{PANEL_URL}/admin/threads/callback`

---

## Paso 3 — Variables de entorno

Agregá en el `.env` del panel:

```bash
THREADS_CLIENT_ID=tu-app-id
THREADS_CLIENT_SECRET=tu-app-secret
THREADS_REDIRECT_URI={PANEL_URL}/admin/threads/callback
THREADS_SCOPE=threads_basic,threads_content_publish
```

Para leer métricas incluí también `threads_manage_insights`:

```bash
THREADS_SCOPE=threads_basic,threads_content_publish,threads_manage_insights
```

---

## Paso 4 — Conectar la cuenta

1. Andá a `/admin/threads` y hacé clic en **Conectar Threads**.
2. Autorizá la cuenta en Meta.
3. Volvé al panel y hacé clic en **Test conexión** para verificar.

> [!WARNING]
> Errores reales y su causa:
> - **"Credenciales de Threads no configuradas"** → faltan `THREADS_CLIENT_ID`/`THREADS_CLIENT_SECRET` en `.env`, o no reiniciaste el servicio.
> - **"Threads no devolvió ID de container"** → Meta rechazó el contenido (típicamente una URL de imagen/video inaccesible o texto inválido). Revisá el mensaje completo del error.
> - **"Se requiere una URL pública de imagen/video para Threads"** → Threads no acepta archivos locales; el medio tiene que estar subido a un servidor con URL pública antes de publicar.

---

## Cross-post a Instagram, encuestas y carruseles (CW-117)

Tres módulos extra, todos **apagados por defecto**. Activálos desde **Módulos → Redes sociales adicionales**:

| Módulo | Qué hace |
|---|---|
| Cross-post a Instagram desde Threads | Al publicar un hilo, lo republica también en el feed de Instagram de la cuenta vinculada (`is_feed_add`). |
| Encuestas (polls) en Threads | Publica hilos de texto con encuesta de 2 a 4 opciones. |
| Carruseles en Threads | Publica carruseles de 2 a 10 imágenes con URLs públicas (containers CAROUSEL). |

En el borrador, el campo `crosspost_instagram` activa el cross-post, `threads_poll_options` (array de 2–4 textos) agrega la encuesta y `threads_carousel` (array de `{imageUrl, text?}`) publica como carrusel. El conector valida toggle, cantidad de opciones/ítems y que las encuestas solo sean de texto; los errores te indican desde dónde activar cada módulo.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Credenciales de Threads no configuradas" | Verificá `THREADS_CLIENT_ID` y `THREADS_CLIENT_SECRET` en el `.env`. |
| "Invalid redirect_uri" | Asegurate de que la URI coincida exactamente con la configurada en Meta (incluyendo `http`/`https` y puerto). |
| "Se requiere una URL pública de imagen/video" | Threads solo acepta medios servidos desde una URL pública. Subí el archivo a un CDN o al sitio antes de publicar. |
| No lee analytics | Revisá que `THREADS_SCOPE` incluya `threads_manage_insights`. |
| "Activalo desde Módulos → Redes" (cross-post/polls/carruseles) | El módulo correspondiente está apagado. Activá el toggle desde **Módulos → Redes sociales adicionales**. |
| El cross-post a Instagram no llega | Requiere una cuenta de **Instagram Business** vinculada a la cuenta de Threads y permisos adicionales de Meta (instagram_manage_insights / contenido sobre la cuenta vinculada). Verificá la vinculación en Meta Business Suite. |
| "Las encuestas de Threads requieren entre 2 y 4 opciones" | `threads_poll_options` tiene que tener entre 2 y 4 textos no vacíos. |
| "Las encuestas de Threads solo se permiten en hilos de texto" | Sacale imagen o video al borrador: las encuestas solo van en hilos de texto. |
| "Los carruseles de Threads requieren entre 2 y 10 imágenes" | `threads_carousel` necesita entre 2 y 10 ítems, cada uno con `imageUrl` pública. |
