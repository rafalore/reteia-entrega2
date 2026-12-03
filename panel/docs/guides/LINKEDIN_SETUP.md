---
title: Configurar LinkedIn
description: Conexión de cuentas sociales
audience: user
tags: [guides, linkedin, configurar]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> LinkedIn requiere una **aplicación de desarrollador**. Con ella podés publicar en tu perfil personal y en páginas de empresa.

# 💼 Configurar LinkedIn

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Una cuenta de LinkedIn.
- Una página de empresa de LinkedIn (opcional, para publicar como empresa).
- Acceso a 👉 [LinkedIn Developers](https://www.linkedin.com/developers/apps).

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectar LinkedIn** desde [Configurar → Asistentes guiados](/admin/wizards) y desplegá **"¿Cómo consigo estas credenciales?"**. El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

---

## Paso 1 — Crear la app de desarrollador

1. Andá a 👉 [linkedin.com/developers/apps](https://www.linkedin.com/developers/apps).
2. Hacé clic en **Create app**.
3. Completá:
   - **App name:** `Panel IA` (o el nombre de tu empresa)
   - **LinkedIn Page:** seleccioná tu página de empresa o cread una.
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
> Para **analytics y métricas** necesitás **Community Management API**, que LinkedIn exige en una app separada por razones legales.

---

## Paso 3 — Configurar URLs de redirección

1. Dentro de la app, andá a la pestaña **Auth**.
2. Buscá **Authorized redirect URLs for your app**.
3. Agregá exactamente estas URLs (reemplazá `{PANEL_URL}` por la URL pública de tu panel, por ejemplo `https://panel.tuempresa.com`):
   - `{PANEL_URL}/admin/linkedin/callback`
   - `{PANEL_URL}/admin/linkedin/page-callback`
   - `{PANEL_URL}/admin/linkedin/community-callback` (solo si vas a usar analytics)
4. Guardá.

> [!IMPORTANT]
> La URL debe coincidir **exactamente** con la que usa tu panel, incluyendo `http` vs `https` y el puerto.

---

## Paso 4 — Copiar credenciales

1. En la pestaña **Auth**, copiá:
   - **Client ID**
   - **Primary Client Secret**
2. Guardalas en un lugar seguro.

---

## Paso 5 — Cargar credenciales en el panel

1. Andá a `/admin/accounts`.
2. Hacé clic en **Conectar perfil personal**.
3. Se abre una ventana de LinkedIn. Autorizá la app.
4. Volvé al panel.
5. Hacé clic en **Conectar página empresa**.
6. Seleccioná la página de tu empresa y autorizá.

---

## Paso 6 — Probar

1. En `/admin/accounts`, hacé clic en **🧪 Probar** junto a cada cuenta.
2. Deberías ver un mensaje de éxito.

---

## 🎬 Videos con atribución (contenido de IA)

Si publicás videos generados con IA en LinkedIn, el panel puede subir el video y adjuntar la **atribución de origen** (la plantilla o generador usado y un enlace de referencia al proyecto o post original).

1. Andá a **Módulos** (`/admin/modules`) y activá **"Videos con atribución en LinkedIn"** (`linkedin_video_attribution`).
2. Al publicar un borrador con video, el panel sube el video a LinkedIn con `shareMediaCategory: VIDEO` y la atribución incluida en el media del post.
3. Si el módulo está apagado, el post se publica como texto/imagen (el video se omite), preservando el comportamiento anterior.

> [!NOTE]
> El módulo viene **apagado por defecto**: activalo solo si publicás videos creados con IA en LinkedIn. La atribución se toma de los campos `attribution_template` (nombre de la plantilla) y `attribution_url` (enlace de referencia) del borrador, cuando existen.

---

## 💬 Bandeja de comentarios (Comments API)

Desde **Cuentas LinkedIn → "Comentarios de posts"** (`/admin/linkedin/comments`) podés moderar los comentarios de cualquier post:

1. Seleccioná la cuenta y pegá el **URN del post** (aparece en la URL del post o en los resultados de publicación).
2. Cargá los comentarios: ves autor, texto y fecha de cada uno.
3. **Responder** escribiendo el texto, u **Ocultar** el comentario con confirmación.

Cada acción la confirmás vos con un clic: **nada se envía ni se oculta automáticamente** (moderación con aprobación humana).

> [!WARNING]
> Para leer y moderar comentarios la app de LinkedIn necesita el producto **Community Management API** con los scopes `r_organization_social` y `w_organization_social`. Si falta, vas a ver el error *"LinkedIn no autorizó leer o moderar comentarios"*.

> [!NOTE]
> El panel usa el header `LinkedIn-Version: 202609` en todas las llamadas (publicación y analytics), la versión vigente soportada por LinkedIn. No hace falta configurar nada.

---

## 📰 Newsletters con aprobación humana (CW-122)

El módulo **`linkedin_newsletters`** (viene apagado: activalo desde **Módulos → Redes**) permite publicar una edición de newsletter como post **ARTICLE** con aprobación humana (HITL):

1. **Encolar**: `requestLinkedInNewsletterApproval(cuenta, { title, bodyHtml, articleUrl? })` crea un ítem de revisión `pending` en la bandeja (`social_inbox_items`, canal `linkedin`). El cuerpo es HTML; el resumen que ve la bandeja es el texto sin etiquetas. `articleUrl` es opcional y se adjunta como enlace del artículo.
2. **Aprobar**: alguien aprueba el ítem desde la bandeja.
3. **Publicar**: `publishApprovedLinkedInNewsletter()` valida que el ítem siga `pending`, publica con `POST /v2/ugcPosts` (`shareMediaCategory: ARTICLE`, con los headers `LinkedIn-Version: 202609` y `X-Restli-Protocol-Version`) y marca el ítem como procesado. Reprocesar un ítem ya respondido se rechaza con *"La solicitud ya fue procesada"*.

**Nada se publica automáticamente**: el request solo encola; la publicación ocurre recién tras la aprobación humana. Requiere los scopes de escritura habituales (`w_member_social` o `w_organization_social`, según el autor).

---

## ⚠️ Limitaciones conocidas

- **Mensajes directos (DMs):** LinkedIn **no ofrece API pública** para enviar ni leer mensajes privados. Su API de mensajería (según documentación oficial) queda reservada a partners selectos. Es una **imposibilidad técnica del proveedor**, no una función pendiente del panel: por eso el alcance de LinkedIn en el panel es publicación, métricas y moderación de comentarios, sin mensajería.
- **Newsletters:** se publican como posts ARTICLE visibles en el feed de la persona o la página; LinkedIn no expone endpoint de "enviar newsletter por mensaje".

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Redirect URL mismatch" | Verificá que la URL en LinkedIn Auth sea exactamente igual a la de tu panel. |
| "Insufficient scope" | Asegurate de tener agregados los productos en **Products**. |
| No aparece la página empresa | Tenés que ser administrador de la página de LinkedIn. |
| El newsletter no publica ("Activalo desde Módulos") | El módulo `linkedin_newsletters` viene apagado: activalo desde **Módulos → Redes → Newsletters de LinkedIn**. |
| "LinkedIn no autorizó publicar" | La publicación ARTICLE requiere los permisos de escritura (`w_member_social` o `w_organization_social`) y la membresía del producto de API correspondiente en la app. |

> [!WARNING]
> Errores reales que vas a ver en el panel y su causa:
> - **"Falta el permiso w_member_social"** → en LinkedIn Developers, en *Auth → OAuth scopes*, agregá `w_member_social` (permite publicar en el perfil). Para páginas, el scope es `w_organization_social`.
> - **"Cuenta de página empresa sin URN de organización vinculada"** → la página se conectó sin elegir la empresa. Borrala de `/admin/accounts` y reconectala eligiendo la página en el paso de selección.
> - **"Cuenta Community API sin URN de organización vinculada"** → las credenciales de analytics se cargaron sin asociar una organización. Asociala desde `/admin/accounts` o usala solo para métricas, no para publicar.
> - **"LinkedIn token refresh failed"** → el *refresh token* expiró (LinkedIn lo rota). Reconectá la cuenta desde `/admin/accounts`.

> [!TIP]
> Para métricas avanzadas, usá el botón **Conectar cuenta de analytics (Community API)** en `/admin/accounts` y cargá sus credenciales en `/admin/linkedin/products`. El botón **Diagnósticos** (`/admin/accounts/linkedin/diagnostics`) te muestra el estado de cada credencial.
