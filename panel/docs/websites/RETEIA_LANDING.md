---
title: Landing De Reteia
description: Página comercial del producto Reteia.
audience: internal
tags: [websites, reteia, landing]
last_verified: 2026-09-23
status: draft
---
# 🚀 Landing de Reteia

Página comercial del producto Reteia.

## Qué es

`reteia.comway.com.ar` es el landing comercial de Reteia, el sistema de gestión de redes sociales impulsado por IA.

## Secciones principales

- Hero con propuesta de valor.
- Redes sociales soportadas.
- Funcionalidades principales.
- Carrusel de proveedores de IA (OpenAI, OpenRouter, Ollama, Groq, Cerebras, DeepSeek, Qwen, APIs compatibles).
- Precios y planes.
- Demo / solicitud de contacto.
- Footer con branding de Comway.

### Navegación cruzada (2026-09-23)

- La landing de Reteia vive también bajo `comway.com.ar/reteia/` (ES) y `/reteia/en/` (EN), dentro del sitio corporativo Astro (`comway-FINAL`).
- Nav de la landing con solapa cruzada al final: **"Veneia"** → `/productos/veneia`, pedido del owner ("que en cada landing se vea el producto hermano"). Ajuste mismo día: las solapas de producto abren el **resumen embebido** (`/productos/reteia/`, `/productos/veneia/`, páginas `src/pages/{ar,py}/productos/` con header/footer corporativo) y no el landing completo, para no sacar al visitante del sitio corporativo. El CTA "Visitá el sitio" del resumen es el único acceso al landing completo.
- El nav principal del sitio corporativo (`src/components/Header.astro`) incluye las solapas **Veneia** y **Reteia** entre "IA" y "Nosotros" (desktop + drawer mobile), apuntando a `/productos/*`.

## Tecnología

- Astro
- Tailwind CSS
- Responsive / PWA-ready
- Desplegado en `public_html/reteia/` dentro de comway.com.ar

## Actualización

1. Editá los archivos fuente del landing.
2. Ejecutá el build.
3. Desplegá con [[BUILD_AND_DEPLOY]] seleccionando `comway.com.ar/reteia`.

## Notas de implementación

- Los logos del carrusel de proveedores de IA se incrustan como SVG inline (no como `<img>`) usando `readFileSync` en el frontmatter de Astro. Esto evita problemas de renderizado con assets estáticos y permite forzar el color blanco sobre el fondo oscuro del carrusel.
- El hero usa altura mínima relajada (`min-h-0`) y márgenes reducidos en mobile para evitar espacios vacíos en la primera pantalla.
- Todas las secciones del landing usan padding vertical mínimo (`pt-1 pb-0 sm:pt-2 sm:pb-0 ...`) y márgenes/gaps internos reducidos para eliminar espacios vacíos entre secciones.
- Al deployar cambios de estilo del landing, sincronizar siempre `dist/_astro/` junto con `dist/reteia/` para que los assets hasheados sean consistentes.

## Véase también

- [[COMWAY_WEBSITE]] — sitio corporativo.
- [[BRAND_SETUP]] — configuración de marca.
