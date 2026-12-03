---
title: Reteia 100% Agéntico (producto) — Brainstorm y plan
description: Plan para convertir el agent runtime del panel en una arquitectura multi-agente real (swarm) del lado del producto.
audience: internal
tags: [brainstorm, agents, orchestrator, roadmap]
status: proposal
created: 2026-09-15
last_verified: 2026-09-17
---

# Reteia 100% Agéntico — Brainstorm

> [!IMPORTANT]
> **GO dado (2026-09-15): desarrollo continuo en cowork, sin pausa entre fases.** Diseño goal-driven: todo el runtime gira alrededor de un goal declarado por el usuario. Metodología obligatoria: `reteia-cowork` (manda sobre backlog.md). Invariantes por slice: back-compat, OFF-by-default, tenant isolation / key-per-client, guardrails fail-closed, tests+docs por slice, commit mecánico al cerrar.

## 1. Estado actual (verificado en código)

- `src/agents/`: pipeline **secuencial** de 5 roles (Strategist → Writer → Designer → CommunityManager → Analyst) con HITL por paso (approve/reject en `/admin/agents/workflows`). Tabla `agent_workflows`.
- `src/agents.ts`: `executeAgentTask` — agente único para tareas puntuales (blog, chat).
- El "swarm" multi-agente que existe hoy es **dev-side** (método cowork), no producto.

## 2. Visión

Que el producto ejecute campañas y operaciones con un **runtime multi-agente real**: un supervisor que planifica, roles que trabajan **en paralelo** con memoria compartida, disparo por eventos, y niveles de autonomía configurables por tenant — con humano en el loop donde importa (publicación a redes reales) por defecto.

## 3. Contratos / límites que NO se rompen (frozen)

- Pipeline actual `agent_workflows` (estados, approve/reject, rutas `/admin/agents/*`): se mantiene; el runtime nuevo lo envuelve/amplía, no lo reemplaza de golpe.
- HITL gate en publicación a redes reales: **OFF-by-default el modo autónomo**; auto-publish solo por red, con toggle explícito (regla firmada en ACUERDOS.md).
- `executeAgentTask`: su firma se conserva (wrapper hacia el runtime nuevo si aplica).
- Tenant isolation: cada agente corre con el contexto y credenciales de UN tenant; cross-tenant deny-by-default.
- Cuotas de plan (license.ts/entitlements): el runtime consume llm/posts counters existentes; sin bypass.

## 4. Arquitectura propuesta (target)

```
Eventos (webhook/schedule/inbox/RSS/manual)
        │
        ▼
  Supervisor Agent ── planifica: descompone en tareas, asigna roles
        │
        ▼
  Orchestrator v2 (grafo: fan-out paralelo + barreras)
   ┌────────┬──────────┬──────────┐
 Writer   Designer   Analyst   Community   (roles paralelos, según plan)
   └────────┴──────────┴──────────┘
        │
        ▼
  Blackboard (memoria compartida por campaña, por tenant)
        │
        ▼
  Tools: publish, calendar, image-gen, MCP (Odoo/SgChat), docs-RAG, blog
        │
        ▼
  HITL gate (configurable por red/por tenant) → publicar
        │
        ▼
  Audit log + costos por run + observability
```

Componentes nuevos:
1. **Agent Registry** (por tenant): roles configurables, modelo por rol (routing LLM: fuerte para planificar, medio para ejecución, barato para tareas mecánicas), system prompts versionados.
2. **Orchestrator v2**: ejecución de grafos con pasos paralelos (fan-out/barrier), reintentos, cancelación, timeouts por paso.
3. **Blackboard**: contexto compartido por campaña (artefactos de cada agente visibles para los demás), persistido en DB.
4. **Supervisor**: un paso de planificación dinámica (decide qué roles hacen falta y en qué orden) en lugar del pipeline fijo de 5.
5. **Event Bus / Triggers**: webhook entrante, schedule, inbox (SgChat), RSS/feed, nuevo lead (MCP Odoo) → dispara agente.
6. **Niveles de autonomía** (por tenant, OFF-by-default):
   - Nivel 0 — Hoy: aprobación humana en cada paso.
   - Nivel 1 — Semi: humano aprueba solo publicaciones; redacción/diseño corren solos.
   - Nivel 2 — Auto acotado: corre solo dentro de presupuesto/cupos/deny-list; humano recibe resumen.
