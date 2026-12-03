---
id: CW-17
title: Case-study templates + testimonios reales
status: Done
assignee: []
created_date: '2026-09-08 23:44'
labels:
  - marketing
milestone: m-0
dependencies: []
ordinal: 17000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Crear templates de casos de exito y recolectar primeros testimonios; reemplazar los logos de clientes placeholder / social proof del landing por testimonios reales.
<!-- SECTION:DESCRIPTION:END -->

## Resultado (2026-09-21)

- Nuevo `src/data/reteia-case-studies.ts`: sistema de testimonios como datos, 4 drafts (`draft: true`) de rubros variados (agencia, e-commerce, salud, real estate; nada telco/ISP) con campos es/en y badge "Ejemplo" en la UI.
- `src/pages/reteia.astro`: la sección "Casos de éxito" se oculta si el panel no tiene destacados (antes mostraba empty state); "Testimonios" hace fallback a los drafts cuando la API del panel no devuelve datos.
- `src/pages/reteia/en.astro`: testimonios hardcodeados reemplazados por el mismo data file (strings en).
- Pendiente del owner: reemplazar los drafts por testimonios reales (desde el panel, Marketing → Casos de éxito, o editando el data file con `draft: false`).
<!-- SECTION:RESULT:END -->
