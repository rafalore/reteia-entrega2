---
title: Desarrollo De La Extensión De Navegador
description: Guía para compilar, cargar desempaquetada, probar y empaquetar la extensión Reteia Clip & Quick Post.
audience: developer
tags: [browser, extension, development, desarrollo, navegador]
last_verified: 2026-09-04
status: draft
---
# Desarrollo de la extensión de navegador

Guía para compilar, cargar desempaquetada, probar y empaquetar la extensión *Reteia Clip & Quick Post*.

## Requisitos

- Chrome, Edge o Firefox en versión moderna (soporta Manifest V3).
- Bun (para ejecutar el script de empaquetado).
- Python 3 (el empaquetado usa `zipfile` de la stdlib).
- Acceso de administrador o editor al panel Reteia.

## Estructura del proyecto

```text
panel/browser-extension/
├── manifest.json          # Manifest V3
├── background.js          # Service worker
├── content.js             # Content script
├── popup.html             # UI del popup
├── popup.js               # Lógica del popup
├── popup.css              # Estilos compartidos
├── options.html           # Página de opciones
├── options.js             # Lógica de opciones
├── shared.js              # Helpers de storage/URLs
├── icons/                 # icon16.svg, icon48.svg, icon128.svg
└── README.md
```

No hay un paso de "build" propiamente dicho: los archivos JS, HTML, CSS y SVG se cargan directamente en el navegador.

## Cargar desempaquetada en Chrome / Edge

1. Abrir la página de extensiones:
   - Chrome: `chrome://extensions/`
   - Edge: `edge://extensions/`
2. Activar **Modo desarrollador** (arriba a la derecha).
3. Hacer clic en **Cargar descomprimida**.
4. Seleccionar la carpeta `/home/claude/comway-FINAL/panel/browser-extension`.
5. La extensión aparecerá en la barra de herramientas.

> Tras modificar cualquier archivo, volver a la página de extensiones y hacer clic en el ícono de refresco de la extensión. Algunos cambios en `background.js` o `manifest.json` pueden requerir desactivar y volver a activar la extensión.

## Cargar temporalmente en Firefox

1. Abrir `about:debugging`.
2. Seleccionar **Este Firefox** → **Cargar complemento temporal**.
3. Elegir el archivo `manifest.json` dentro de `panel/browser-extension/`.

> La carga temporal dura hasta que se reinicia el navegador. Para una instalación permanente en Firefox hay que firmar el archivo en [addons.mozilla.org](https://addons.mozilla.org).

## Configurar la extensión

1. Iniciar sesión en el panel Reteia.
2. Ir a **Configuración → Extensión de navegador** (`/admin/extension`).
3. Generar una API key (scope `extension:quick-post`).
4. Copiar la key (solo se muestra una vez).
5. En el navegador, hacer clic derecho en el ícono de Reteia → **Opciones**.
6. Completar:
   - **URL del panel**: `https://panel.tudominio.com` (o `http://localhost:4322` en desarrollo).
   - **API key**: la key copiada.
7. Guardar y hacer clic en **Probar conexión**.

## Pruebas manuales

### Verificar que el content script extrae datos

1. Abrir cualquier página web.
2. Abrir las herramientas de desarrollador → Consola.
3. Ejecutar:

```javascript
chrome.runtime.sendMessage({ action: 'clipPage' }, console.log);
```

Debería devolver un objeto `{success:true, clip:{...}}`.

### Verificar el mensaje del background

Desde el popup o consola de background:

```javascript
chrome.runtime.sendMessage({ action: 'clipActiveTab' }, console.log);
```

### Verificar la conexión con el panel

En la consola del popup:

```javascript
fetch('http://localhost:4322/api/extension/quick-post', {
  method: 'OPTIONS',
  headers: { 'X-Extension-Api-Key': 'rk_tu_key' }
}).then(r => console.log(r.status));
```

## Validación de sintaxis

Como no hay transpilación, es útil validar la sintaxis de los scripts con Node:

```bash
cd /home/claude/comway-FINAL/panel/browser-extension
node --check background.js
node --check content.js
node --check popup.js
node --check options.js
node --check shared.js
```

Si alguno falla con error de sintaxis, corregir antes de empaquetar.

## Empaquetar

El panel espera encontrar `browser-extension.zip` junto a `package.json` para poder descargarlo desde `/admin/extension/download`.

```bash
cd /home/claude/comway-FINAL/panel
bun run scripts/package-extension.ts
```

Salida esperada:

```text
Created /home/claude/comway-FINAL/panel/browser-extension.zip with 13 files
Output: /home/claude/comway-FINAL/panel/browser-extension.zip (12.3 KB)
```

También se puede especificar una ruta de salida personalizada:

```bash
bun run scripts/package-extension.ts --output /tmp/reteia-extension.zip
```

El ZIP incluye todos los archivos de `browser-extension/` excepto `.DS_Store`.

## Depuración

### Chrome / Edge

1. Ir a `chrome://extensions/`.
2. Hacer clic en **service worker** bajo la extensión para abrir DevTools del background.
3. Hacer clic derecho en el ícono de la extensión → **Inspeccionar popup** para depurar `popup.js`.
4. Para depurar `content.js`, abrir DevTools de la página y buscar en la pestaña **Sources** el archivo del content script.

### Firefox

1. Ir a `about:debugging` → **Este Firefox**.
2. Hacer clic en **Inspeccionar** junto a la extensión cargada temporalmente.

## Consideraciones para producción

- No incluir claves, tokens ni `.env` en el ZIP.
- Mantener `manifest.json` con permisos mínimos. Si se elimina un permiso, actualizar la documentación y la guía de usuario.
- Probar en Chrome, Edge y Firefox antes de distribuir.
- Publicar en Chrome Web Store / Edge Add-ons / AMO siguiendo sus políticas de privacidad y permisos.

## Referencias

- [README.md](./README.md) — visión general.
- [ARCHITECTURE.md](./ARCHITECTURE.md) — componentes y flujo de mensajes.
- [API.md](./API.md) — contrato con el panel.
- Guía de usuario: [`guides/BROWSER_EXTENSION.md`](../guides/BROWSER_EXTENSION.md).