7. **Observability**: `agent_runs` (log por ejecución: pasos, tokens, costo, decisiones del supervisor), alertas de anomalía.

## 4.1 Decisiones SOTA (investigación 2026-09-15, estado del arte 2025-2026)

**Adoptado (copiar patrones al runtime propio en TS sobre SQLite, sin frameworks pesados):**

1. **Grafo de estados declarativo** (LangGraph): el `STEP_SEQUENCE` hardcodeado migra a `workflow_definitions` (nodos/edges declarativos, estado = fila JSON versionada, edges condicionales = `route(state)`).
2. **Event sourcing + idempotency keys** (durable execution): tabla append-only `workflow_events`; reanudación tras crash reconstruyendo desde el log; toda acción externa (publicar) con idempotency key. Regla 2026: *idempotencia antes que checkpoints*.
3. **HITL por configuración por nodo**: `approval: 'always' | 'never' | 'on_guardrail_fail'` + `escalationAfter: N fallos` + **edit-and-resume** (editar el artefacto del paso y re-avanzar).
4. **Evaluator-optimizer acotado** (Anthropic/Reflexion): paso "critic" con checklist que evalúa output de Writer/Designer; máx. 1-2 iteraciones, luego escala a humano. Mejor ROI calidad/token.
5. **Guardrails de gasto multi-tenant**: presupuesto tokens/$ por corrida, tenant y día; `maxSteps` por corrida; timeout por tool; backoff en reintentos; fallback de modelo (Ollama local → cloud barato → fuerte) al agotar presupuesto.
6. **Handoff como tool tipada** (OpenAI Agents SDK): un rol puede devolver `{handoff_to, payload}` para delegar.
7. **Memoria episódica de aprobaciones**: registrar qué contenidos se aprobaron/rechazaron y por qué, inyectar como few-shot al Writer. Barato y muy alineado con marketing de contenido.
8. **Observabilidad tipo OTel GenAI en SQLite**: tabla `llm_calls` con atributos `gen_ai.*` (modelo, tokens in/out, latencia, costo, run_id). Métricas clave: tasa de auto-aprobación, tokens por contenido publicado.
9. **Runtime propio, capa LLM existente**: NO se adopta framework de orquestación (LangGraph.js/CrewAI/Mastra chocan con SQLite multi-tenant y suman CVEs); el panel ya tiene su capa de providers (Ollama/OpenRouter/etc.) intacta.

**Descartado explícitamente (complejidad/costo no justificados):** debate multi-agente iterativo y consenso complejo (no supera best-of-N); Mixture-of-Agents multicapa; plan-and-execute con replanning dinámico (el pipeline es conocido; routing condicional alcanza); code-as-action / sandbox de código (riesgo multi-tenant); frameworks Python; MCP/A2A entre agentes internos (handoffs en proceso son más baratos).

## 5. Fases (cada una = slice con tests+docs, cerrada por commit mecánico)

- **F1 — Runtime core**: `agent_roles` (por tenant), `agent_runs`, `workflow_events` (event sourcing append-only), `workflow_definitions` (grafo declarativo), blackboard namespaced por tenant, orchestrator v2 (fan-out paralelo + barreras, timeouts, reintentos con backoff, cancelación), `llm_calls` (observability), presupuestos (tokens/$ por corrida/tenant/día). Modo compat: pipeline actual intacto. OFF-by-default.
- **F2 — HITL configurable + calidad**: approval por nodo (`always/never/on_guardrail_fail`), edit-and-resume, escalación tras N fallos, paso critic (evaluator-optimizer, máx 2 iteraciones), memoria episódica de aprobaciones.
- **F3 — Supervisor goal-driven**: el usuario declara un **goal** (objetivo de campaña) → supervisor genera plan JSON validado por Zod → grafo dinámico. Handoff como tool, routing condicional, roles elegidos por el plan.
- **F4 — Triggers + autonomía**: event bus (webhook entrante, schedule, inbox SgChat, RSS) con feature flags; niveles 0-2 en UI; auto-aprobar por guardrail; deny-list de acciones.
- **F5 — Endurecimiento**: gauntlet E2E multi-agente (goal → plan → ejecución paralela → critic → publicación asistida), stress, cross-tenant adversarial, métricas pass^k caseras, docs SOTA 1:1 + guía no-técnica.

