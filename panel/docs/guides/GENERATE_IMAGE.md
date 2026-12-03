---
title: Generar Imágenes
description: Cómo generar imágenes con IA desde /admin/generate-image, aplicar branding corporativo automático, usar referencias para editar y darles formato en el compositor.
audience: user
tags: [guides, generate, image, generar, imagenes]
last_verified: 2026-11-12
status: verified
---
> [!TIP]
> Generá imágenes con IA y aplicales branding automático para que sean 100% de tu empresa, sin editarlas a mano después.

# 🖼️ Generar Imágenes

La generación de imágenes tiene su propia pantalla: **Crear → Generar imagen** (`/admin/generate-image`). No es una pestaña del generador de texto.

## Requisitos previos

- Una **configuración de imagen** creada en **Configurar → Imágenes** (`/admin/image-configs`) (define proveedor de IA, modelo y presets). Ver [IMAGE_AI_SETUP](/admin/docs/guides/IMAGE_AI_SETUP.md).
- Si querés branding automático: logo, slogan y datos de marca cargados en la configuración de branding.

## Texto a imagen

1. Andá a **Crear → Generar imagen** (`/admin/generate-image`).
2. Elegí la **Configuración de imagen** de la lista.
3. Escribí el **Prompt**: describí la imagen que querés.
4. Elegí la **Red objetivo** (LinkedIn, X, Instagram, etc.). El panel propone el tamaño ideal para esa red; también podés fijar uno: 1024x1024, 1792x1024, 1200x627, entre otros.
5. (Opcional) Agregá **Estilo / notas técnicas**.
6. Si querés, marcá **Aplicar branding corporativo**: el sistema pone tu logo automáticamente (esquina inferior izquierda por defecto) usando los datos de marca configurados.
7. Hacé clic en **Generar** y esperá el resultado.

## Imagen a imagen (editar con referencia)

1. Marcá **Editar a partir de imagen de referencia**.
2. Indicá la **ruta de la imagen de referencia**.
3. Escribí la **instrucción de edición**: qué querés cambiar o mantener.
4. Generá. El modelo toma tu imagen como base.

> [!TIP]
> Ejemplo de instrucción: "Mantené la casa y el jardín, pero abrí el portón principal."

## Qué hago con el resultado

En la pantalla de resultado tenés varias salidas reales:

- **Editar en compositor**: abre la imagen en **Revisar → Compositor** (`/admin/image-editor`) para agregarle texto o formas.
- **Ver imagen**: la abre en tamaño completo.
- **Usar en video**: la lleva al flujo de generación de video.
- **Variantes por red**: genera versiones redimensionadas para otras redes.

## Galería

En **Revisar → Galería** (`/admin/image-gallery`) están todas las imágenes generadas. Desde cada una podés:

- **Usar en borrador**: la asigna como imagen hero de un contenido.
- **Usar en video**: la lleva al flujo de video.

## Editor gráfico (compositor)

El **Compositor** (**Revisar → Compositor** — `/admin/image-editor`) es un editor por capas:

- **Capas de texto**: fuente, tamaño, color, negrita y opacidad.
- **Capas de imagen**: subí otras imágenes y combinálas.
- **Formas**: rectángulos y elipses con relleno.

Al terminar tenés dos botones:

- **Guardar**: guarda el proyecto de capas para seguir editando después.
- **Renderizar**: el servidor produce la imagen final en formato **WebP**, lista para usar.

> [!IMPORTANT]
> El render final es siempre **WebP** (liviano y de buena calidad para web). No hay exportación a PNG/JPEG ni opción de sombra o contorno de texto en el compositor: lo que ves en las propiedades de cada capa es lo que se renderiza.

## Guías relacionadas

- [IMAGE_AI_SETUP](/admin/docs/guides/IMAGE_AI_SETUP.md) — Configurar proveedores y presets de imagen.
- [IMAGE_EDITOR](/admin/docs/guides/IMAGE_EDITOR.md) — Uso detallado del compositor.
- [GENERATE_CONTENT](/admin/docs/guides/GENERATE_CONTENT.md) — Generar contenido con imagen hero automática.
- [GENERATE_VIDEO](/admin/docs/guides/GENERATE_VIDEO.md) — Usar imágenes en videos.
