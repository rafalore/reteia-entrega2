---
title: NAME
description: service-tools.ts — service-tools.ts - Tools agénticas de gestión de servicios contratados (CW-106).
audience: developer
tags: [man, pages, service, tools]
last_verified: 2026-09-21
status: draft
---
# NAME

service-tools.ts — service-tools.ts - Tools agénticas de gestión de servicios contratados (CW-106).

# SYNOPSIS

```ts
import { ... } from './service-tools';
```

# DESCRIPTION

service-tools.ts - Tools agénticas de gestión de servicios contratados (CW-106).

Expone el catálogo de módulos/servicios del panel como tools ejecutables del
runtime agentico (nodos tool_mcp del plan de goals): list_services,
service_status, enable_service y disable_service. Operan sobre el MISMO
mecanismo que los toggles manuales de Configurar → Módulos (tabla
feature_overrides via setFeatureOverride/deleteFeatureOverride de src/db):
no hay un sistema paralelo.

Guardrails (mismas cualidades que el resto del runtime: opt-in, HITL, audit):
- Servicios core (CORE_MODULES): deny-list dura. El agente NO puede
encenderlos ni apagarlos: son el mínimo usable del sistema.
- Servicios protegidos (premium o default-OFF como el runtime agentico):
el agente solo puede PROPONER el cambio. La propuesta frena en el gate
HITL (bandeja /admin/agentic/approvals) y el efecto real se aplica recien
cuando un humano aprueba (applyServiceProposal).
- Servicios standard (base, no default-OFF): el agente puede cambiarlos
directamente, igual que un humano desde Módulos.
- Todo cambio aplicado se loguea (logger.info + evento de auditoria en la
ruta de aprobación) con actor y resultado.

No toca el contrato del plan (goals.ts), el orchestrator v2 ni triggers:
tool_mcp ya existia en el catalogo con config libre; estas tools solo
despachan por nombre dentro del executor default.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/service-tools.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
