---
title: NAME
description: approvals.ts — approvals.ts - Bandeja de aprobaciones HITL del runtime agentico v2 (CW-96).
audience: developer
tags: [man, pages, approvals]
last_verified: 2026-09-21
status: draft
---
# NAME

approvals.ts — approvals.ts - Bandeja de aprobaciones HITL del runtime agentico v2 (CW-96).

# SYNOPSIS

```ts
import { ... } from './approvals';
```

# DESCRIPTION

approvals.ts - Bandeja de aprobaciones HITL del runtime agentico v2 (CW-96).

Listado "bandeja" de los gates de aprobacion que estan esperando una
decision humana: para cada corrida del tenant en 'awaiting_human', escanea
el log append-only (workflow_events) y expone los nodos cuyo ultimo evento
de gate (agentic.abstain reason 'approval_required' o 'approval_rejected')
no fue cerrado todavia por un agentic.node_completed posterior.

Es la unica lectura "agregada" que hace el panel sobre el log de eventos:
todo lo demas del runtime es replay por corrida. El listado es tenant-
scoped de punta a punta (listAgentRuns filtra por tenant y el blackboard se
lee con chequeo de pertenencia, CW-94).

Uso:
- Rutas /admin/agentic/approvals* (src/agentic-routes.ts).
- Badge de pendientes en la sidebar (src/views.ts).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/approvals.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
