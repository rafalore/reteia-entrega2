---
title: Reteia — Guía De Estilo Visual
description: Documento vivo. Última actualización: 2026-08-04.
audience: internal
tags: [reteia, brand, guide, guia, estilo, visual]
last_verified: 2026-09-04
status: draft
---
> **Guía de estilo aprobada** con base en el logo de Reteia (R neural / grafo social en azul eléctrico #2563EB y violeta IA #7C3AED).

# Reteia — Guía de estilo visual

## 1. Paleta de colores aprobada

| Token | Uso | Hex | Notas |
|-------|-----|-----|-------|
| `--color-primary` | Botones primarios, links, acentos principales | `#2563EB` | Azul eléctrico. Transmite tecnología, confianza y IA. |
| `--color-primary-hover` | Hover de botones primarios | `#1D4ED8` | Versión más oscura del primario. |
| `--color-secondary` | Acentos secundarios, iconos, badges, gradientes | `#7C3AED` | Violeta IA. Aporta innovación y diferenciación. |
| `--color-secondary-hover` | Hover de acentos secundarios | `#6D28D9` | Versión más oscura del secundario. |
| `--color-accent` | CTAs destacados, alertas positivas, etiquetas | `#F59E0B` | Naranja cálido. Usar con moderación. |
| `--color-success` | Estados exitosos | `#10B981` | Verde esmeralda. |
| `--color-warning` | Advertencias | `#F59E0B` | Mismo que acento. |
| `--color-error` | Errores | `#EF4444` | Rojo. |
| `--color-background` | Fondo principal | `#FFFFFF` | Blanco para landing y panel. |
| `--color-surface` | Tarjetas, cards, modales | `#F8FAFC` | Off-white / gris muy claro. |
| `--color-border` | Bordes suaves | `#E2E8F0` | Gris claro. |
| `--color-text` | Texto principal | `#1E293B` | Gris oscuro. |
| `--color-text-muted` | Texto secundario | `#64748B` | Gris medio. |
| `--color-dark-bg` | Fondos oscuros (hero oscuro, footer) | `#0F172A` | Azul noche. |
| `--color-dark-text` | Texto sobre fondo oscuro | `#F8FAFC` | Blanco roto. |

### Gradientes recomendados
- **Hero / brand gradient:** `linear-gradient(135deg, #2563EB 0%, #7C3AED 100%)`
- **Subtle surface gradient:** `linear-gradient(180deg, #F8FAFC 0%, #FFFFFF 100%)`
- **Dark hero gradient:** `linear-gradient(135deg, #0F172A 0%, #1E1B4B 100%)`

## 2. Tipografía (propuesta)

### Headings
- **Inter** o **Sora** (sans-serif moderna)
- Peso: 600–700
- Tamaños: `h1` 48px / `h2` 36px / `h3` 24px / `h4` 18px

### Body
- **Inter**
- Peso: 400–500
- Tamaño base: 16px
- Interlineado: 1.6

### UI / Monospace
- **Inter** para UI
- **JetBrains Mono** o **Fira Code** para snippets técnicos

## 3. Principios de layout

- **Grid:** 12 columnas, max-width 1280px, padding lateral 24px (móvil) / 48px (desktop).
- **Espaciado:** escala 4px/8px (`space-1` = 4px, `space-2` = 8px, etc.).
- **Bordes redondeados:** 8px para botones y cards, 12px para modales, 9999px para pills.
- **Sombras:** sutiles, solo para cards elevadas (`0 4px 6px -1px rgba(0,0,0,0.05)`).

## 4. Botones

### Primary
- Fondo: `--color-primary`
- Texto: blanco
- Hover: `--color-primary-hover`
- Padding: 12px 24px
- Border-radius: 8px

### Secondary
- Fondo: transparente
- Borde: 1px `--color-primary`
- Texto: `--color-primary`
- Hover: fondo `--color-primary` con texto blanco

### Accent
- Fondo: `--color-accent`
- Texto: `--color-dark-text`
- Hover: oscurecer 10%

## 5. Iconografía

- Estilo: línea, 2px stroke, esquinas redondeadas.
- Set recomendado: Lucide, Heroicons o Phosphor.
- Tamaños: 16px (UI), 20px (botones), 24px (features), 48px (hero).

## 6. Ilustraciones / fotografía

- Preferir fotografía real de equipos de trabajo y dashboards en contexto.
- Evitar ilustraciones de stock genéricas (personas sonriendo con laptops).
- Si se usan mockups de UI, deben mostrar el panel real de Reteia.

## 7. Accesibilidad

- Contraste mínimo 4.5:1 para texto.
- Estados focus visibles en todos los elementos interactivos.
- Imágenes con alt text descriptivo.
- Animaciones respetando `prefers-reduced-motion`.

## 8. Aplicaciones

- **Landing page:** hero con fondo claro o degradado muy sutil, cards de features en `--color-surface`.
- **Panel:** fondo blanco, navegación lateral oscura (`--color-dark-bg`), acentos en `--color-secondary`.
- **Emails:** fondo blanco, tipografía Inter, botones primary.
- **Redes sociales:** icono + slogan, colores primario/secundario.

---

*Documento vivo. Última actualización: 2026-08-04.*
