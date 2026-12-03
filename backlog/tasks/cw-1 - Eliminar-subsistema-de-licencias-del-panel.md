---
id: CW-1
title: Eliminar subsistema de licencias del panel
status: Done
assignee: []
created_date: '2026-09-08 23:43'
labels: []
milestone: m-0
dependencies: []
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Eliminados license-middleware/routes/views, ops-license-bridge, scripts de activacion y seccion de install.sh. license.ts quedo como stub activo perpetuo (tier owner). /admin/license desaparece (404). Verificado: tsc 0 errores, bun test 1560 pass, docs:validate 0 errores. Planes/tenants viven en Odoo con push MCP de entitlements.
<!-- SECTION:DESCRIPTION:END -->
