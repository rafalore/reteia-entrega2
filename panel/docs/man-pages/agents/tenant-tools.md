---
title: NAME
description: tenant-tools.ts — tenant-tools.ts - Tools agénticas de gestión de tenants (CW-108).
audience: developer
tags: [man, pages, tenant, tools]
last_verified: 2026-09-21
status: draft
---
# NAME

tenant-tools.ts — tenant-tools.ts - Tools agénticas de gestión de tenants (CW-108).

# SYNOPSIS

```ts
import { ... } from './tenant-tools';
```

# DESCRIPTION

tenant-tools.ts - Tools agénticas de gestión de tenants (CW-108).

Expone el ABM de tenants del dueño como tools ejecutables del runtime
agentico (nodos tool_mcp del plan de goals): list_tenants, tenant_get,
create_tenant, update_tenant, suspend_tenant y reactivate_tenant. Operan
sobre el MISMO mecanismo que las rutas manuales del dueño (src/tenants.ts):
no hay un sistema paralelo.

Guardrails (mismas cualidades que el resto del runtime: opt-in, HITL, audit,
aislamiento fail-closed):
- Tenant 'default' (instalacion del dueno): deny-list dura para suspend.
El agente NO puede suspender la propia instalacion.
- Acciones protegidas (create_tenant, suspend_tenant, reactivate_tenant):
el agente solo puede PROPONER el cambio. La propuesta frena en el gate
HITL (bandeja /admin/agentic/approvals) y el efecto real se aplica recien
cuando un humano aprueba (applyTenantProposal).
- update_tenant: la regla es que solo toca metadata no sensible (name y
partner_id), igual que la edicion manual. Si el plan pide cambiar plan,
limites o estado, la tool lo rechaza y remite a suspend_tenant /
reactivate_tenant (estado) o a entitlements (plan/limites): esas vias son
las que tienen gate humano o viven fuera del panel.
- Lecturas (list_tenants, tenant_get): estandar, pero con aislamiento
fail-closed: una corrida de un tenant que no es 'default' solo ve su
propio tenant (ni lista ni detalle de ajenos). El dueño (corrida en
'default') ve todo.
- Baseline minimo al crear: crear un tenant NO toca feature_overrides (los
toggles son por instancia): el tenant nuevo arranca con el nucleo de 8
siempre activo y el resto segun los toggles globales (los default-OFF
siguen OFF). La activacion progresiva se hace desde Configurar → Modulos
o el wizard /admin/wizard/modules, igual para todos los tenants.
- Todo cambio aplicado se loguea (logger.info + evento de auditoria en la
ruta de aprobacion) con actor y resultado.

No toca el contrato del plan (goals.ts), el orchestrator v2 ni triggers:
tool_mcp ya existia en el catalogo con config libre; estas tools solo
despachan por nombre dentro del executor default.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/tenant-tools.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
