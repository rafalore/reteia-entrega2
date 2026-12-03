---
title: API De La Extensión De Navegador
description: Este documento describe las APIs internas de la extensión (mensajes entre scripts, eventos del navegador, almacenamiento) y los puntos de integración con el…
audience: developer
tags: [browser, extension, api, navegador]
last_verified: 2026-09-04
status: draft
---
# API de la extensión de navegador

Este documento describe las APIs internas de la extensión (mensajes entre scripts, eventos del navegador, almacenamiento) y los puntos de integración con el panel Reteia.

## APIs internas

### Mensajes del content script (`content.js`)

El content script escucha mensajes enviados desde el popup o el background mediante `chrome.tabs.sendMessage`.

#### `clipPage`

Extrae metadatos de la página activa.

**Request**

```json
{ "action": "clipPage" }
```

**Response exitosa**

```json
{
  "success": true,
  "clip": {
    "title": "Título de la página",
    "pageUrl": "https://ejemplo.com/articulo",
    "selectedText": "Texto seleccionado por el usuario",
    "imageUrl": "https://ejemplo.com/imagen.jpg",
    "description": "Descripción Open Graph"
  }
}
```

**Response de error**

```json
{ "success": false, "error": "Mensaje de error" }
```

#### `getSelectedText`

Devuelve únicamente el texto seleccionado.

**Request**

```json
{ "action": "getSelectedText" }
```

**Response**

```json
{ "success": true, "text": "Texto seleccionado" }
```

---

### Mensajes del background script (`background.js`)

El service worker escucha mensajes enviados desde el popup u otros contextos de la extensión mediante `chrome.runtime.sendMessage`.

#### `clipActiveTab`

Pide al background que clippee la pestaña activa y abra el popup.

**Request**

```json
{ "action": "clipActiveTab" }
```

**Response**

```json
{ "success": true }
```

```json
{ "success": false, "error": "No se pudo acceder a la pestaña" }
```

---

### Eventos del navegador

#### `chrome.runtime.onInstalled`

Registra el ítem del menú contextual:

```javascript
chrome.contextMenus.create({
  id: 'reteia-quick-post',
  title: 'Crear post rápido en Reteia',
  contexts: ['page', 'selection', 'image', 'link'],
});
```

#### `chrome.action.onClicked`

Dispara `clipActiveTab()` cuando el usuario hace clic en el ícono de la barra de herramientas.

#### `chrome.contextMenus.onClicked`

Dispara la creación de un clip con la información disponible en `info`:

- `info.linkUrl` → URL del enlace clickeado.
- `info.pageUrl` → URL de la página.
- `info.selectionText` → Texto seleccionado.
- `info.srcUrl` → URL de la imagen clickeada.
- `tab.title` → Título de la página.

#### `chrome.runtime.onMessage`

Escucha el mensaje `clipActiveTab` desde el popup.

---

### Storage API (`shared.js`)

Todas las operaciones de almacenamiento pasan por `shared.js`, que abstrae `chrome.storage.local` con fallback a `localStorage`.

#### Constantes

```javascript
const DEFAULT_PANEL_URL = 'http://localhost:4322';
const API_KEY_STORAGE_KEY = 'reteia_api_key';
const PANEL_URL_STORAGE_KEY = 'reteia_panel_url';
```

#### `getStoredValue(key): Promise<string | undefined>`

```javascript
const value = await getStoredValue('reteia_api_key');
```

#### `setStoredValue(key, value): Promise<void>`

```javascript
await setStoredValue('reteia_api_key', 'rk_...');
```

#### `getPanelUrl(): Promise<string>`

```javascript
const url = await getPanelUrl(); // 'http://localhost:4322' por defecto
```

#### `getApiKey(): Promise<string>`

```javascript
const key = await getApiKey();
```

#### `setPanelUrl(url): Promise<void>`

Guarda la URL eliminando la barra final.

```javascript
await setPanelUrl('https://panel.tudominio.com');
```

#### `setApiKey(key): Promise<void>`

```javascript
await setApiKey('rk_...');
```

#### `buildUrl(base, path): string`

```javascript
buildUrl('https://panel.tudominio.com', '/api/extension/quick-post')
// -> 'https://panel.tudominio.com/api/extension/quick-post'
```

#### `pickHeroImage(clip): string`

```javascript
const image = pickHeroImage(clip); // clip.imageUrl || ''
```

---

## Integración con el panel Reteia