## 6. Riesgos y decisiones abiertas

| Riesgo | Mitigación |
|---|---|
| Costos LLM desbordados en auto | Presupuestos por tenant/run; caps con log (no silent caps) |
| Alucinación del supervisor → plan inválido | Plan JSON validado por schema; deny-by-default de tools |
| Cross-tenant data leak vía blackboard | Blackboard namespaced por tenant_id; adversarial test obligatorio |
| Migración del pipeline actual | F1 corre en paralelo como modo nuevo; switch gradual, viejo intacto |
| Redes reales sin supervisión | Nivel 2 nunca publica a red real sin opt-in explícito por red |

Decisiones resueltas (owner, 2026-09-15):
1. **GO — F1 arranca ya**, desarrollo continuo en cowork (método skill `reteia-cowork`), sin pausa entre fases.
2. **Modelo del supervisor**: el LLM configurado por cada tenant (multi-tenant por diseño, presupuesto controlado). Upgrade a modelo fijo premium = flag por tenant.
3. **Autonomía máxima v1: Nivel 1** (semi-auto). Nivel 2 existe pero solo para acciones internas (nunca publicación real) y opt-in explícito por tenant.

Principio rector: **goal-driven** — todo el runtime se diseña alrededor de un objetivo declarado por el usuario (goal → plan → ejecución → verificación contra el goal).

## 7. Backlog

Épica registrada en backlog.md (prefijo cw). Fases F1–F5 como tareas dependientes de la épica; no se ejecutan hasta OK del owner.

## 8. Criterios de aceptación de la épica

- Runtime v2 ejecuta una campaña completa con al menos 2 agentes en paralelo, memoria compartida y log auditable.
- Pipeline viejo sigue verde sin cambios de comportamiento (suite completa).
- Modo autónomo existe pero es OFF-by-default en todos los tenants.
- Docs del runtime 1:1 con el código (man-pages + guía de usuario no-técnica 🧑‍🤝‍🧑).

## 9. Diseño detallado v2 (brainstorming en curso)

### 9.1 Modelo de Goal

```ts
Goal = {
  id, tenant_id,
  title, description,        // lenguaje natural del usuario
  objective,                 // resultado de negocio deseado
  channels: ['linkedin','blog'],
  constraints: { quantity?, deadline?, budget_tokens? },
  brand_context_ref,         // voz de marca / master prompt
  status: 'draft'|'active'|'paused'|'done'
}
```

### 9.2 Schema del Plan (output del supervisor, validado por Zod)

```ts
Plan = {
  goal_id,
  nodes: [{
    id,
    type,                    // catálogo 9.3
    role?,                   // agente del registry
    depends_on: string[],    // fan-out implícito: nodos sin deps → paralelo
    inputs: { [k]: blackboard_ref },
    approval: 'always'|'never'|'on_guardrail_fail',
    escalation_after?,       // fallos antes de escalar a humano
    budget_tokens?, timeout_s?, max_retries?,
    config: object           // validado por schema del tipo de nodo
  }]
}
```

Plan inválido → 1 retry del supervisor con feedback del error de validación → si sigue inválido, fallback a modo guiado (wizard manual). **Nunca se ejecuta un plan inválido.**

### 9.3 Catálogo de tipos de nodo (v1)

`generate_text` · `generate_image` · `generate_video` · `critic` (evaluator-optimizer, máx 2 iteraciones, luego escala) · `approval_gate` · `publish` (approval siempre si red real) · `tool_mcp` (Odoo/SgChat) · `fetch_rss` · `wait_until` (schedule) · `report` (síntesis final para el humano).

### 9.4 Supervisor

