---
title: Extensión De Navegador (Usuario)
description: La Extensión de Navegador Reteia permite capturar cualquier página web y generar un borrador de publicación con IA sin salir del navegador. Se configura desde…
audience: user
tags: [guides, browser, extension, user, navegador, usuario]
last_verified: 2026-09-04
status: draft
---
> [!TIP]
> La extensión no publica directamente: siempre crea un borrador en estado pendiente para revisión humana.

# 🧩 Extensión de Navegador (Usuario)

La **Extensión de Navegador Reteia** permite capturar cualquier página web y generar un borrador de publicación con IA sin salir del navegador. Se configura desde `/admin/extension`.

![Extensión de navegador](/admin/help-screenshots/settings.png)

## ¿Qué hace la extensión?

- Extrae automáticamente el **título**, la **URL**, el **texto seleccionado** y la **imagen destacada** de la página.
- Genera un borrador de post para la red y el tono que elijas.
- Guarda el borrador en el panel para que lo revises, ajustes y publiques.

## ¿Por qué es útil?

Agiliza la curación de contenido: mientras navegás encontrás un artículo relevante y en segundos tenés un borrador adaptado a tu voz de marca.

## Requisitos previos

- Tener acceso de administrador o editor al panel Reteia.
- Usar Chrome, Edge o Firefox en versión moderna.
- El panel debe estar accesible desde la computadora donde instalás la extensión.

## Paso a paso

### 1. Generar la API key en el panel

1. Iniciá sesión en el panel.
2. Andá a **Configuración → Extensión de navegador** (`/admin/extension`).
3. Hacé clic en **Generar API key**.
4. Copiá la key que se muestra (solo se muestra una vez).

> La API key tiene scope limitado a `extension:quick-post`.

### 2. Descargar la extensión

1. En la misma pantalla, hacé clic en **Descargar browser-extension.zip**.
2. Descomprimí el ZIP en una carpeta (por ejemplo, `~/reteia-extension/`).

### 3. Instalar en Chrome / Edge

1. Abrí `chrome://extensions/` (Chrome) o `edge://extensions/` (Edge).
2. Activá el **Modo desarrollador**.
3. Hacé clic en **Cargar descomprimida**.
4. Seleccioná la carpeta `browser-extension/`.

### 4. Instalar en Firefox

1. Abrí `about:debugging`.
2. Seleccioná **Este Firefox → Cargar complemento temporal**.
3. Elegí el archivo `manifest.json` dentro de la carpeta.

> En Firefox la carga temporal dura hasta reiniciar el navegador.

### 5. Configurar la extensión

1. Hacé clic derecho en el ícono de Reteia → **Opciones**.
2. Completá:
   - **URL del panel**: la URL pública del panel (por ejemplo `https://panel.tudominio.com`).
   - **API key**: la key copiada en el paso 1.
3. Guardá y hacé clic en **Probar conexión**.

### 6. Usar la extensión

**Desde el ícono de la barra:**

1. Navegá a la página que querés compartir.
2. Hacé clic en el ícono de Reteia.
3. Seleccioná la red, el tono y revisá los campos extraídos.
4. Hacé clic en **Generar borrador**.

**Desde el menú contextual:**

1. Seleccioná texto en cualquier página.
2. Hacé clic derecho → **Crear post rápido en Reteia**.
3. La extensión se abre con el texto y la URL precargados.

### 7. Revisar el borrador

La extensión abre el panel en `/admin/review/:id`. Desde ahí podés editar, agregar media, programar o enviar a aprobación.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Falta la API key" | No se configuró la key. | Revisá las opciones de la extensión. |
| "API key inválida" | La key fue revocada o no tiene scope. | Regenerá la key en `/admin/extension`. |
| "No se pudo generar el contenido" | El LLM no responde. | Verificá la configuración de LLMs. |
| No aparece el ícono | La extensión no está activada. | Revisá `chrome://extensions/` o `about:addons`. |
| "Error de conexión" | La URL del panel es incorrecta. | Confirmá la URL y que el panel esté online. |

## Guías relacionadas

- [BROWSER_EXTENSION](/admin/docs/guides/BROWSER_EXTENSION.md) — Documentación técnica de la extensión.
- [REVIEW_WORKFLOW](/admin/docs/guides/REVIEW_WORKFLOW.md) — Revisar y aprobar borradores generados.
- [API_REFERENCE](/admin/docs/guides/API_REFERENCE.md) — Referencia del endpoint de extensión.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
