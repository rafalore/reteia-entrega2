---
title: Guía De Accesibilidad WCAG 2.2 AA — Reteia
description: Esta guía documenta las mejoras de accesibilidad implementadas en el panel de Reteia para cumplir con las pautas WCAG 2.2 nivel AA. Incluye:
audience: user
tags: [guides, auditoria, wcag, guia, accesibilidad, aa]
last_verified: 2026-11-12
status: draft
---
# Guía de accesibilidad WCAG 2.2 AA — Reteia

> Versión: 1.0 — Agosto 2026  
> Producto: **Reteia**  
> Destinatarios: administradores, desarrolladores y responsables de cumplimiento.

> [!TIP]
> Para auditar con teclado, navegá cualquier pantalla usando solo `Tab`, `Shift+Tab` y `Enter`: todo lo accesible con mouse debe poder alcanzarse y activarse así.

---

## 1. Objetivo

Esta guía documenta las mejoras de accesibilidad implementadas en el panel de Reteia para cumplir con las pautas **WCAG 2.2 nivel AA**. Incluye:

- Cómo funciona el auditor automático.
- Qué correcciones aplican a todas las páginas.
- Cómo interpretar el reporte generado.
- Buenas prácticas para mantener la accesibilidad al agregar nuevas pantallas.

---

## 2. Mejoras generales aplicadas

### 2.1 Enlace "Saltar al contenido principal"

Al apretar `Tab` en cualquier página, el primer elemento enfocable es un enlace oculto visualmente que dice **"Saltar al contenido principal"**. Al activarlo, el foco se mueve directamente al `<main>` de la página, evitando que usuarios de teclado recorran todo el menú lateral.

### 2.2 Indicadores de foco visibles

Todos los enlaces, botones, campos de formulario y elementos enfocables muestran un contorno de color cian (`--cyan`) de **3 px** con desplazamiento de **2 px** al navegar con teclado (`:focus-visible`).

### 2.3 Regiones ARIA live

Existe una región oculta `aria-live="polite"` que los scripts usan para anunciar cambios dinámicos a lectores de pantalla (por ejemplo, resultados de búsqueda, errores de formulario o notificaciones).

### 2.4 Etiquetas asociadas a los campos

El formulario de login ahora vincula cada `<label>` con su `<input>` mediante los atributos `for` e `id`. Esto permite que los lectores de pantalla anuncien correctamente el propósito de cada campo.

### 2.5 Trampa de foco en la búsqueda global

La ventana modal de búsqueda global (`Ctrl+K`) atrapa el foco del teclado. Al llegar al último elemento enfocable y seguir con `Tab`, el foco vuelve al primero. Se cierra con `Escape` o haciendo clic fuera del cuadro.

### 2.6 Respeto a preferencias de movimiento

Si el usuario configuró **reducir movimiento** en su sistema operativo (`prefers-reduced-motion: reduce`), el panel desactiva las animaciones y transiciones.

---

## 3. Ejecutar el auditor de accesibilidad

El auditor utiliza **Playwright** e inyecta **axe-core** para analizar las rutas principales del panel.

### 3.1 Requisitos

- El panel debe estar corriendo (por ejemplo `bun run dev`).
- Tener una cuenta de prueba con acceso a `/admin`.

### 3.2 Comando

```bash
cd /home/claude/comway-FINAL/panel
TEST_PANEL_URL=http://localhost:4322 \
PANEL_TEST_USER=admin@example.com \
PANEL_TEST_PASS=tu-contraseña \
bun run accessibility-audit
```

### 3.3 Rutas escaneadas

| Ruta | Nombre |
|------|--------|
| `/admin/login` | Login |
| `/admin` | Panel de control |
| `/admin/help` | Centro de ayuda |
| `/admin/settings-panel` | Panel de configuración |
| `/admin/settings` | Ajustes LLM |
| `/admin/webhooks` | Webhooks |
| `/admin/generate` | Generar contenido |
| `/admin/review` | Revisar borradores |
| `/admin/social/calendar` | Calendario editorial |
| `/admin/community` | Canales y conexiones |

### 3.4 Reporte

El script genera `reports/accessibility-audit.json` con:

- Fecha de generación.
- Cantidad de violaciones por ruta.
- Detalles de cada problema (regla WCAG, impacto, selector).
- Resumen final `pass: true/false`.

Si encuentra violaciones, el script termina con código de error `1` para facilitar la integración con CI/CD.

---

## 4. Tests de regresión

Los helpers de accesibilidad tienen tests unitarios en:

```
src/accessibility.test.ts
```

Para ejecutarlos:

```bash
cd /home/claude/comway-FINAL/panel
bun test src/accessibility.test.ts
```

Cobertura:

- Generación de skip links.
- Regiones ARIA live.
- Asociación automática de etiquetas huérfanas.
- Detección de campos que dependen solo del placeholder.
- Selector de elementos enfocables.

---

## 5. Cómo mantener la accesibilidad al agregar funciones

1. **Usar etiquetas explícitas**: cada `<input>`, `<select>` y `<textarea>` debe tener un `<label for="id">` asociado, o bien `aria-label` / `aria-labelledby`.
2. **No usar placeholder como única etiqueta**: el placeholder desaparece al escribir y no siempre se lee bien.
3. **Mantener el foco visible**: no eliminar el `outline` sin reemplazarlo por un indicador de foco accesible.
4. **Gestionar modales correctamente**: usar `role="dialog"`, `aria-modal="true"`, y atrapar el foco dentro del modal.
5. **Anunciar cambios dinámicos**: usar la región live global (`#global-announcer`) para mensajes importantes.
6. **Probar con teclado**: todas las acciones deben poder realizarse con `Tab`, `Enter`, `Espacio` y `Escape`.
7. **Ejecutar el auditor antes de entregar**: correr `bun run accessibility-audit` y corregir violaciones críticas.

---

## 6. Referencias

- [WCAG 2.2 — W3C](https://www.w3.org/WAI/WCAG22/quickref/)
- [axe-core — Deque](https://github.com/dequelabs/axe-core)
- `src/accessibility.ts` — helpers y utilidades.
- `scripts/accessibility-audit.ts` — auditor con Playwright.
- `public/css/accessibility.css` — estilos de accesibilidad globales.
