---
title: NAME
description: agentic-routes.ts — agentic-routes.ts - Rutas del wizard de goals del runtime agentico v2
audience: developer
tags: [man, pages, agentic, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

agentic-routes.ts — agentic-routes.ts - Rutas del wizard de goals del runtime agentico v2

# SYNOPSIS

```ts
import { ... } from './agentic-routes';
```

# DESCRIPTION

agentic-routes.ts - Rutas del wizard de goals del runtime agentico v2
(CW-92, slice 3).

Wires del goal model (src/agents/goals.ts) al panel admin:
GET  /admin/agentic                      -> listado de goals del tenant.
GET  /admin/agentic/new                  -> wizard guiado (canal, cantidad,
fechas, tono).
POST /admin/agentic                      -> crea el goal (draft).
GET  /admin/agentic/goals/:id            -> detalle: dialogo + plan editable.
POST /admin/agentic/goals/:id/dialogue   -> responde al supervisor (el
supervisor puede volver a
preguntar, max 3 rondas).
POST /admin/agentic/goals/:id/plan/generate -> planifica con IA (planner).
POST /admin/agentic/goals/:id/plan       -> guarda el plan editado a mano
(validado con Zod; nunca se
ejecuta un plan invalido).
POST /admin/agentic/goals/:id/execute    -> dispara la corrida contra el
orchestrator v2 (preflight
sincronico de validacion +
cupo; la corrida corre en
background).

Bandeja de aprobaciones HITL (CW-96), mismo gating doble:
GET  /admin/agentic/approvals             -> bandeja: nodos/goals pausados
esperando decision del tenant.
POST /admin/agentic/approvals/:runId/:nodeId/resolve -> aprueba o rechaza
el gate (resolveNodeApproval).
En la aprobacion, si el
artefacto es una propuesta de
servicio protegido (CW-106) o
de tenant protegido (CW-108),
applyServiceProposal /
applyTenantProposal aplican el
cambio real con actor humano.
POST /admin/agentic/approvals/:runId/:nodeId/edit    -> corrige el
artefacto a mano y cierra el
nodo (editNodeArtifact).
POST /admin/agentic/goals/:id/resume      -> reanuda la ultima corrida
pendiente del goal (resumeGoal
en background).

Gating doble (fail-closed): flag opt-in estricto agentic_runtime ON y la
feature premium del tenant. Con cualquiera de las dos apagada, la pagina
informativa manda al usuario a /admin/modules.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agentic-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
