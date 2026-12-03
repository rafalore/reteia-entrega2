---
title: Accesibilidad (WCAG 2.2 AA)
description: Auditoría de accesibilidad del panel — cómo correr el runner automatizado, qué reglas se verifican sin browser y qué GAPs quedan para validación humana.
audience: developer
tags: [guides, accesibilidad, wcag, qa]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Guía técnica de la auditoría WCAG 2.2 AA del panel Reteia: runner automatizado server-side, reglas cubiertas y GAPs que solo una revisión humana puede cerrar.

# Accesibilidad (WCAG 2.2 AA)

El panel cumple con **WCAG 2.2 nivel AA** en todo el chrome administrativo (`src/views.ts`) y las vistas auditadas. La verificación tiene dos capas: checks automatizados sobre el HTML renderizado server-side y una lista corta de GAPs que requieren interacción humana.

## Correr la auditoría

```bash
bun scripts/a11y-audit.ts
```

El runner:

1. Copia `database/panel-test.db` a un archivo temporal (`data/a11y-audit-<pid>.db`) y apunta `DATABASE_PATH` / `RETEIA_ENV_PATH` a él **antes** de importar cualquier módulo del panel: la base de producción nunca se toca.
2. Renderiza 10 páginas representativas server-side (login, dashboard, composer, calendario con un ítem, módulos, settings, SEO editor, compliance, test-report, wizard) y corre los checks puros de `src/a11y-checks.ts` sobre cada documento.
3. Imprime el resumen por página y escribe el reporte completo en `data/a11y-audit.json` (directorio ignorado por git, igual que `data/test-report.json`).

Estado actual: **0 violaciones** en las 10 páginas (antes del ciclo de fixes había 97: 20 A/AA + 77 best-practice).

## Qué verifica lo automatizado

Cada check es una función pura `(html) => A11yViolation[]` en `src/a11y-checks.ts`, sin dependencias de DOM ni red:

| Regla | WCAG | Qué detecta |
|---|---|---|
| `checkHtmlLang` | 3.1.1 A | `<html lang>` ausente. |
| `checkTitle` | 2.4.2 A | `<title>` vacío o ausente. |
| `checkViewport` | 1.4.10 AA | Meta viewport ausente (reflow). |
| `checkSkipLink` | 2.4.1 A | Skip link cuyo target `#main-content` no existe. |
| `checkMainLandmark` | 1.3.1 A | Ausencia de `<main>`. |
| `checkImgAlt` | 1.1.1 A | `<img>` sin `alt` (vacío = decorativo, OK). |
| `checkFormControlLabels` | 1.3.1 A | Controles sin label (acepta `for/id` y label envolvente; salta hidden/submit/button/reset/image). |
| `checkPlaceholderOnlyLabels` | 3.3.2 A | Inputs que dependen solo del `placeholder`. |
| `checkTabindex` | 2.4.3 A | `tabindex` > 0. |
| `checkDuplicateIds` | 4.1.1 A | Ids duplicados (ignora `data-id`). |
| `checkAriaRoles` | 1.3.1 A | Roles ARIA 1.2 inválidos. |
| `checkTableHeaders` | 1.3.1 A | Tablas de datos sin `<th>`. |
| `checkHeadingStructure` | 1.3.1 A | Saltos de nivel de heading > 1 y `h1` ausente cuando hay headings. |
| `checkAutofocus` | 2.4.3 A | Atributo `autofocus`. |
| `checkLinkText` | 2.4.4 A | Textos genéricos de link ("click aquí", "más info", etc.). |
| `checkFormSubmit` | 3.2.1 A | Forms sin control submit. |
| `checkInlineHandlers` | BP | Handlers `on*` inline — además de mala práctica, **quedan bloqueados por el CSP** (`script-src 'self' 'nonce-…'` sin `'unsafe-inline'`), así que migrarlos a delegación restaura funcionalidad rota. |

Los tests en `src/a11y-audit.test.ts` (41 tests) cubren cada check con fixtures positivo/negativo y pinean las páginas reales renderizadas (login, dashboard, calendario con ítem, composer) a 0 violaciones para detectar regresiones en CI.

## Fixes estructurales del ciclo 2026-10-20

- **Labels asociados app-wide**: `layout()` pasa el contenido por `associateLabels()` (`src/accessibility.ts`), que empareja labels sueltos con su control vía `for`/`id` (ids generados `a11y-<ts>-<n>`, no asumir valores exactos).
- **Handlers inline → delegación** (CSP los bloqueaba en producción):
  - Botón "reiniciar tour" del sidebar → `data-tour-restart` + listener global (`src/views.ts`).
  - Calendario: celdas `ondragover`/`ondrop`, botones `setCalView`, y tarjetas `cal-item` (`ondragstart`/`ondragend`/`onkeydown`) → delegación a nivel grid; `calDragStart`/`calKeyDown` resuelven la tarjeta con `closest('.cal-item')`.
  - Settings LLM: `onchange` de proveedor/modelo y `onerror` del logo → listeners reales + captura `document` con `useCapture` para el fallback de imagen.
- **Login**: eliminado `autofocus` (2.4.3).
- **Composer**: labels for/id generados en los 13 controles huérfanos y placeholders duplicados como única indicación.

## GAPs — qué NO verifica lo automatizado

Estos puntos WCAG 2.2 AA requieren browser real y/o usuarios; el runner no los cubre:

- **2.4.7 / 2.4.11 Focus**: orden y visibilidad del foco en navegación real (el CSS `:focus-visible` existe, pero no se computa).
- **1.4.3 / 1.4.6 Contraste**: los tokens de color están diseñados light-first, pero el ratio nunca se calcula sobre el render.
- **4.1.2 / 4.1.3 con AT**: comportamiento con lector de pantalla real (NVDA/VoiceOver) de los live regions, el calendario drag & drop por teclado y el skip link.
- **2.5.x / 3.2.x interacción**: gestos, tamaño de target (24×24 CSS px) y cambios de contexto solo se validan manualmente.
- **Contenido dinámico**: el audit renderiza estados seedeados; estados vacíos de error, toasts y resultados de búsqueda no están en las 10 páginas.

> [!NOTE]
> Para cerrar los GAPs: pasada manual con teclado (Tab completo por página), NVDA o VoiceOver sobre login/dashboard/calendario, y un chequeo de contraste con las DevTools del browser sobre las vistas clave.
