---
title: Editor De Texto Enriquecido (WYSIWYG)
description: El panel incluye un editor WYSIWYG profesional para crear y editar borradores de posts y artículos sin necesidad de escribir Markdown.
audience: user
tags: [guides, editor, texto, enriquecido, wysiwyg]
last_verified: 2026-11-12
status: draft
---
# ✍️ Editor de Texto Enriquecido (WYSIWYG)

El panel incluye un editor WYSIWYG profesional para crear y editar borradores de posts y artículos sin necesidad de escribir Markdown.

> [!TIP]
> Usá la **vista previa en vivo** antes de enviar a revisión: muestra el resultado final tal como quedará el contenido formateado.

## Dónde aparece

- **Nuevo borrador manual**: `/admin/drafts/new`
- **Revisar y editar borrador**: **Revisar → Revisar** (`/admin/review/:id`)

## Funciones de formato

La barra de herramientas sticky incluye:

- **Negrita**, **cursiva**, **subrayado** y **tachado**.
- **Color de texto** (paleta básica).
- **Tamaño de fuente**: pequeño, normal, medio y grande.
- **Enlaces**: insertar URL sobre texto seleccionado.
- **Listas**: con viñetas y numeradas.
- **Citas** en bloque.
- **Alineación**: izquierda, centro y derecha.
- **Encabezados**: H1, H2 y H3.
- **Limpiar formato**.

> Los atajos de teclado del sistema (`Ctrl+B`, `Ctrl+I`, `Ctrl+U`) también funcionan.

## Vista previa en vivo

En la pantalla de revisión (**Revisar → Revisar** — `/admin/review/:id`) el panel derecho muestra una preview renderizada con el HTML real del editor. Si el borrador fue creado antes de tener HTML enriquecido, se renderiza el Markdown legacy como fallback.

## Compatibilidad con publicaciones

El editor guarda dos versiones del contenido:

- **`content_html`**: HTML sanitizado con el formato enriquecido.
- **`content`**: texto plano extraído del HTML, usado como fallback para redes que no soportan HTML.

Al publicar:

- **Blog**: usa `content_html` si existe (el sitio web renderiza el HTML).
- **LinkedIn, X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business, YouTube, Threads, WhatsApp**: se envía texto plano cuando `content_html` está presente, para evitar etiquetas literales en las APIs.
- Si un borrador antiguo no tiene `content_html`, se sigue usando `content` tal cual.

## Seguridad

- El HTML se **sanitiza en el servidor** antes de guardarse y antes de mostrarse en la preview.
- Se permiten únicamente etiquetas básicas: `p`, `br`, `strong`, `b`, `em`, `i`, `u`, `s`, `span`, `a`, `h1`, `h2`, `h3`, `ul`, `ol`, `li`, `blockquote`, `div`.
- Se permiten atributos `style` limitados (`color`, `font-size`, `text-align`) y `href`/`target` en links.
- Se eliminan scripts, handlers de eventos (`onclick`, `onload`, etc.), iframes y URLs peligrosas (`javascript:`).

## Pegar contenido

Al pegar desde Word, Google Docs o una página web, el editor conserva solo el texto plano para evitar traer estilos y etiquetas no deseadas.

## Migración de borradores antiguos

Los borradores creados antes del editor WYSIWYG siguen funcionando. Al abrirlos, su contenido Markdown se convierte automáticamente a HTML plano para poder editarse visualmente. Al guardar, se genera `content_html` y el texto plano correspondiente.
