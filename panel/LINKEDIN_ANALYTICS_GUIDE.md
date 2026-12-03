# Guía paso a paso — Analytics de LinkedIn

> Para que el botón "Actualizar métricas" de `/admin/publications` funcione, la app de LinkedIn necesita permisos de lectura de posts.

## Situación actual

La app de LinkedIn que creaste para Comway probablemente tiene estos productos:

- ✅ Share on LinkedIn
- ✅ Sign In with LinkedIn using OpenID Connect

Con esos productos podés **publicar** posts, pero **no leer métricas** (likes, comments, shares, impressions).

## Opciones para obtener métricas

LinkedIn ofrece varios productos de API. Los más relevantes para analytics son:

| Producto | Qué permite | Dificultad |
|---|---|---|
| **Community Management API** | Métricas de posts de página/empresa, engagement, comentarios. | Media: requiere app separada. |
| **Pages Data Portability API** | Métricas y datos de páginas de empresa. | Media-Alta: requiere autorización de page admin. |
| **Social Actions API** (v2) | Likes, comments de posts. | Baja: solo necesita scopes de lectura. |

> El producto **Community Management API** no se puede tener junto con otros productos en la misma app. LinkedIn te lo indicó con este mensaje: *"This API product requires that it be the only product on the application"*.

---

## Opción recomendada: crear una app separada para analytics

### Paso 1: Crear la segunda app en LinkedIn Developers

1. Entrá a [https://www.linkedin.com/developers/apps](https://www.linkedin.com/developers/apps)
2. Hacé clic en **Create app**.
3. Completá:
   - **App name**: `Comway Analytics` (o similar).
   - **LinkedIn Page**: seleccioná la página de empresa de Comway.
   - **Privacy policy URL**: `https://www.comway.com.ar/politica-privacidad`
   - **App logo**: subí el logo de Comway.
4. Aceptá los términos y creá la app.

### Paso 2: Solicitar Community Management API

1. Dentro de la nueva app, andá a la pestaña **Products**.
2. Hacé clic en **Request access** para **Community Management API**.
3. Completá el formulario explicando:
   - Que necesitás leer métricas de posts de la página de empresa.
   - Que el uso es interno para reportes de marketing.
   - Que respetás los términos de privacidad de LinkedIn.
4. Enviá la solicitud. Puede tardar minutos o días.

### Paso 3: Configurar credenciales en el panel

Una vez aprobada, la app tendrá:

- **Client ID**
- **Client Secret**

Tenés dos caminos:

#### A) Reemplazar las credenciales existentes de "página empresa"

Si la app original tenía configurada la página empresa, podés cambiar las credenciales de la app de página por las de la nueva app:

```bash
# Editar /home/claude/comway-FINAL/panel/.env
LINKEDIN_PAGE_CLIENT_ID=tu_nuevo_client_id
LINKEDIN_PAGE_CLIENT_SECRET=tu_nuevo_client_secret
```

Luego reconectar la página empresa desde `/admin/accounts`.

> ⚠️ Cuidado: si hacés esto, perdés "Share on LinkedIn" en la app de página. Por eso es mejor la opción B.

#### B) Usar la app original para publicar y la nueva solo para analytics (más flexible)

Esta opción requiere una pequeña modificación en el panel para permitir múltiples apps. Si querés que la implemente, avisame.

Por ahora, la **más simple** es:

- Dejar la app original para publicar (perfil personal y página empresa).
- Crear la app `Comway Analytics` solo para leer métricas de la página empresa.
- Yo configuro el panel para que use la app de analytics cuando apretés "Actualizar métricas".

### Paso 4: Conectar la app de analytics

1. En el panel, andá a `/admin/linkedin/products`.
2. Agregá el producto **Community Management API** con estado `pending`.
3. Cuando LinkedIn lo apruebe, actualizá el estado a `approved` y cargá la fecha de aprobación.
4. Pasame el **Client ID** y **Client Secret** de la nueva app así los cargo en el panel.

### Paso 5: Probar

1. Publicá un post a la página empresa de Comway.
2. Andá a `/admin/publications`.
3. Hacé clic en **Actualizar métricas** en esa publicación.
4. Debería guardar likes, comments y shares.

---

## Opción alternativa: scopes de lectura en la app actual

Si no querés crear otra app, podés intentar agregar scopes de lectura a la app existente:

1. En [LinkedIn Developers](https://www.linkedin.com/developers/apps), seleccioná la app de Comway.
2. Andá a **Auth** → **OAuth 2.0 scopes**.
3. Agregá:
   - `r_member_social` (lectura de posts personales)
   - `r_organization_social` (lectura de posts de página empresa)
4. Guardá cambios.
5. En el panel, reconectá las cuentas de LinkedIn para que los nuevos scopes se soliciten.
6. Probá el botón "Actualizar métricas".

> Esta opción no siempre funciona dependiendo de los productos provisionados. Si falla, usá la opción de app separada.

---

## Qué necesito de tu parte

Para continuar necesito:

1. Que crees la app `Comway Analytics` en LinkedIn Developers.
2. Que solicites **Community Management API**.
3. Me pases el **Client ID** y **Client Secret** de la nueva app.
4. Me confirmes si querés:
   - **Opción A**: reemplazar credenciales de página empresa (más simple, pero pierde otras funciones).
   - **Opción B**: mantener ambas apps (más flexible, requiere modificación en el panel).

---

## Nota técnica para el desarrollador

El endpoint que el panel intenta usar es:

```
GET https://api.linkedin.com/rest/posts/{postUrn}?viewContext=AUTHOR
```

Requiere header `LinkedIn-Version: 202306` y un token con permisos de lectura del autor del post.

Para posts de página empresa, el autor es `urn:li:organization:{linkedin_id}` y se necesita un token con `w_organization_social` + `r_organization_social` (o producto Community Management API).