Input: goal + brand voice + memoria episódica (últimos N aprobados/rechazados + motivo) + contexto de calendario + catálogo de roles + política de approval del tenant. Output: Plan JSON. El supervisor **solo planifica, no ejecuta**: el Orchestrator v2 ejecuta.

### 9.5 Transiciones de autonomía

- **0 → 1** (propuesta): ≥10 corridas completadas, auto-approval rate ≥80%, 0 incidentes post-publicación. Activación con confirmación humana del tenant.
- **1 → 0** (automática): rechazo post-publicación sobre umbral, o anomalía de costo.
- **Nivel 2**: solo acciones internas (borradores, assets, análisis). Publicar a redes reales prohibido en v1, siempre.

### 9.6 UX (principio: no-técnico primero)

- Wizard "Nueva campaña con IA" (**formulario guiado**, decisión owner): pasos por canal, cantidad, fechas, tono → supervisor puede **hacer preguntas** si falta info (modo diálogo) → plan visual editable → ejecutar.
- Vista de corrida: timeline de eventos (estilo GitHub Actions), aprobaciones como inbox, estados humanos ("El redactor está escribiendo los posts…").
- Presets: **Conservador** (humano aprueba todo) / **Equilibrado** (auto redacción+diseño, humano publica) / **Máxima** (auto todo lo interno; humano solo publicación) — paridad con SgChat.

#### Contrato de presets congelado con SgChat (2026-09-15, MSG 231145Z — alignment cerrado)

Valores exactos (`AgenticRuntimePolicy`, SgChat doc 85). Hard caps idénticos en los 3 presets: `max_steps≤16, budget_llm_calls=12, tool_calls=20, latency=45s, tokens=60k`.

| Preset | Knobs | Nuestro nivel |
|---|---|---|
| Conservador | `enabled=false` → path actual byte-identical (OFF real) | 0 |
| Equilibrado | `enabled=true, critic, adaptive_effort, harness, replan(max=1), abstain(0.55)`; teams/tool_dag/deliberation/debate/self_consistency OFF | 1 |
| Máxima | Equilibrado + `tool_dag, self_consistency_n=3, deliberation, team(SUPERVISOR, members≤3, hops≤4, fanout≤3), manager_ledger`; debate solo tier HARD | 1 + auto-interno |

Semántica cross-domain: contrato **transport-only** (tipos de evento AG-UI + payloads). Presupuesto: nuestro dominio pausa+avisa+reanuda (§9.7); dominio SgChat corta turno con mejor parcial/handoff. Publish gate: siempre humano en ambos dominios. Eventos aditivos: `agentic.plan/reflect/replan/abstain/team/handoff/synthesis`. Dir compartida de contratos: `/mnt/mail/shared/contracts/` (pendiente creación por pve; hasta entonces freeze en repos propios + diff por MSG). Contratos #4/#5 (copilot in-panel `help_assistant` + sidebar AI): ACKed in principle, detalles co-freeze en dir compartido.

### 9.7 Presupuesto agotado a mitad de corrida (anti-DoW) — DECIDIDO

**Pausar la corrida y avisar al usuario; reanudar automáticamente solo cuando vuelven los créditos.** Nunca abortar en silencio; nunca publicar parcial sin aprobación. (Degradación a Ollama local queda como flag configurable por tenant, off por default; la política base es la decidida.)

### 9.8 Métricas

tokens/contenido publicado · auto-approval rate por paso · pass^k casero (mismo goal k veces → consistencia) · tiempo goal→publicado · tasa de rechazo post-publicación.

## 10. Decisiones de diseño (owner, cerradas 2026-09-15)

1. **Goal: formulario guiado** (wizard por pasos: canal, cantidad, fechas, tono).
2. **El supervisor puede hacer preguntas** al usuario antes de planificar (modo diálogo si falta info).
3. **Goals concurrentes por tenant: sí**, con límite configurable y cola.
4. **Edición manual del plan antes de ejecutar: sí** (confirmada en el wizard; el humano manda).
5. **Presupuesto agotado: pausar + avisar; reanudar automáticamente cuando vuelven los créditos** (9.7). Degradación a Ollama local = flag opt-in por tenant.
