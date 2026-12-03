---
id: CW-15
title: 'Excision ops/fleet: system-console, telemetry, scheduler, license-server'
status: Done
assignee: []
created_date: '2026-09-08 23:44'
updated_date: '2026-09-09 00:58'
labels:
  - tech-debt
milestone: m-0
dependencies: []
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Orden del dueno (2026-09-06): borrar license-server/, src/ops*.ts, src/system-console*.ts, src/telemetry.ts, src/scheduler.ts y vistas/nav/help/tests asociados; server-settings queda solo releases/updates. ATENCION: docs-automation (2026-09-06) cableo botones one-click en system-console-routes.ts, y S9 cableo step-up en ops flows — confirmar alcance real antes de borrar.
<!-- SECTION:DESCRIPTION:END -->

## Comments

<!-- COMMENTS:BEGIN -->
created: 2026-09-09 00:58
---
Excisión de restos ops/fleet completada. Eliminados: guías SYSTEM_CONSOLE.md y OPS_DASHBOARD.md, man-pages ops/ops-routes/scheduler/telemetry, directorio docs/license-server/ (6 archivos), entrada muerta del nav en src/views.ts y src/ops-routes.ts de defaultRouteFiles en src/api-docs.ts. Actualizados índices (guides/INDEX, docs/INDEX, README, OBSIDIAN_VAULT, man-pages/index), ASISTENTE_DOCUMENTACION.md (fuera sección Automatización — su UI one-click murió con system-console-routes.ts), LICENSE_MANAGEMENT.md, SERVER_SETTINGS.md, ROUTE_MAPs, COVERAGE_MATRIX, API_REFERENCE.md y openapi.json regenerados, MANUAL.md, y docs reseller/ (INDEX, CLIENTES, SETUP, SOPORTE — quedan refs a flujos excisos pendientes de decisión del dueño). generate-man-pages.ts: path de salida corregido pero NO regenerado (divergencia pre-existente). Verificación: bunx tsc --noEmit limpio; bun test 1510 pass / 0 fail (138 archivos), idéntico al baseline. Sin git commit.
---
<!-- COMMENTS:END -->
