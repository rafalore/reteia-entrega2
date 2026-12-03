---
title: "Guía: Editor SEO del blog"
description: Editá título SERP, meta description, URL canónica, imagen Open Graph y noindex de cada post del blog desde el panel, con vista previa de Google y score SEO en vivo.
audience: user
tags: [guides, seo, blog, editor, guia]
last_verified: 2026-11-12
status: draft
---
# 🔧 Guía: Editor SEO del blog

El **Editor SEO** te permite afinar los metadatos de cada post del blog sin tocar archivos: título para Google (SERP), meta description, URL canónica, imagen Open Graph y el flag `noindex`, todo con **vista previa de cómo se ve en Google** y un **score SEO** con recomendaciones concretas.

> [!TIP]
> Los cambios se guardan en el frontmatter del post (`.mdx`) y el sitio los renderiza en el build siguiente: canonical, `og:image`, `noindex` y el título SERP. Guardá y redeployá el sitio para publicarlos.

## Dónde está

Entrá directo a **`/admin/seo-editor`** (no tiene item propio en el menú lateral).

- **Sin slug**: tabla con todos los posts (título, slug, estado, meta description).
- **Con `?slug=<slug>`**: el editor del post.

## Campos

| Campo | Efecto |
| --- | --- |
| **Título SEO** | `<title>` de la página. Si está vacío, el sitio usa `Título — Blog Comway`. Ideal: 50-60 caracteres. |
| **Meta description** | Es el campo `description` del post (fuente única). Ideal: 150-160 caracteres, máx. 180 del sitio. |
| **URL canónica** | `<link rel="canonical">`. Usala para consolidar señal si el contenido existe en más de una URL. |
| **Imagen OG** | `og:image` al compartir en redes. Si está vacía, el sitio usa la imagen hero del post. |
| **Alt OG** | Texto alternativo de la imagen OG (accesibilidad). |
| **noindex** | Si está marcado, el sitio emite `noindex` (el post sale del índice de buscadores). El score resta 30 puntos para avisarte. |

## Score y vista previa

- **Vista previa SERP**: simula el resultado de Google en vivo mientras escribís (título azul, URL, descripción gris). La URL base sale de la web configurada en la marca (`getBrand().website_url`).
- **Score (0-100)**: evalúa título (50-60c), meta (150-160c), un solo H1, ≥300 palabras, canonical, OG y keyword opcional. Cada check fallido muestra una recomendación accionable.
- **Botón "Evaluar"**: recalcula el score con los valores del formulario **sin guardar** (POST `/admin/api/seo-editor/score`).
- **Botón "Guardar"**: persiste los cambios en el frontmatter del post (POST `/admin/seo-editor/save`) y deja auditoría.

## Notas

- El **slug no se edita acá**: es el nombre del archivo `.mdx` (fuente de verdad del listado). Para renombrar, regenerar el post.
- Los drafts de base de datos tienen su propio asistente de SEO; este editor cubre los posts publicados del blog (archivos MDX del sitio).
- Permisos: las rutas usan el permiso existente `content.seo.analyze`.
