---
title: Guía — Extensión De Navegador Reteia (Clip + Quick Post)
description: 1. Iniciá sesión en el panel Reteia. 2. Andá a Configuración → Extensión de navegador (/admin/extension). 3. Hacé clic en Generar API key. 4. Copiá la API key…
audience: user
tags: [guides, browser, extension, guia, navegador, reteia]
last_verified: 2026-09-04
status: draft
---
# Guía — Extensión de navegador Reteia (Clip + Quick Post)

> Usá la extensión de Reteia para capturar cualquier página web y generar un borrador de publicación con IA sin salir del navegador.

> [!TIP]
> La API key se muestra una sola vez al generarla: guardala en un gestor de contraseñas antes de salir de la pantalla. Si la perdés, generá una nueva desde `/admin/extension`.

## Qué hace

- Extrae automáticamente el **título**, la **URL**, el **texto seleccionado** y la **imagen destacada** de la página.
- Genera un borrador de post para la red y el tono que elijas.
- Guarda el borrador en el panel para que lo revises, ajustes y publiques.

## Requisitos

- Tener acceso de administrador o editor al panel Reteia.
- Usar Chrome, Edge o Firefox en versión moderna.
- El panel debe estar accesible desde la computadora donde instalás la extensión.

## 1. Configurar la API key en el panel

1. Iniciá sesión en el panel Reteia.
2. Andá a **Configuración → Extensión de navegador** (`/admin/extension`).
3. Hacé clic en **Generar API key**.
4. Copiá la API key que se muestra (solo se muestra una vez).

> La API key tiene scope limitado a `extension:quick-post`. No permite acceder al resto del panel.

## 2. Descargar la extensión

En la misma pantalla de configuración:

1. Hacé clic en **Descargar browser-extension.zip**.
2. Descomprimí el ZIP en una carpeta (por ejemplo, `~/reteia-extension/`).

También podés generar el ZIP manualmente desde el servidor:

```bash
bun run scripts/package-extension.ts
```

## 3. Instalar en Chrome / Edge

1. Abrí `chrome://extensions/` (Chrome) o `edge://extensions/` (Edge).
2. Activá el **Modo desarrollador** (arriba a la derecha).
3. Hacé clic en **Cargar descomprimida**.
4. Seleccioná la carpeta `browser-extension/` que descomprimiste.

## 4. Instalar en Firefox

1. Abrí `about:debugging`.
2. Seleccioná **Este Firefox** → **Cargar complemento temporal**.
3. Elegí el archivo `manifest.json` dentro de la carpeta `browser-extension/`.

> En Firefox la carga temporal dura hasta reiniciar el navegador. Para una instalación permanente en Firefox se requiere firmar el archivo en [addons.mozilla.org](https://addons.mozilla.org).

## 5. Configurar la extensión

1. Hacé clic derecho en el ícono de Reteia de la barra de herramientas.
2. Seleccioná **Opciones**.
3. Completá:
   - **URL del panel**: la URL pública de tu panel Reteia (por ejemplo, `https://panel.tudominio.com`).
   - **API key**: la key que copiaste en el paso 1.
4. Hacé clic en **Guardar** y luego en **Probar conexión**.

## 6. Usar la extensión

### Desde el ícono de la barra de herramientas

1. Navegá a la página que querés compartir.
2. Hacé clic en el ícono de Reteia.
3. Seleccioná la red, el tono y revisá los campos extraídos.
4. Hacé clic en **Generar borrador**.

### Desde el menú contextual

1. Seleccioná texto en cualquier página.
2. Hacé clic derecho y elegí **Crear post rápido en Reteia**.
3. La extensión se abre con el texto y la URL precargados.

## 7. Revisar el borrador

Después de generar el borrador, la extensión abre una pestaña del panel en la pantalla de revisión del borrador. Desde ahí podés:

- Editar el texto.
- Agregar imágenes o videos.
- Programar la publicación.
- Enviarla a aprobación.

## Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Falta la API key" | No se configuró la API key | Revisá las opciones de la extensión |
| "API key inválida" | La key fue revocada o no tiene scope | Regenerá la key en `/admin/extension` |
| "No se pudo generar el contenido" | El LLM no responde | Verificá la configuración de LLMs en el panel |
| No aparece el ícono | La extensión no está activada | Revisá `chrome://extensions/` o `about:addons` |
| "Error de conexión" | La URL del panel es incorrecta | Confirmá la URL y que el panel esté online |

## Seguridad

- La API key se guarda en el almacenamiento local del navegador (`chrome.storage.local`).
- Cada key es única, revocable y limitada al endpoint `extension:quick-post`.
- El endpoint nunca publica directamente: siempre crea un borrador en estado **pendiente** para revisión humana.

## Referencias

- Código de la extensión: `browser-extension/`
- Script de empaquetado: `scripts/package-extension.ts`
- Endpoint backend: `src/extension-api.ts`
- UI de administración: `src/extension-routes.ts`
