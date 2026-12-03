---
title: Gestión de tenants por agentes
description: Cómo los agentes de IA del runtime pueden proponer altas, suspensiones y reactivaciones de empresas (tenants), qué cambios frenan siempre en la bandeja de aprobaciones y por qué la instalación propia es intocable.
audience: user
tags: [guides, tenants, empresas, agents, agentes, ia, aprobaciones, hitl]
last_verified: 2026-11-12
status: draft
---
> [!WARNING]
> Ningún agente crea, suspende o reactiva una empresa por su cuenta. Esas acciones **siempre frenan en la bandeja de aprobaciones** hasta que una persona decida. Todo queda auditado con quién aprobó.

# 🏢 Gestión de tenants por agentes

Un **tenant** es el espacio de trabajo de una empresa cliente. El dueño de la plataforma los administra en **Plataforma → Empresas** (`/admin/tenants`): alta, edición de nombre/partner, suspensión y reactivación. Nunca se borran físicamente: una empresa suspendida conserva sus datos y puede volver a activarse.

El [modo agentes autónomos](/admin/docs/guides/AGENTIC_RUNTIME.md) puede encargarse de esta gestión como parte de un goal: por ejemplo, "date de alta a las empresas nuevas del alta masiva". Las tools que usa son las mismas reglas del ABM manual — no hay un sistema paralelo.

## Qué puede hacer un agente

| Tool | Qué hace | Frena en humano |
|---|---|---|
| `list_tenants` | Lista las empresas existentes. | No |
| `tenant_get` | Muestra el detalle de una empresa. | No |
| `update_tenant` | Cambia nombre o partner (metadata no sensible). | No |
| `create_tenant` | Da de alta una empresa nueva. | **Sí, siempre** |
| `suspend_tenant` | Suspende una empresa (sus usuarios pierden acceso, los datos quedan guardados). | **Sí, siempre** |
| `reactivate_tenant` | Reactiva una empresa suspendida. | **Sí, siempre** |

## Las reglas de seguridad

- **Creación, suspensión y reactivación son propuestas.** El agente prepara el cambio y la corrida se pausa. En la bandeja (**Agentes → Aprobaciones**, `/admin/agentic/approvals`) ves la propuesta con todos sus datos; al aprobarla se aplica de verdad y queda registrado quién decidió. Si la rechazás, no pasa nada.
- **Tu propia instalación es intocable.** El tenant `default` (la tuya) no se puede suspender ni por agentes ni por nadie: el sistema lo rechaza de entrada.
- **Aislamiento entre empresas.** Una corrida que corre para un tenant que no es el `default` solo ve y toca su propia empresa: no puede listar ni modificar ajenas. Si un plan intenta cruzar de empresa, la tool corta con un error de aislamiento. Además, los cambios de funciones que un agente de una empresa cliente proponga nunca se aplican directo: como no es el dueño, todo toggle (incluso los estándar) se convierte en propuesta que frena en la bandeja del dueño, y el runtime rechaza por dentro cualquier intento de reanudar o editar la corrida de otra empresa declarando otro tenant. La base lo refuerza a bajo nivel (CW-132): las escrituras run-scoped (blackboard, log de eventos, memoria de aprobaciones y contador de llamadas LLM) rechazan con `Cross-tenant write denied` si la corrida pertenece a otra empresa, así que ni un caller interno confundido puede inyectar artefactos, eventos o consumo presupuestario en la corrida ajena.
- **Estado, plan y límites no se tocan por acá.** Si el plan pide cambiar el estado de una empresa, la herramienta remite a suspender o reactivar (que tienen gate humano). Los planes y límites se administran en Odoo.

## Qué funciones tiene una empresa nueva

Ninguna más de la cuenta: al crear un tenant **no** se encienden funciones. Queda con el núcleo de 8 funciones siempre activo (usuarios, marca, conocimiento, creador IA, calendario, blog, ayuda y licencia) y el resto según los toggles globales de la instancia: lo que esté apagado de fábrica sigue apagado para la empresa nueva.

La **activación progresiva** se hace después, igual para todos los tenants: desde **Configurar → Módulos** o el [wizard de módulos](/admin/wizard/modules) se van prendiendo funciones de a una o con presets. Los detalles están en [Servicios mínimos y activación progresiva](/admin/docs/guides/SERVICIOS_MINIMOS.md) y en [Módulos y funciones on/off](/admin/docs/guides/MODULOS.md).

## Preguntas frecuentes

**¿El agente puede borrar una empresa?**
No. No existe borrado físico: solo suspensión, y esa frena en la bandeja.

**¿Puedo corregir la propuesta antes de aprobarla?**
La propuesta lleva los datos exactos que se van a aplicar (nombre, slug, etc.). Si algo está mal, rechazala y corregí el goal o creá la empresa a mano desde `/admin/tenants/new`.

**¿Qué ve el cliente cuando su empresa está suspendida?**
Sus usuarios pierden el acceso al panel, pero sus datos quedan guardados. Al reactivar, vuelven a entrar de inmediato.
