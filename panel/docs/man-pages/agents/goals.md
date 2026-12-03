---
title: NAME
description: goals.ts — goals.ts - Modelo de goals + planner con validacion Zod + dialogo del
audience: developer
tags: [man, pages, goals]
last_verified: 2026-09-21
status: draft
---
# NAME

goals.ts — goals.ts - Modelo de goals + planner con validacion Zod + dialogo del

# SYNOPSIS

```ts
import { ... } from './goals';
```

# DESCRIPTION

goals.ts - Modelo de goals + planner con validacion Zod + dialogo del
supervisor (CW-92, slice 1).

Un goal es la intencion de alto nivel que el usuario define en el wizard
guiado (canal, cantidad, fechas, tono). El supervisor (LLM del tenant)
puede hacer preguntas antes de planificar; el planner devuelve un plan JSON
validado por Zod que se mapea a un grafo declarativo del orchestrator v2.

Reglas duras del contrato (BRAINSTORM §9):
- Nunca se ejecuta un plan invalido: tras 1 reintento con feedback del
error, el wizard cae a edicion manual del plan.
- El publish gate es siempre humano: los nodos publish y approval_gate se
mapean con approval 'always' sin excepcion.
- El humano manda: el plan queda persistido en plan_json y es editable en
cualquier momento antes de ejecutar.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/goals.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
