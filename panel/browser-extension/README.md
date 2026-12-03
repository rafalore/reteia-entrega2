# Extensión de navegador Reteia

Clipper y quick-post para generar contenido desde cualquier página web.

## Propósito

Permite al usuario:
- Recortar el título y extracto de una página.
- Seleccionar texto y enviarlo al panel como borrador.
- Compartir rápidamente contenido en las redes configuradas.

## Stack

- JavaScript vanilla
- Manifest V3
- Chrome / Edge / Firefox compatible

## Estructura

- `background.js` — service worker.
- `content.js` — content script inyectado en páginas.
- `popup.js` / `popup.html` — ventana emergente.
- `options.js` / `options.html` — página de configuración.
- `shared.js` — utilidades compartidas.

## Documentación completa

- [Arquitectura](../docs/browser-extension/ARCHITECTURE.md)
- [API](../docs/browser-extension/API.md)
- [Desarrollo](../docs/browser-extension/DEVELOPMENT.md)

## Cargar en desarrollo

1. Abrir Chrome → `chrome://extensions`.
2. Activar **Modo desarrollador**.
3. Cargar desempaquetada → seleccionar `panel/browser-extension/`.

## Empaquetar

```bash
cd panel
bun run scripts/package-extension.ts
```
