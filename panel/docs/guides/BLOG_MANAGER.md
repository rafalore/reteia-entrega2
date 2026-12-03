---
title: Gestor De Blog
description: El Gestor de Blog (/admin/blog) permite crear, editar, eliminar y previsualizar artículos del blog propio. Los posts se almacenan en src/content/blog del sitio…
audience: user
tags: [guides, blog, manager, gestor]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> El gestor de blog guarda artículos como archivos Markdown/MDX dentro del sitio Astro. El formulario incluye previsualización en vivo mientras escribís.

# 📝 Gestor de Blog

El **Gestor de Blog** (`/admin/blog`) permite crear, editar, eliminar y previsualizar artículos del blog propio. Los posts se almacenan en `src/content/blog` del sitio Astro configurado y respetan el frontmatter necesario para el renderizado.

![Gestor de blog](/admin/help-screenshots/generate.png)

## ¿Qué hace esta pantalla?

- Lista todos los artículos del blog ordenados por fecha de publicación.
- Permite crear un artículo nuevo o editar uno existente por su `slug`.
- Ofrece un editor dividido: a la izquierda escribís Markdown/MDX, a la derecha ves la previsualización en vivo.
- Guarda automáticamente frontmatter (`title`, `description`, `pubDate`, `updatedDate`, `author`, `category`, `country`, `tags`, `heroImage`, `heroAlt`, `draft`).
- Permite marcar un artículo como borrador para que no aparezca publicado.

## ¿Por qué es útil?

Unifica la creación de contenido de blog con el resto del flujo editorial: podés escribir a mano, pegar contenido generado por IA o publicar borradores aprobados directamente desde el panel.

## Requisitos previos

- Tener permiso `posts.edit`.
- Tener configurado el sitio Astro (`config.siteRoot`) y la carpeta `src/content/blog`.
- Tener configurado el autor por defecto en los ajustes de marca (`default_blog_author`).

## Paso a paso

### Crear un artículo

1. Andá a **Revisar y publicar → Blog** (`/admin/blog`).
2. Hacé clic en **Nuevo artículo**.
3. Completá:
   - **Título** (obligatorio).
   - **Descripción**.
   - **Contenido** en Markdown/MDX.
   - **Autor**, **categoría**, **país**.
   - **Keywords** separadas por coma (se convierten en `tags`).
   - **Imagen hero** y texto alternativo.
4. (Opcional) Marcá **Borrador** si no querés publicarlo aún.
5. Guardá el artículo.

### Previsualizar mientras editás

- El panel derecho muestra el título y el contenido renderizado en HTML básico.
- Soporta títulos `#`, negritas `**`, cursivas `*`, links `[texto](url)` y listas.

### Editar o eliminar

1. En la lista, hacé clic en el artículo que querés modificar.
2. Realizá los cambios y guardá.
3. Para eliminar, usá el botón **Eliminar** en el formulario de edición.

### Publicar un borrador aprobado en el blog

1. Desde el flujo de revisión o deploy, seleccioná un borrador aprobado.
2. Elegí el sitio web destino.
3. El sistema guarda el post en `src/content/blog` y lo publica durante el deploy.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Post no encontrado" | Se cambió el slug o se eliminó el archivo. | Buscá el artículo por título o recreá el archivo. |
| No se renderiza el Markdown | Usás sintaxis no soportada por la previsualización básica. | Verificá la vista final en el sitio público. |
| El artículo no aparece público | Está marcado como borrador o falta hacer build/deploy. | Desmarcá **Borrador** y ejecutá el deploy. |
| Error al guardar | Falta el título o hay un problema de permisos en disco. | Revisá los mensajes de error y los permisos del servidor. |

## Guías relacionadas

- [WORDPRESS_CONNECTOR](/admin/docs/guides/WORDPRESS_CONNECTOR.md) — Publicar en WordPress externo.
- [SEO_ASSISTANT](/admin/docs/guides/SEO_ASSISTANT.md) — Optimizar títulos, meta descripciones y keywords.
- [EDITOR](/admin/docs/guides/EDITOR.md) — Uso del editor WYSIWYG para otros borradores.
- [BUILD_AND_DEPLOY](/admin/docs/guides/BUILD_AND_DEPLOY.md) — Build y deploy del sitio Astro.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
