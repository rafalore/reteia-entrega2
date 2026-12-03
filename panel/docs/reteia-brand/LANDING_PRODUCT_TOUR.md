---
title: Reteia — Landing Product Tour (CW-16)
description: Documentación de la demo interactiva (tour click-through) embebida en la landing de Reteia (/reteia y /reteia/en). Cómo está implementada y cómo actualizar sus datos de muestra.
audience: internal
tags: [reteia, brand, landing, demo, product-tour]
last_verified: 2026-09-21
status: draft
---

# Reteia — Landing Product Tour (CW-16)

Sección **"Probá el producto" / "Try the product"** de la landing comercial: un tour
interactivo embebido que recorre las pantallas principales del panel con datos de
muestra. 100% client-side (el sitio es estático, sin backend), sin librerías externas
ni iframes.

## Ubicación

- Componente: `src/components/ReteiaProductTour.astro` (única fuente, ES/EN vía prop `lang`).
- Montaje: `src/pages/reteia.astro` y `src/pages/reteia/en.astro`, insertado **antes
  de la sección de CTA final** (después de FAQ), con `lang="es"` / `lang="en"`.
- `id` de la sección: `#product-tour` (no está en el nav del header).

## Qué muestra (5 pasos)

1. **Calendario editorial** — grilla mensual con publicaciones y lista de posts programados.
2. **Generación con IA** — prompt de ejemplo, post generado, chips de red y mini-KPIs.
3. **Aprobación humana (HITL)** — bandeja con 3 ítems pendientes; los botones
   Aprobar/Rechazar sí funcionan (cambian el estado del ítem, solo en el cliente).
4. **Métricas** — KPIs de alcance/interacción/seguidores + gráfico de barras semanal.
5. **Publicación multi-red** — cola de publicación con estados (publicado/programado/reintentando).

## Cómo se navega

- Botones **Anterior/Siguiente** (Back/Next) con estados `disabled` en los extremos.
- **Dots** (5) para saltar a un paso directo (`aria-current="step"` en el activo).
- **Teclado:** flechas ← → cuando el foco está dentro de la región del tour
  (`role="region"`, `tabindex="0"`).
- Contador **"Paso X de Y"** con `aria-live="polite"`.
- Badge visible **"Datos de ejemplo" / "Sample data"** siempre presente.

## Implementación

- Todo el contenido de muestra es **HTML estático** dentro del componente; el
  `<script>` inline (Astro lo inyecta como `type="module"`, deferred) solo alterna
  `hidden` entre pasos. ~2.3 KB sin minificar (~1.5 KB minificado inline).
- Estilos scoped del componente con tokens `--rt-*` de `src/styles/reteia-base.css`.
  Ojo: los triplets tipo `--rt-white-rgb` se componen como
  `rgb(var(--rt-white-rgb) / 0.18)` — la sintaxis legacy
  `rgba(var(--rt-white-rgb), 0.18)` es **inválida** y la declaración se descarta
  (bug conocido que afecta también a `ReteiaLayout.astro`, ver abajo).
- Accesibilidad: botones con `aria-label`, focus-visible con outline del DS,
  `prefers-reduced-motion` heredado del layout. Gráfico de barras con `role="img"`
  y `aria-label`.
- Sin CLS: el área de pantalla tiene `min-h` reservado y los pasos posteriores al
  primero ya nacen `hidden`.

## Cómo actualizar los datos de muestra

- **Copy de pasos** (títulos, textos, bullets, botones): objeto `copy` en el
  frontmatter del componente, claves `es` y `en`. Mantener ambas idiomas en sync.
- **Contenido de las pantallas** (posts, métricas, estados): bloques
  `[data-tour-step]` en el template; textos ES/EN inline con `lang === 'es' ? … : …`.
- **Agregar/quitar un paso:** agregar la entrada en `copy[lang].steps` (info) y su
  bloque `[data-tour-step]` (pantalla). Dots, contador y teclado se ajustan solos
  (todo se deriva de `querySelectorAll`).
- No hace falta tocar el `<script>` salvo que cambien los hooks `data-*`.

## Verificación

- `bun run build` (157 páginas baseline).
- Overflow responsive: `node scripts/measure-overflow.cjs <url>` a 375px
  (el overflow de 384px documentWidth es **preexistente** en producción, no del tour).
- Smoke rápido con Playwright: contar `[data-tour-dot]` (=5), focus + ArrowRight
  avanza el contador, click en dot 5 lleva a "Paso 5 de 5".

## Deuda conocida (fuera de scope CW-16)

`src/layouts/ReteiaLayout.astro` y `src/pages/reteia*.astro` usan en varios lugares
`rgba(var(--rt-*-rgb), <alpha>)`, sintaxis inválida (triplet space-separated + coma)
que los browsers descartan: bordes de header/drawer/botones quedan sin color de borde.
Afecta a todo el sitio desde CW-54. Corrección: migrar a `rgb(var(--x-rgb) / <alpha>)`.
