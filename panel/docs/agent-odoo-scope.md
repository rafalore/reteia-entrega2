---
title: Agentes sobre Odoo (scope limitado y auditoría)
description: Las agentes del runtime autónomo pueden trabajar sobre Odoo solo dentro de un scope explícito (CRM, ventas y suscripciones) y cada acción —de la agente o tuya— queda en un registro de auditoría que no se puede editar ni borrar.
audience: user
tags: [guides, ai, agents, agentes, ia, odoo, auditoria, runtime]
last_verified: 2026-09-21
status: draft
---
> [!WARNING]
> Las escrituras sobre Odoo (crear oportunidades, presupuestos, cancelar suscripciones) siempre frenan en la bandeja de aprobaciones: la agente solo propone, y el cambio llega a Odoo recién cuando una persona aprueba. Y si la agente intenta usar una herramienta fuera de su scope, se abstiene y queda registrado.

# 🔎 Agentes sobre Odoo: scope limitado y auditoría

Cuando el [modo agentes autónomos](/admin/docs/guides/AGENTIC_RUNTIME.md) está activo, las agentes pueden ejecutar herramientas sobre Odoo, pero con dos candados:

- **Scope limitado (allowlist):** la agente solo puede usar herramientas de **CRM**, **ventas** y **suscripciones** que están en una lista explícita. Todo lo demás (RRHH, contabilidad, inventario, cualquier otra cosa) se rechaza de entrada: la agente se abstiene, te lo informa y la abstención queda auditada.
- **Auditoría append-only:** cada ejecución —de la agente o tuya— se guarda en un registro que **no se puede editar ni borrar** desde la app. Ves quién hizo qué, con qué argumentos (con datos personales enmascarados) y qué pasó.

## Qué puede hacer la agente

| Herramienta | Scope | Tipo |
|---|---|---|
| `crm.lead.list` / `crm.lead.get` | CRM | Lectura |
| `crm.lead.create` / `crm.lead.update` | CRM | Escritura (con aprobación) |
| `sale.quotation.list` / `sale.quotation.create` | Ventas | Lectura / Escritura (con aprobación) |
| `sale.order.list` / `sale.order.get` | Ventas | Lectura |
| `subscription.plan.list` | Suscripciones | Lectura |
| `subscription.plan.change` / `subscription.cancel` | Suscripciones | Escritura (con aprobación) |

- **Lecturas:** la agente las ejecuta directamente contra el MCP de Odoo (mismo transporte que el asistente de alta de cliente). Si Odoo no está configurado o no responde, la herramienta falla con un mensaje claro y el fallo queda auditado.
- **Escrituras:** sin tu aprobación la agente **solo propone**. La propuesta frena en **Agentes → Aprobaciones**; al aprobarla, el cambio se aplica con tu usuario como actor y queda auditado.
- **Fuera de la lista:** la agente se abstiene ("queda fuera de mi scope sobre Odoo") y la abstención se registra con scope `out_of_scope`.

## La auditoría

En **Agentes → Auditoría de agentes** (solo el dueño de la instalación) ves el registro completo, filtrable por scope, actor, resultado y fechas:

- **Actor:** `Agente` (acciones autónomas o propuestas) o `Humano: <usuario>` (aprobaciones y acciones manuales, como el paso Odoo del asistente de alta de cliente).
- **Resultado:** exitosa, error, abstención o esperando aprobación.
- **Args / resultado enmascarados:** los emails se guardan como `j***@dominio.com`, los teléfonos solo muestran los últimos 3 dígitos y las claves (`api_key`, `token`, `secret`, `password`) se reemplazan por `***`.

Ejemplo de fila (JSON persistido):

```json
{
  "id": "9c6f…",
  "tenant_id": "default",
  "run_id": "run-123",
  "goal_id": "goal-9",
  "tool": "crm.lead.create",
  "scope": "crm",
  "kind": "write",
  "args_json": "{\"name\":\"Acme\",\"email\":\"a***@acme.com\"}",
  "result_json": "{\"proposal\":{\"__kind\":\"odoo_proposal\",\"action\":\"crm.lead.create\"},\"applied\":false}",
  "result": "pending_approval",
  "actor": "agent",
  "actor_id": null,
  "created_at": "2026-09-21T07:10:00.000Z"
}
```

## Todo apagado por defecto

Estas herramientas solo existen dentro del runtime agentico: si el módulo **Modo agentes autónomos** está apagado, nada de esto corre ni se expone. La lista de herramientas permitidas es fija en el código (`panel/src/agents/odoo-tools.ts`) — no es configurable, a propósito.
