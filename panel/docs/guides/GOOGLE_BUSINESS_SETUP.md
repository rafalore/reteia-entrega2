---
title: Configurar Google Business Profile
description: Conexión de cuentas sociales
audience: user
tags: [guides, google, business, configurar, profile]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> Google Business Profile permite publicar actualizaciones, eventos y ofertas, además de gestionar reseñas de tu ficha de negocio. Requiere una app en Google Cloud Console.

# 🗺️ Configurar Google Business Profile

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de Google.
- Una ficha de negocio verificada en [Google Business Profile](https://business.google.com/).
- Proyecto en [Google Cloud Console](https://console.cloud.google.com/).

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectar Google Business** desde [Configurar → Asistentes guiados](/admin/wizards) y desplegá **"¿Cómo consigo estas credenciales?"** (la misma guía sirve para Looker Studio). El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

---

## Paso 1 — Crear proyecto en Google Cloud

1. Andá a 👉 [console.cloud.google.com](https://console.cloud.google.com/).
2. Iniciá sesión con tu cuenta de Google.
3. Hacé clic en el selector de proyecto y luego en **New Project**.
4. Ponle un nombre (por ejemplo, `Reteia Google Business`) y guardá.

---

## Paso 2 — Habilitar las APIs de Google Business Profile

1. En el menú de navegación (≡), andá a **APIs & Services > Library** (APIs y servicios → Biblioteca).
2. Buscá y habilitá (**Enable**) cada una de estas TRES APIs — los nombres tienen que ser exactos:
   - **My Business Account Management API** — lista tus cuentas y ubicaciones.
   - **My Business Business Information API** — lee y actualiza los datos de la ficha del negocio.
   - **Business Profile Performance API** — métricas de vistas, clics y engagement de la ficha.
3. Las tres usan el mismo scope OAuth (`business.manage`), así que no necesitás nada más.

> [!WARNING]
> OJO: **«Google Business Profile API» ya NO existe** en la biblioteca de APIs: Google renombró ese conjunto de APIs. Si buscás el nombre viejo no vas a encontrar nada. Las entradas correctas empiezan con «My Business …» y «Business Profile Performance API».

---

## Paso 3 — Configurar pantalla de consentimiento OAuth

1. Andá a **APIs & Services > OAuth consent screen**.
2. Elegí **External** (o **Internal** si tenés Google Workspace).
3. Completá los datos básicos:
   - **App name**: `Reteia Panel`.
   - **User support email**: tu email.
   - **Developer contact information**: tu email.
4. En **Scopes**, agregá:
   - `https://www.googleapis.com/auth/business.manage`
5. Revisá y publicá la pantalla de consentimiento.

---

## Paso 4 — Crear credenciales OAuth 2.0

1. Andá a **APIs & Services > Credentials**.
2. Hacé clic en **Create Credentials > OAuth client ID**.
3. Elegí **Web application**.
4. Completá:
   - **Name**: `Reteia Panel Web`.
   - **Authorized redirect URIs**: `{PANEL_URL}/admin/google-business/callback`
     - Reemplazá `{PANEL_URL}` por la URL pública de tu panel (por ejemplo, `https://panel.tuempresa.com`).
5. Guardá.
6. Copiá el **Client ID** y el **Client Secret**.

> [!WARNING]
> Guardá estos valores en un lugar seguro. El panel los cifra antes de almacenarlos. OJO: desde 2025 Google muestra el **Client Secret completo una sola vez**, al crear el cliente. Si después solo ves los últimos 4 caracteres, andá a **Credentials** → tu cliente → **Add secret** y usá el secret nuevo.

---

## Paso 5 — Cargar credenciales en el panel

1. Abrí el archivo `.env` del panel.
2. Agregá o actualizá:
   ```bash
   GOOGLE_CLIENT_ID=tu-client-id
   GOOGLE_CLIENT_SECRET=tu-client-secret
   GOOGLE_REDIRECT_URI={PANEL_URL}/admin/google-business/callback
   ```
   (Reemplazá `{PANEL_URL}` por la URL pública de tu panel.)
3. Reiniciá el servidor.

---

## Paso 6 — Conectar la ubicación

1. Andá a `/admin/google-business`.
2. Hacé clic en **Conectar Google Business**.
3. Autorizá la app con la cuenta de Google que administra la ficha: el panel obtiene y guarda el **refresh token** solo durante este proceso (los campos Access/Refresh token del wizard quedan opcionales).
4. Seleccioná la ubicación que querés vincular.
5. Hacé clic en **Test conexión**.

---

## Paso 7 — Publicar en Google Business

1. Andá a `/admin/deploy`.
2. Seleccioná un borrador aprobado.
3. Marcá **Google Business** como destino.
4. Elegí el tipo de publicación:
   - **UPDATE**: texto con opcional imagen.
   - **EVENT**: texto con fecha y hora de inicio/fin.
   - **OFFER**: oferta con términos y código de cupón.
5. Hacé clic en **Publicar ahora** o **Programar**.

---

## 📊 Reseñas

1. Andá al detalle de la cuenta (`/admin/google-business/:id`).
2. Hacé clic en **Ver reseñas**.
3. Podés leer y responder reseñas desde el panel.

> [!TIP]
> Respondé las reseñas dentro de las 24-48 hs. Mejora la reputación de la ficha.

---

## ❌ Solución de problemas

> [!WARNING]
> Ojo con esto:
> - Sin configurar la **pantalla de consentimiento** primero, Google no te deja crear el Client ID: es el paso que más se salta.
> - Mientras la pantalla de consentimiento quede en **Pruebas (Testing)**, los tokens duran **7 días** y solo funcionan para los usuarios agregados como **usuarios de prueba**. Si la conexión "se desconecta sola", es por esto: pasala a **Producción**.
> - El Client ID termina en `.apps.googleusercontent.com`: si tu ID no tiene ese formato, copiaste otra cosa.
> - Cada integración (Business, Looker, Analytics) puede usar el mismo proyecto pero necesita su propia URI de redirección registrada.

| Error | Solución |
|---|---|
| `App no configurada` | Verificá que `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` estén cargados y el servidor reiniciado. |
| `redirect_uri_mismatch` | La URI de callback en Google Cloud debe coincidir exactamente con `GOOGLE_REDIRECT_URI`. |
| `No se encontró ninguna ubicación` | La cuenta de Google debe ser propietaria o administradora de una ficha verificada. |
| `Google Business API error 403` | Verificá que la API esté habilitada y la pantalla de consentimiento esté publicada. |
| El publish falla con `401` | Probá refrescar el token desde el detalle de la cuenta. |

> [!WARNING]
> Errores reales del panel y su causa:
> - **"App no configurada / Faltan GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET"** → las variables no están en `.env` o el servidor no se reinició.
> - **"Credenciales de Google no configuradas"** → pasó lo mismo al momento de intercambiar el código OAuth.
> - **"La sesión expiró, volvé a intentar"** al seleccionar la ubicación → pasaron más de 10 minutos entre autorizar y elegir la ficha. Empezá de nuevo.
> - **"No se encontró ninguna cuenta de Google Business"** → la cuenta de Google con la que autorizaste no administra ninguna ficha de negocio verificada.
