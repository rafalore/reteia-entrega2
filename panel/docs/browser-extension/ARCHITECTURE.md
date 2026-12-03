---
title: Arquitectura De La Extensión De Navegador
description: Este documento describe cómo están organizados los componentes de la extensión Reteia Clip & Quick Post, cómo se comunican entre sí y cómo persisten datos.
audience: developer
tags: [browser, extension, architecture, arquitectura, navegador]
last_verified: 2026-09-04
status: draft
---
# Arquitectura de la extensión de navegador

Este documento describe cómo están organizados los componentes de la extensión *Reteia Clip & Quick Post*, cómo se comunican entre sí y cómo persisten datos.

## Componentes

```mermaid
flowchart TB
    subgraph Browser["Navegador (MV3)"]
        direction TB
        A[Action / toolbar icon]
        CM[Context menu]
        BG[background.js<br/>Service worker]
        CS[content.js<br/>Content script]
        POP[popup.html + popup.js]
        OPT[options.html + options.js]
        STO[(chrome.storage.local)]
    end

    subgraph Panel["Panel Reteia"]
        EP[/api/extension/quick-post]
        UI[/admin/extension]
    end

    A -->|onClicked| BG
    CM -->|onClicked| BG
    BG -->|sendMessage clipPage| CS
    CS -->|clip| BG
    BG -->|reteia_pending_clip| STO
    POP -->|read| STO
    POP -->|sendMessage clipPage| CS
    POP -->|POST + X-Extension-Api-Key| EP
    OPT -->|read/write| STO
    OPT -->|OPTIONS test| EP
    UI -->|genera API key / descarga ZIP| Panel
```

### `manifest.json`

Declara la extensión como **Manifest V3**:

- `action.default_popup`: `popup.html`.
- `background.service_worker`: `background.js`.
- `content_scripts`: inyecta `content.js` en todas las URLs cuando el documento llega a `document_idle`.
- `options_page`: `options.html`.
- Permisos: `activeTab`, `contextMenus`, `storage`, `scripting`.
- Host permissions: `<all_urls>`.

### `background.js` — Service worker

Responsabilidades:

1. Crear el ítem del menú contextual al instalar (`chrome.runtime.onInstalled`).
2. Escuchar el clic en el ícono de la barra (`chrome.action.onClicked`).
3. Recibir clics del menú contextual y armar un clip con los datos disponibles.
4. Extraer el clip de la pestaña activa enviando un mensaje al content script; si no responde, reinyectar `content.js` vía `chrome.scripting.executeScript`.
5. Guardar el clip pendiente en `chrome.storage.local` bajo la clave `reteia_pending_clip` y abrir el popup.

Funciones clave:

- `clipActiveTab()`: extrae el clip de la pestaña activa.
- `openPopupWithClip(clip)`: almacena el clip temporalmente y abre el popup.
- Listener de mensajes `clipActiveTab`: permite que otros contextos (como el popup) soliciten un clip nuevo.

### `content.js` — Content script

Se ejecuta en el contexto de la página web. Responsabilidades:

1. Evitar inyecciones duplicadas mediante `window.__reteiaClipperInjected`.
2. Extraer metadatos:
   - Título: `document.title`.
   - URL: `window.location.href`.
   - Texto seleccionado: `window.getSelection()`.
   - Descripción: meta `description` u `og:description`.
   - Imagen destacada:
     - Primero `og:image`, `twitter:image`, `twitter:image:src`, `image`.
     - Fallback: la imagen visible más grande y cercana al inicio del viewport.
3. Responder a los mensajes `clipPage` y `getSelectedText`.

### `popup.html` / `popup.js` — Interfaz principal

Ventana emergente que muestra:

- Campo de API key.
- Selectores de red y tono.
- Selector de cuenta (inicialmente oculto, reservado para futuras extensiones).
- Campos de título, URL, texto seleccionado e imagen destacada.
- Botones "Clip actual" y "Generar borrador".
- Área de estado (`role="status"`, `aria-live="polite"`).

Flujo interno:

1. Al cargar: lee API key y URL del panel desde `shared.js`/`chrome.storage.local`.
2. Si hay un `reteia_pending_clip`, lo aplica a los campos.
3. "Clip actual" vuelve a pedir el clip al content script.
4. "Generar borrador" valida, deshabilita el botón, hace `fetch` a `/api/extension/quick-post` y abre la URL de revisión.
5. Persiste la API key en `chrome.storage.local` cuando el usuario la cambia.

### `options.html` / `options.js` — Página de opciones

Permite configurar:

- URL del panel (`reteia_panel_url`).
- API key (`reteia_api_key`).

Ofrece botones para guardar y probar la conexión. La prueba envía una petición `OPTIONS` al endpoint `/api/extension/quick-post` con el header `X-Extension-Api-Key`. Cualquier respuesta `2xx`, `204` o `405` se considera éxito.

