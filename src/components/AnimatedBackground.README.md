# AnimatedBackground

Componente reutilizable de **fondo animado** para todo el sitio Comway. Extrae la
estética del Hero principal (mesh gradient + blobs + particles + grid) y la
sistematiza en variantes con distinto nivel de intensidad / capas, para mantener
identidad visual en todas las secciones sin repetir el mismo efecto.

## Uso básico

```astro
---
import AnimatedBackground from '../components/AnimatedBackground.astro';
---

<section class="relative overflow-hidden">
  <AnimatedBackground variant="hero" tint="cyan" />
  <div class="relative ...">{/* contenido */}</div>
</section>
```

> **Importante**: el `<section>` contenedor debe ser `position: relative` (o
> ancestor con stacking context) y tener `overflow: hidden` para que los blobs
> no se desborden. El contenido va con `class="relative"` para quedar por encima.

## Props

| Prop | Type | Default | Descripción |
|---|---|---|---|
| `variant` | `'hero' \| 'section' \| 'subtle' \| 'panel'` | `'section'` | Preset de capas/intensidad |
| `tint` | `'cyan' \| 'agent' \| 'mixed'` | `'cyan'` | Paleta de glow |
| `mesh` | `boolean` | según variant | Override: mostrar mesh gradient |
| `blobs` | `boolean` | según variant | Override: mostrar blobs flotantes |
| `particles` | `boolean` | según variant | Override: mostrar canvas de partículas |
| `grid` | `boolean` | según variant | Override: mostrar grid |
| `intensity` | `0..100` | según variant | Override: opacity general |
| `fixed` | `boolean` | `false` | `position: fixed` (para fondo de página entera) |

## Tabla de variantes

| variant   | mesh | blobs | particles | grid | intensity | uso típico |
|-----------|:----:|:-----:|:---------:|:----:|:---------:|---|
| `hero`    | si   | si    | si        | si   | 100       | Hero principal del home, FinalCTA |
| `section` | si   | si    | no        | si   | 70        | Pillars, About, WhatWeDo, Innovation, Cases |
| `subtle`  | si   | no    | no        | si   | 30        | Footer, secciones de transición |
| `panel`   | no   | no    | no        | si   | 20        | Cards/paneles internos |

**Regla**: solo un `variant="hero"` por página (el canvas de partículas es el más
caro). Las demás secciones usan `section` o más bajo.

## Tabla de tints

| tint   | Color base                | Uso recomendado |
|--------|---------------------------|---|
| `cyan` | `#00FFFF` / `#1E90FF`    | Default — telco, signal, paleta principal |
| `agent`| `#A855F7` (violeta IA)   | Secciones IA / Innovation / Agentes |
| `mixed`| Cyan + violeta            | Transiciones, hero CTA final |

## Performance

### Optimizaciones implementadas

- **Canvas particles**: solo en `variant=hero`. Throttle a **30 FPS** (vs 60).
  Pause automático cuando off-screen via `IntersectionObserver`. Pause total si
  `prefers-reduced-motion: reduce`.
- **Blobs**: animados con CSS puro (`@keyframes` + `transform: translate3d`),
  100% GPU-friendly. `filter: blur(60px)` con `will-change: transform`.
- **Mesh gradient**: `radial-gradient` en CSS sobre `background-size: 120%` con
  animación lenta de `background-position` (30s).
- **Grid**: CSS background-image con animation `cw-grid-drift` (60s linear).
- **Container**: `contain: layout paint style` para aislar repaints.
- **Cleanup**: cancela rAF en `astro:before-swap` (View Transitions).

### Bundle size

- **CSS**: ~4 KB (incluido en cada uso, dedup vía Astro).
- **JS canvas**: ~3 KB inline (solo se ejecuta si hay canvas con
  `data-cw-particles`). Singleton via `window.__cwBgInit`.

### Reglas de oro

1. **Un solo `variant=hero`** por página (canvas pesado).
2. Si una sección ya tiene fondo solid (e.g. LogoMarquee paper), **no aplicar**
   AnimatedBackground por debajo (queda tapado y desperdicia render).
3. Para fondo global de página (capa fixed), usar `<AnimatedBackground variant="section" fixed />`
   con `z-index: -1` en el body.

## Accesibilidad

- Todas las animaciones se desactivan en `prefers-reduced-motion: reduce`:
  - Mesh shift → estático
  - Blobs → estáticos
  - Grid → estático
  - Particles canvas → `display: none`
- Wrapper marcado con `aria-hidden="true"` y `pointer-events: none`.

## Aplicado en

- `HeroV2.astro` → `variant="hero"` `tint="cyan"`
- `PillarsV2.astro` → `variant="section"` `tint="cyan"`
- `AboutHomeSection.astro` → `variant="section"` `tint="mixed"`
- `InnovationV2.astro` → `variant="section"` `tint="agent"` (violeta IA)
- `CasesSection.astro` → `variant="section"` `tint="cyan"`
- `FinalCTA.astro` → `variant="hero"` `tint="mixed"` (cierre impactante)
- `CountryFooter.astro` → `variant="subtle"` `tint="cyan"`

> **No aplicado en**: `Header.astro` (ya tiene `backdrop-blur`),
> `PartnersMarquee` / `BrandsMarquee` (fondo paper solid del LogoMarquee).

## Cómo extender con nuevas variantes

1. En el bloque `defaults` (frontmatter del componente), agregar entrada nueva:
   ```ts
   const defaults = {
     ...
     mynew: { mesh: true, blobs: false, particles: false, grid: true, intensity: 50 },
   };
   ```
2. Agregar el tipo en la interfaz `Props.variant`.
3. (Opcional) Agregar reglas CSS específicas con `.cw-bg-variant-mynew { ... }`.

## Cómo agregar un tint nuevo

1. Crear bloque `.cw-bg-tint-mycolor { --cw-glow-1: ...; --cw-glow-2: ...; --cw-blob-1: ...; ... }` en `<style>`.
2. Agregar el tipo en la interfaz `Props.tint`.
3. Documentar el caso de uso en este README.
