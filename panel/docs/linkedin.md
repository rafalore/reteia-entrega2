---
title: Configurar LinkedIn
description: Conexión de cuentas sociales
audience: public
tags: [linkedin, configurar]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> LinkedIn requiere una **aplicación de desarrollador**. Con ella podés publicar en tu perfil personal, en páginas de empresa y, opcionalmente, leer analytics con Community Management API.

# 💼 Configurar LinkedIn

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Una cuenta de LinkedIn.
- Una **página de empresa** de LinkedIn (opcional, para publicar como empresa).
- Acceso a 👉 [LinkedIn Developers](https://www.linkedin.com/developers/apps).

---

## La pantalla "App de LinkedIn"

El panel centraliza las credenciales de la app en **Configuración → Canales y publicación → App de LinkedIn** (`/admin/settings/linkedin-app`, tarjeta avanzada; activá el modo **Avanzado** del hub si no la ves). La misma página se abre desde los enlaces de conexión de `/admin/community`.

![App de LinkedIn — credenciales por tipo de cuenta](/admin/help-screenshots/linkedin-app.png)

Tiene un formulario por cada tipo de cuenta:

| Sección | Para qué sirve | Redirect URI a registrar en LinkedIn |
|---|---|---|
| **Perfil personal** | Publicar en tu perfil con OAuth. | `/admin/linkedin/callback` |
| **Página de empresa** | Publicar como página con OAuth. | `/admin/linkedin/page-callback` |
| **Community API (app dedicada)** | Analytics con Community Management API. | `/admin/linkedin/community-callback` |

Cada formulario muestra su **Redirect URI** con botón **Copiar** para pegarla tal cual en la pestaña **Auth** de tu app de LinkedIn Developers, y el botón **Conectar cuenta** arranca el OAuth de ese tipo de cuenta. Las credenciales ya cargadas se conservan: dejá los campos vacíos para no cambiarlas.

---

## Paso 1 — Crear la app de desarrollador

1. Andá a 👉 [linkedin.com/developers/apps](https://www.linkedin.com/developers/apps).
2. Hacé clic en **Create app**.
3. Completá:
   - **App name:** `Panel IA` (o el nombre de tu empresa).
   - **LinkedIn Page:** seleccioná tu página de empresa o creá una.
   - **Privacy policy URL:** la URL de tu política de privacidad.
   - **App Logo:** subí el logo de tu empresa.
4. Aceptá los términos y hacé clic en **Create app**.

> [!TIP]
> Sitio oficial de ayuda: [linkedin.com/developers/apps](https://www.linkedin.com/developers/apps)

---

## Paso 2 — Agregar productos de API

Dentro de la app, andá a la pestaña **Products** y agregá:

| Producto | Para qué sirve |
|---|---|
| **Share on LinkedIn** | Publicar posts desde el panel. |
| **Sign In with LinkedIn using OpenID Connect** | Login OAuth y datos básicos del perfil. |

> [!WARNING]
> Para **analytics y métricas avanzadas** necesitás **Community Management API**, que LinkedIn exige en una app separada por razones legales.

---

## Paso 3 — Configurar URLs de redirección

1. Dentro de la app, andá a la pestaña **Auth**.
2. Buscá **Authorized redirect URLs for your app**.
3. Agregá exactamente estas URLs (reemplazá `<TU_PANEL_URL>` por la URL pública de tu panel):
   - `https://<TU_PANEL_URL>/admin/linkedin/callback`
   - `https://<TU_PANEL_URL>/admin/linkedin/page-callback`
4. Guardá.

> [!IMPORTANT]
> La URL debe coincidir **exactamente** con la que usa tu panel, incluyendo `http` vs `https` y el puerto.

---

## Paso 4 — Copiar y cargar credenciales

1. En la pestaña **Auth** de tu app, copiá:
   - **Client ID**
   - **Primary Client Secret**
2. Guardalas en un lugar seguro.
3. En el panel, andá a **Configuración → App de LinkedIn** (`/admin/settings/linkedin-app`), sección **Perfil personal** (o **Página de empresa** si la app es para la página), pegá el Client ID y el Client Secret y tocá **Guardar**. Dejá el campo vacío para no cambiar una credencial ya cargada.

---

## Paso 5 — Conectar LinkedIn personal

1. Desde **App de LinkedIn** (`/admin/settings/linkedin-app`) o desde `/admin/community`, hacé clic en **Conectar cuenta** de la sección **Perfil personal**.
2. Se abre una ventana de LinkedIn. Autorizá la app.
3. Volvé al panel; deberías ver la cuenta conectada.

---

## Paso 6 — Conectar página de LinkedIn

1. En **App de LinkedIn**, sección **Página de empresa**, cargá el Client ID y Client Secret (pueden ser los de la misma app o de otra) y tocá **Conectar cuenta**.
2. Seleccioná la página de tu empresa.
3. Autorizá los permisos de administración.
4. La página aparecerá como cuenta disponible para publicar.

---

## Paso 7 — Community Management API (analytics)

1. Creá una **segunda app** en [LinkedIn Developers](https://www.linkedin.com/developers/apps).
2. En la pestaña **Products**, solicitá **Community Management API**.
3. Una vez aprobada, copiá el **Client ID** y **Client Secret** de esa app.
4. En el panel, cargalos en **App de LinkedIn → Community API (app dedicada)** y tocá **Guardar**; el vinculado de organizaciones sigue en `/admin/linkedin/products`.
5. Vinculá las organizaciones (páginas) que querés analizar.

---

## Paso 8 — Probar

1. En `/admin/community`, hacé clic en **🧪 Probar** junto a cada cuenta.
2. Deberías ver un mensaje de éxito.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Redirect URL mismatch" | Verificá que la URL en LinkedIn Auth sea exactamente igual a la de tu panel. |
| "Insufficient scope" | Asegurate de tener agregados los productos en **Products**. |
| No aparece la página empresa | Tenés que ser administrador de la página de LinkedIn. |
| Analytics vacíos | Revisá que la app de Community Management API esté aprobada y vinculada. |