### Endpoint: `POST /api/extension/quick-post`

Definido en `panel/src/extension-api.ts`.

#### Request

```http
POST /api/extension/quick-post HTTP/1.1
Host: panel.tudominio.com
Content-Type: application/json
X-Extension-Api-Key: $RETEIA_EXTENSION_API_KEY

{
  "url": "https://ejemplo.com/articulo",
  "title": "Título del artículo",
  "selectedText": "Párrafo seleccionado",
  "imageUrl": "https://ejemplo.com/imagen.jpg",
  "network": "linkedin_personal",
  "tone": "professional",
  "accountId": 42
}
```

#### Campos del body

| Campo | Tipo | Requerido | Descripción |
|---|---|---|---|
| `url` | string (URL, max 2048) | Sí | URL del contenido clippeado |
| `title` | string (max 500) | No | Título de la página |
| `selectedText` | string (max 5000) | No | Texto seleccionado |
| `imageUrl` | string (URL, max 2048) | No | Imagen destacada |
| `network` | enum | No | Red destino. Default `linkedin_personal` |
| `tone` | enum | No | Tono del borrador. Default `professional` |
| `accountId` | integer positivo | No | Cuenta social específica |

#### Valores permitidos

**`network`**

- `blog`
- `linkedin_personal`
- `linkedin_page`
- `linkedin_community`
- `twitter`
- `facebook_page`
- `instagram`
- `bluesky`
- `tiktok`
- `pinterest`
- `google_business`
- `youtube`
- `threads`
- `mastodon`

**`tone`**

- `professional`
- `casual`
- `witty`
- `inspiring`
- `promotional`
- `neutral`

#### Response exitosa (200)

```json
{
  "draftId": 123,
  "previewUrl": "https://panel.tudominio.com/admin/review/123"
}
```

#### Response de error

```json
{ "error": "Falta la API key." }
```

```json
{ "error": "API key inválida o sin permiso." }
```

```json
{ "error": "Datos inválidos.", "issues": [...] }
```

```json
{ "error": "No se pudo generar el contenido." }
```

#### CORS

El endpoint responde a peticiones `OPTIONS` con los headers:

```http
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: POST, OPTIONS
Access-Control-Allow-Headers: Content-Type, X-Extension-Api-Key
Access-Control-Max-Age: 86400
```

La página de opciones usa `OPTIONS` para probar conectividad sin enviar datos reales.

---

### UI del panel: `/admin/extension`

Definida en `panel/src/extension-routes.ts`. Permite:

- Generar/regenerar la API key (scope `extension:quick-post`).
- Revocar la API key.
- Probar la conexión interna.
- Descargar `browser-extension.zip` (generado por `panel/scripts/package-extension.ts`).

---

### Rutas administrativas del panel

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/admin/extension` | Página de configuración de la extensión |
| `POST` | `/admin/extension/api-key/regenerate` | Genera nueva API key |
| `POST` | `/admin/extension/api-key/revoke` | Revoca la API key actual |
| `POST` | `/admin/extension/test` | Test interno del endpoint |
| `GET` | `/admin/extension/download` | Descarga `browser-extension.zip` |

---

### Empaquetado

El script `panel/scripts/package-extension.ts` recorre `panel/browser-extension/` y genera un ZIP con `python3` + `zipfile`. Se invoca desde el directorio raíz del panel:

```bash
cd /home/claude/comway-FINAL/panel
bun run scripts/package-extension.ts
```

Opcionalmente se puede cambiar la salida:

```bash
bun run scripts/package-extension.ts --output /tmp/reteia-extension.zip
```

---

## Flujo de datos completo con el panel

```mermaid
sequenceDiagram
    actor U as Usuario
    participant CS as content.js
    participant POP as popup.js
    participant PAN as Panel

    U->>CS: Selecciona texto / navega
    U->>POP: Abre popup
    POP->>CS: {action:'clipPage'}
    CS-->>POP: {success:true, clip}
    POP->>POP: Rellena formulario
    U->>POP: network=linkedin_personal, tone=professional
    POP->>PAN: POST /api/extension/quick-post X-Extension-Api-Key:rk_...
    PAN->>PAN: verifyApiKey(scope='extension:quick-post')
    PAN->>PAN: generateContent(prompt)
    PAN->>PAN: createManualDraft(status='pending')
    PAN-->>POP: {draftId:123, previewUrl}
    POP->>U: Abre /admin/review/123
```