### `shared.js` — Helpers comunes

Funciones compartidas:

| Función | Descripción |
|---|---|
| `getStoredValue(key)` | Lee de `chrome.storage.local` o fallback a `localStorage` |
| `setStoredValue(key, value)` | Escribe en `chrome.storage.local` o fallback a `localStorage` |
| `getPanelUrl()` | Devuelve la URL guardada o `http://localhost:4322` |
| `getApiKey()` | Devuelve la API key guardada o cadena vacía |
| `setPanelUrl(url)` | Guarda la URL sin barra final |
| `setApiKey(key)` | Guarda la API key |
| `buildUrl(base, path)` | Concatena base + path evitando dobles barras |
| `pickHeroImage(clip)` | Devuelve `clip.imageUrl` si existe |

También exporta constantes:

- `DEFAULT_PANEL_URL = 'http://localhost:4322'`
- `API_KEY_STORAGE_KEY = 'reteia_api_key'`
- `PANEL_URL_STORAGE_KEY = 'reteia_panel_url'`

## Paso de mensajes

La extensión usa el API de mensajes de Chrome (`chrome.runtime.sendMessage` / `chrome.tabs.sendMessage`).

```mermaid
sequenceDiagram
    participant BG as background.js
    participant TAB as Tab (content.js)
    participant POP as popup.js

    BG->>TAB: chrome.tabs.sendMessage(tab.id, {action:'clipPage'})
    TAB-->>BG: {success:true, clip:{...}}

    POP->>TAB: chrome.tabs.sendMessage(tab.id, {action:'clipPage'})
    TAB-->>POP: {success:true, clip:{...}}

    POP->>BG: chrome.runtime.sendMessage({action:'clipActiveTab'})
    BG-->>POP: {success:true}
```

### Mensajes soportados por `content.js`

| Acción | Request | Response |
|---|---|---|
| `clipPage` | `{action:'clipPage'}` | `{success:true, clip:{title,pageUrl,selectedText,imageUrl,description}}` |
| `getSelectedText` | `{action:'getSelectedText'}` | `{success:true, text:'...'}` |

### Mensajes soportados por `background.js`

| Acción | Request | Response |
|---|---|---|
| `clipActiveTab` | `{action:'clipActiveTab'}` | `{success:true}` o `{success:false, error}` |

## Almacenamiento

Toda la configuración y los datos temporales se guardan en `chrome.storage.local`:

| Clave | Tipo | Quién escribe | Quién lee |
|---|---|---|---|
| `reteia_panel_url` | string | `options.js` | `popup.js`, `options.js` |
| `reteia_api_key` | string | `popup.js`, `options.js` | `popup.js`, `options.js` |
| `reteia_pending_clip` | JSON string | `background.js` | `popup.js` |

### Fallback

Si `chrome.storage` no está disponible (por ejemplo, al ejecutar los scripts en un entorno de prueba fuera de la extensión), `shared.js` usa `localStorage` del navegador.

## Flujo completo de clip → borrador

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant BG as background.js
    participant CS as content.js
    participant STO as chrome.storage.local
    participant POP as popup.js
    participant OPT as options.html/js
    participant PAN as Panel Reteia

    U->>OPT: Configura panel URL + API key
    OPT->>STO: Guarda reteia_panel_url y reteia_api_key

    U->>U: Navega a una página
    U->>BG: Clic en ícono de toolbar
    BG->>CS: sendMessage({action:'clipPage'})
    CS->>CS: Extrae título, URL, texto e imagen
    CS-->>BG: {success:true, clip}
    BG->>STO: setStoredValue('reteia_pending_clip', JSON.stringify(clip))
    BG->>BG: chrome.action.openPopup()

    POP->>STO: Lee reteia_pending_clip
    POP->>POP: Rellena formulario
    U->>POP: Ajusta red/tono y presiona "Generar borrador"
    POP->>STO: Lee reteia_panel_url y reteia_api_key
    POP->>PAN: POST /api/extension/quick-post + X-Extension-Api-Key
    PAN-->>POP: {draftId, previewUrl}
    POP->>U: window.open(previewUrl, '_blank')
```

## Consideraciones de seguridad

- La API key se almacena en `chrome.storage.local`, que solo es accesible para la extensión y el usuario avanzado del navegador.
- El endpoint del panel requiere el header `X-Extension-Api-Api-Key` y verifica que tenga el scope `extension:quick-post`.
- El endpoint solo **crea borradores** (`status='pending'`); nunca publica directamente.
- `host_permissions: <all_urls>` es necesario para extraer datos de cualquier sitio, pero la extensión solo lee metadatos públicos y el texto seleccionado por el usuario.
- El content script verifica `window.__reteiaClipperInjected` para no registrarse dos veces si el background lo inyecta dinámicamente.
