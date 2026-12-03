---
title: Reteia Clip & Quick Post — Extensión De Navegador
description: La extensión permite a los usuarios de Reteia:
audience: developer
tags: [browser, extension, readme, reteia, clip, quick]
last_verified: 2026-09-04
status: draft
---
# Reteia Clip & Quick Post — Extensión de navegador

> Extensión de navegador para capturar páginas web y generar borradores de publicación con IA directamente en el panel Reteia.

## Propósito

La extensión permite a los usuarios de Reteia:

1. **Clippear** cualquier página: extrae título, URL, texto seleccionado e imagen destacada.
2. **Elegir red y tono**: LinkedIn, X/Twitter, Instagram, Bluesky, Threads, Mastodon, Facebook, blog, etc.
3. **Generar un borrador con IA** enviando el clip al panel.
4. **Revisar el borrador** en el panel antes de publicar.

La extensión nunca publica directamente: siempre crea un borrador en estado `pending` para revisión humana.

## Archivos principales

```text
panel/browser-extension/
├── manifest.json          # Manifest V3 (Chrome/Edge/Firefox)
├── background.js          # Service worker: context menu y toolbar action
├── content.js             # Content script: extracción de página
├── popup.html             # UI del popup
├── popup.js               # Lógica del popup
├── popup.css              # Estilos del popup (también usados por options)
├── options.html           # Página de opciones
├── options.js             # Lógica de opciones
├── shared.js              # Helpers comunes de almacenamiento y URLs
├── icons/                 # Íconos SVG (16, 48, 128)
└── README.md              # README interno del proyecto
```

## Manifest y permisos

El manifest es **Manifest V3** y declara los siguientes permisos:

| Permiso | Uso |
|---|---|
| `activeTab` | Leer la pestaña activa cuando el usuario hace clic en el ícono |
| `contextMenus` | Agregar "Crear post rápido en Reteia" al menú contextual |
| `storage` | Guardar la URL del panel y la API key en `chrome.storage.local` |
| `scripting` | Inyectar `content.js` si no está presente en la pestaña |
| `host_permissions: <all_urls>` | Permitir extracción de cualquier página web |

```json
{
  "manifest_version": 3,
  "name": "Reteia Clip & Quick Post",
  "version": "1.0.0",
  "description": "Clip any web page and create a quick AI-powered post in Reteia.",
  "permissions": ["activeTab", "contextMenus", "storage", "scripting"],
  "host_permissions": ["<all_urls>"],
  "action": { "default_popup": "popup.html", ... },
  "background": { "service_worker": "background.js" },
  "content_scripts": [{ "matches": ["<all_urls>"], "js": ["content.js"], "run_at": "document_idle" }],
  "options_page": "options.html"
}
```

## Cómo se comunica con el panel

```mermaid
sequenceDiagram
    participant U as Usuario
    participant P as Popup
    participant B as Background
    participant C as Content script
    participant Pan as Panel Reteia

    U->>B: Clic en ícono o menú contextual
    B->>C: chrome.tabs.sendMessage({action:'clipPage'})
    C-->>B: {title, pageUrl, selectedText, imageUrl, description}
    B->>P: Abrir popup con clip precargado
    U->>P: Seleccionar red, tono, ajustar campos
    P->>Pan: POST /api/extension/quick-post<br>X-Extension-Api-Key: <key>
    Pan-->>P: {draftId, previewUrl}
    P->>U: Abrir /admin/review/<draftId> en nueva pestaña
```

### Endpoint del panel

La extensión consume un único endpoint del panel:

- `POST /api/extension/quick-post`
- Header obligatorio: `X-Extension-Api-Key: <api_key>`
- Body: `{ url, title, selectedText, imageUrl?, network, tone, accountId? }`
- Respuesta: `{ draftId, previewUrl }`

La API key se genera desde el panel en **Configuración → Extensión de navegador** (`/admin/extension`). Tiene scope `extension:quick-post` y es revocable.

## Flujo de uso

### Desde el ícono de la barra de herramientas

1. El usuario navega a una página.
2. Hace clic en el ícono de Reteia.
3. El *background* pide el clip al *content script*.
4. Se abre el popup con los datos precargados.
5. El usuario elige red y tono, ajusta el texto/imagen y presiona **Generar borrador**.
6. La extensión llama al panel, recibe `draftId` y abre la pantalla de revisión.

### Desde el menú contextual

1. El usuario selecciona texto en una página.
2. Clic derecho → **Crear post rápido en Reteia**.
3. El *background* arma el clip con la URL, título, texto seleccionado e imagen (si aplica).
4. Se abre el popup con los datos.

## Integración con el panel

El panel expone:

- UI de administración: `/admin/extension`
- Endpoint: `/api/extension/quick-post` (definido en `src/extension-api.ts`)
- Rutas de administración: `src/extension-routes.ts`
- Script de empaquetado: `panel/scripts/package-extension.ts`

Desde `/admin/extension` un administrador puede:

- Generar o regenerar la API key.
- Revocar la API key.
- Probar la conexión.
- Descargar `browser-extension.zip`.

## Referencias

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — diseño técnico de la extensión.
- [`API.md`](./API.md) — mensajes internos y contrato con el panel.
- [`DEVELOPMENT.md`](./DEVELOPMENT.md) — cómo compilar, cargar desempaquetada, probar y empaquetar.
- Guía de usuario: [`guides/BROWSER_EXTENSION.md`](../guides/BROWSER_EXTENSION.md).
