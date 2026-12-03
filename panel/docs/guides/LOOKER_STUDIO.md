---
title: Looker Studio
description: Guía para vincular dashboards de Google Looker Studio con los reportes de analytics de Reteia mediante OAuth 2.0 y la API de Data Studio.
audience: user
tags: [guides, looker, studio]
last_verified: 2026-11-12
status: draft
---
# Looker Studio

Guía para vincular dashboards de **Google Looker Studio** con los reportes de analytics de Reteia mediante OAuth 2.0 y la API de Data Studio.

## Requisitos

- Acceso de administrador al panel (`/admin`).
- Un proyecto en [Google Cloud Console](https://console.cloud.google.com/) con permisos para crear credenciales OAuth.
- La **Looker Studio API** (Data Studio) habilitada en el proyecto.
- El ID o URL del reporte de Looker Studio que se quiere mostrar.

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectar Looker Studio** desde [Configurar → Asistentes guiados](/admin/wizards) y desplegá **"¿Cómo consigo estas credenciales?"** (la misma guía sirve para Google Business). El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

## 1. Preparar Google Cloud Console

### Habilitar la API

1. Abrir [Google Cloud Console](https://console.cloud.google.com/) y seleccionar el proyecto.
2. Ir a **APIs y servicios** → **Biblioteca**.
3. Buscar **Looker Studio API** (anteriormente Data Studio) y hacer clic en **Habilitar**.

### Configurar la pantalla de consentimiento

1. Ir a **APIs y servicios** → **Pantalla de consentimiento de OAuth**.
2. Seleccionar el tipo de usuario (interno o externo) y completar los datos básicos.
3. En **Permisos**, agregar los siguientes scopes:

   ```text
   https://www.googleapis.com/auth/datastudio
   https://www.googleapis.com/auth/userinfo.email
   ```

4. Guardar y continuar hasta finalizar.

### Crear credenciales OAuth 2.0

1. Ir a **APIs y servicios** → **Credenciales**.
2. Hacer clic en **Crear credenciales** → **ID de cliente de OAuth**.
3. Seleccionar **Aplicación web**.
4. En **URIs de redirección autorizadas** agregar la URI exacta que muestra el panel:

   ```text
   https://<tu-panel>/admin/integrations/looker-studio/callback
   ```

   En desarrollo local suele ser `http://localhost:4322/admin/integrations/looker-studio/callback`.

5. Copiar el **Client ID** y el **Client Secret** para el siguiente paso.

## 2. Crear la conexión en Reteia

1. Ir al menú **Administrar** → **Looker Studio** (`/admin/integrations/looker-studio`).
2. Hacer clic en **Nueva conexión**.
3. Completar el formulario:
   - **Nombre**: nombre identificatorio de la conexión.
   - **Google Cloud Project ID**: el ID del proyecto de Google Cloud.
   - **OAuth Client ID** y **Client Secret**: se cifran antes de guardarse.
   - **Report ID o URL**: se puede pegar la URL completa de Looker Studio; el panel extrae automáticamente el ID.
   - **URL de embed** (opcional): si se deja vacío, el panel puede generarla a partir del report ID.
   - **Redirect URI**: debe coincidir exactamente con la URI autorizada en Google Cloud.
   - **Scopes OAuth**: por defecto `https://www.googleapis.com/auth/datastudio https://www.googleapis.com/auth/userinfo.email`.
4. Guardar la conexión. El estado inicial será `draft`.

## 3. Conectar con Google

1. Desde el listado de conexiones, hacer clic en **Conectar con Google**.
2. Iniciar sesión con la cuenta de Google que tiene acceso al reporte.
3. Autorizar los permisos solicitados.
4. El panel redirige de vuelta al listado y ejecuta automáticamente un test de conexión.

Si todo funciona, el estado cambia a `connected` y se muestra la cantidad de reports accesibles.

## 4. Obtener el ID del reporte y la URL de embed

La URL de un reporte en Looker Studio tiene esta forma:

```text
https://lookerstudio.google.com/reporting/ABC123/page/DEF456
```

- El **Report ID** es la parte después de `/reporting/`, en este ejemplo `ABC123`.
- El **Page ID** es la parte después de `/page/`, en este ejemplo `DEF456`.

El panel acepta tanto la URL completa como solo el ID. La URL de embed generada será:

```text
https://lookerstudio.google.com/embed/reporting/ABC123/page/DEF456
```

## 5. Wizard de onboarding

También se puede iniciar la configuración desde **Configurar → Asistentes guiados** → **Conectar Looker Studio** (`/admin/wizard/looker-studio`). El asistente:

1. Solicita el Google Cloud Project ID.
2. Pide el OAuth Client ID y Client Secret.
3. Pide el Report ID o URL y la URL de embed opcional.
4. Muestra la Redirect URI exacta a copiar en Google Cloud.
5. Guarda la conexión y ofrece un enlace para ir a la integración y completar el OAuth.

## Administrar conexiones

La pantalla `/admin/integrations/looker-studio` muestra todas las conexiones registradas:

- Nombre, project ID y reporte.
- Estado (`draft`, `connected`, `error`).
- Último error y fecha del último test.
- Acciones: editar, conectar, testear, eliminar.

Cuando una conexión está `connected` y tiene `report_id` o `embed_url`, el panel muestra el iframe de embed en la vista de listado o preview.

## Solución de problemas

| Síntoma | Posible causa | Solución |
|---|---|---|
| El formulario rechaza el Project ID | Menos de 3 caracteres o vacío | Verificar el ID exacto en Google Cloud Console |
| La URL de embed no es válida | Falta `https://` o tiene caracteres incorrectos | Copiar la URL completa desde Looker Studio |
| No aparece el menú Looker Studio | Módulo deshabilitado en `/admin/modules` | Revisar la configuración de módulos del panel |
| Error "redirect_uri_mismatch" | La URI en Google Cloud no coincide | Copiar la URI exacta que muestra el formulario de Reteia |
| Error "invalid_scope" | Falta un scope requerido | Agregar `https://www.googleapis.com/auth/datastudio` y `https://www.googleapis.com/auth/userinfo.email` |
| El test devuelve "Faltan credenciales" | No se ingresaron Client ID y Client Secret | Editar la conexión y completar las credenciales OAuth |
| El test lista 0 reports | La cuenta autorizada no tiene reports compartidos | Verificar permisos en Looker Studio o compartir el reporte con la cuenta |

## Enlaces oficiales

- [Looker Studio API - Google Developers](https://developers.google.com/looker-studio/integrate/api)
- [Configurar pantalla de consentimiento OAuth](https://support.google.com/cloud/answer/6158849)
