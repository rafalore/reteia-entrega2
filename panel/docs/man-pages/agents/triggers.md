---
title: NAME
description: triggers.ts — triggers.ts - Modelo de triggers + validacion Zod + CRUD (CW-93, slice 1).
audience: developer
tags: [man, pages, triggers]
last_verified: 2026-09-21
status: draft
---
# NAME

triggers.ts — triggers.ts - Modelo de triggers + validacion Zod + CRUD (CW-93, slice 1).

# SYNOPSIS

```ts
import { ... } from './triggers';
```

# DESCRIPTION

triggers.ts - Modelo de triggers + validacion Zod + CRUD (CW-93, slice 1).

Un trigger conecta un evento (webhook entrante, cron, mensaje de bandeja,
poll de RSS) con un goal: cuando el evento llega, el motor (trigger-engine,
slice 2) aplica los guardrails y dispara la ejecucion del goal.

Reglas duras del contrato (CW-93):
- Cada tipo de trigger tiene feature flag propia OFF-by-default
(agentic_trigger_<tipo>): sin override explicito no dispara nada.
- Tres niveles de autonomia: 0 = el disparo queda esperando tu confirmacion;
1 (default) = dispara solo pero todo paso sensible frena en humano (HITL);
2 = opt-in explicito, solo auto-aprueba acciones INTERNAS (publish y
approval_gate quedan siempre humanos, sin excepcion).
- Deny-list por trigger: tipos de paso que ese trigger jamas puede ejecutar.
Se chequea contra el plan del goal en cada disparo (el plan es editable,
asi que se valida siempre, no al guardar).
- Aislamiento por tenant: un trigger solo dispara goals de su tenant.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/triggers.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
