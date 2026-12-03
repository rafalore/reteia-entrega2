---
title: Configurar YouTube
description: Conexión de cuentas sociales
audience: user
tags: [guides, youtube, configurar]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> YouTube requiere una app en Google Cloud Console con la API de YouTube Data v3 habilitada. El connector está OFF por defecto hasta que cargues las credenciales.

# 🎬 Configurar YouTube

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de Google.
- Proyecto en 👉 [Google Cloud Console](https://console.cloud.google.com/).
- Canal de YouTube asociado a esa cuenta.

---

## Paso 1 — Crear proyecto en Google Cloud

1. Andá a 👉 [console.cloud.google.com](https://console.cloud.google.com/).
2. Iniciá sesión con tu cuenta de Google.
3. Hacé clic en el selector de proyecto y luego **New Project**.
4. Asignale un nombre (por ejemplo, `Reteia YouTube`) y guardá.

---

## Paso 2 — Habilitar YouTube Data API v3

1. En el menú de navegación, andá a **APIs & Services > Library**.
2. Buscá **YouTube Data API v3**.
3. Hacé clic en **Enable**.

> [!TIP]
> También podés necesitar **YouTube Analytics API** si querés consultar métricas de videos desde el panel.

---

## Paso 3 — Configurar pantalla de consentimiento OAuth

1. Andá a **APIs & Services > OAuth consent screen**.
2. Elegí **External** (o Internal si tenés Google Workspace).
3. Completá los datos básicos:
   - **App name**: `Reteia Panel`.
   - **User support email**: tu email.
   - **Developer contact information**: tu email.
4. En **Scopes**, agregá los siguientes:
   - `https://www.googleapis.com/auth/youtube.upload`
   - `https://www.googleapis.com/auth/youtube.readonly`
   - `https://www.googleapis.com/auth/youtube`
5. Revisá y publicá la pantalla de consentimiento.

---

## Paso 4 — Crear credenciales OAuth 2.0

1. Andá a **APIs & Services > Credentials**.
2. Hacé clic en **Create Credentials > OAuth client ID**.
3. Elegí **Web application**.
4. Completá:
   - **Name**: `Reteia Panel Web`.
   - **Authorized redirect URIs**: `{PANEL_URL}/admin/youtube/callback`
     - Reemplazá `{PANEL_URL}` por la URL pública de tu panel (por ejemplo, `https://panel.tudominio.com/admin/youtube/callback`).
5. Guardá.
6. Copiá el **Client ID** y el **Client Secret**.

> [!WARNING]
> Guardá estos valores en un lugar seguro. El panel los cifra antes de almacenarlos.

---

## Paso 5 — Cargar credenciales en el panel

1. Abrí el archivo `.env` del panel o las variables de entorno de tu despliegue.
2. Agregá:
   ```bash
   YOUTUBE_CLIENT_ID=tu-client-id
   YOUTUBE_CLIENT_SECRET=tu-client-secret
   YOUTUBE_REDIRECT_URI={PANEL_URL}/admin/youtube/callback
   ```
   (Reemplazá `{PANEL_URL}` por la URL pública de tu panel.)
3. Reiniciá el servidor.

---

## Paso 6 — Conectar el canal de YouTube

1. Andá a `/admin/youtube`.
2. Hacé clic en **Conectar YouTube**.
3. Autorizá la app con la cuenta de Google que administra el canal.
4. Volvé al panel; la cuenta debería aparecer en la lista con estado **active**.

---

## Paso 7 — Probar la conexión

1. Desde `/admin/youtube`, hacé clic en **Ver** sobre la cuenta conectada.
2. Hacé clic en **Test conexión**.
3. Si todo está OK, verás un mensaje tipo `Canal OK · Nombre del canal`.

---

## 📤 Publicar videos

YouTube solo acepta contenido con archivo de video. Podés publicar desde:

- **Build & Deploy** (`/admin/deploy`): seleccioná un borrador aprobado con `video_project_id` y tildá YouTube como destino.
- **Crosspost** (`/admin/crosspost`): generá una variante para YouTube, editá el título, descripción y tags, y publicá.
- **Review** (`/admin/review/:id`): si el borrador tiene un video generado, aparecerá el checkbox de YouTube entre los destinos.

> [!TIP]
> El connector envía automáticamente el título, descripción y hasta 128 tags a YouTube. El video se sube con privacidad `public` por defecto.

---

## 📊 Analytics de videos

1. Andá al detalle de una cuenta de YouTube (`/admin/youtube/:id`).
2. Ingresá el **Video ID** (por ejemplo, `dQw4w9WgXcQ`) y el rango de fechas.
3. Hacé clic en **Consultar**.
4. El panel mostrará: vistas, minutos reproducidos, likes, comentarios y shares.

> [!TIP]
> **Analytics batch:** ingresá varias IDs separadas por coma (hasta 200) en el campo Video ID. El panel consulta todas en una sola llamada a la YouTube Analytics API y muestra una tabla con las métricas de cada video.

---

## 🤖 Etiqueta de contenido generado por IA (CW-109)

YouTube exige que los videos con contenido sintético (generado o alterado por IA) lleven la etiqueta `containsSyntheticMedia`.

1. Andá a **Módulos** (`/admin/modules`).
2. Activá **"Etiqueta de contenido sintético en YouTube"** (grupo Inteligencia artificial).
3. Listo: cada video que publiques desde el panel se sube con el flag `containsSyntheticMedia=true`.

> [!WARNING]
> El módulo viene **apagado por defecto**. Sin activarlo, el panel no envía el flag aunque el video sea de IA. La etiqueta es un requisito de transparencia de YouTube para material sintético realista.

---

## 📈 Cuota diaria de la API (CW-109)

Cada subida consume **1600 unidades** de cuota (`videos.insert`). El panel trackea el uso del día:

- Andá a `/admin/youtube` y mirá la tarjeta **"Cuota diaria de la API"** (usadas, tope, restantes y %).
- Al **80%** el panel registra una alerta en el log del servidor.
- Si la cuota restante no alcanza para una subida, el panel **bloquea el upload** con un mensaje claro en lugar de gastar la llamada.

Para cambiar el tope (default 10000), configurá la variable de entorno:

```bash
YOUTUBE_DAILY_QUOTA_LIMIT=20000
```

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| `App no configurada` | Verificá que `YOUTUBE_CLIENT_ID` y `YOUTUBE_CLIENT_SECRET` estén cargados y el servidor reiniciado. |
| `redirect_uri_mismatch` | La URI de callback en Google Cloud debe coincidir exactamente con `YOUTUBE_REDIRECT_URI`. |
| `No se encontró ningún canal` | La cuenta de Google debe ser propietaria o administradora de un canal de YouTube. |
| `YouTube API error 403` | Verificá que YouTube Data API v3 esté habilitada y la pantalla de consentimiento esté publicada. |
| El upload falla con `401` | Probá refrescar el token desde `/admin/youtube/:id/refresh`. |
| `Cuota diaria de YouTube agotada` | El panel bloqueó la subida porque la cuota restante no alcanza (1600 unidades por video). Esperá al reinicio diario o subí el tope con `YOUTUBE_DAILY_QUOTA_LIMIT`. |

> [!WARNING]
> Errores reales del panel y su causa:
> - **"Credenciales de YouTube no configuradas"** → faltan `YOUTUBE_CLIENT_ID`/`YOUTUBE_CLIENT_SECRET` en `.env`, o el servidor no se reinició.
> - **"No se encontró ningún canal de YouTube"** → la cuenta de Google con la que autorizaste no tiene canal de YouTube propio.
> - **"El archivo de video no existe"** al publicar → el video generado no se encuentra en el servidor. Regeneralo o subilo de nuevo antes de publicar.
> - **"YouTube no devolvió URL de upload resumable"** → YouTube API rechazó la subida (cuota excedida o API no habilitada). Verificá la cuota diaria en Google Cloud Console.
