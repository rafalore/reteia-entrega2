---
id: CW-92
title: 'F3: Supervisor + niveles de autonomia 0-2'
status: Done
assignee: []
created_date: '2026-09-15 22:27'
updated_date: '2026-09-16 03:38'
labels:
  - agents
milestone: in-progress
dependencies:
  - CW-89
ordinal: 91000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
GOAL-DRIVEN con wizard de FORMULARIO GUIADO (canal, cantidad, fechas, tono; decision owner). Supervisor (LLM del tenant, flag premium por tenant) puede HACER PREGUNTAS al usuario si falta info (modo dialogo) antes de planificar. Genera plan JSON validado por Zod -> grafo dinamico. Handoff como tool tipada ({handoff_to, payload}). Routing condicional. Goals concurrentes con limite y cola. Edicion manual del plan siempre habilitada.
<!-- SECTION:DESCRIPTION:END -->
