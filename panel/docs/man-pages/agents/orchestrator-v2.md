---
title: NAME
description: orchestrator-v2.ts — orchestrator-v2.ts - Nucleo del runtime agentico v2 (CW-90, slice 2).
audience: developer
tags: [man, pages, orchestrator, v2]
last_verified: 2026-09-21
status: draft
---
# NAME

orchestrator-v2.ts — orchestrator-v2.ts - Nucleo del runtime agentico v2 (CW-90, slice 2).

# SYNOPSIS

```ts
import { ... } from './orchestrator-v2';
```

# DESCRIPTION

orchestrator-v2.ts - Nucleo del runtime agentico v2 (CW-90, slice 2).

Runner orientado a eventos que ejecuta el grafo declarativo de
`workflow_definitions` (nodos llm|tool|barrier|branch con dependencias).
Cada paso se persiste como evento append-only en `workflow_events`
(fuente de verdad para replay/resume, ver contrato congelado en
/mnt/mail/shared/contracts/workflow_events_v1.sql). La pipeline vieja
(orchestrator.ts) queda intacta como camino por defecto/compat.

Politicas implementadas (decisiones de owner, brainstorm §9.7):
- Fan-out paralelo por conjunto listo (topologico), tope de concurrencia por corrida.
- Timeout por nodo (default 45s = hard cap de latencia del contrato).
- Reintentos con backoff exponencial + jitter; al agotarse: la corrida NO aborta
en silencio -> `paused` + evento `agentic.replan` si quedan replans del preset,
si no `awaiting_human` + `agentic.abstain`.
- Presupuesto: antes de cada paso LLM se chequea el presupuesto del tenant
(tenant_budgets, solo si hay fila para el periodo) y los contadores de la
corrida (caps co-congelados: 12 llm_calls, 20 tool_calls, 60k tokens, 16 steps).
Agotado -> `paused` + `agentic.abstain` {reason:'budget_exhausted', escalate_to:'HUMAN'}
(nunca abortar, nunca publicar parcial). resumeAgentRun re-chequea presupuesto.
- Degradacion a Ollama local: opt-in por tenant via `agent_roles` rol `supervisor`,
config_json.ollama_fallback_enabled = true (OFF por default). Si un nodo LLM
falla con error de provider, se reintenta una vez contra Ollama local
(generateWithOllama, src/llm.ts) antes de contar la falla.
- HITL por nodo (CW-91, slice 1): `approval` always|never|on_guardrail_fail pausa
la corrida en awaiting_human tras un resultado ok hasta que un humano resuelva
el gate via `resolveNodeApproval` (reusa `agentic.abstain` reason
'approval_required'; la aprobacion se persiste como `agentic.node_completed`
con approved_by:'human'). `escalation_after` N escala a humano directo tras
la falla N del nodo, sin consumir replans. Ambos gates solo aplican con el
flag `agentic_runtime` activo (opt-in estricto, ver runtime-feature.ts).
- Edit-and-resume (CW-91, slice 2): `editNodeArtifact` deja que un humano
corrija a mano el artefacto de un paso fallado o cuestionado: persiste el
valor en el blackboard y emite `agentic.node_completed` con edited_by:'human',
asi el replay no re-ejecuta el paso y los dependientes avanzan al reanudar.
- Critic acotado (CW-91, slice 3): un nodo con `critic.checklist` pasa por un
evaluator-optimizer: el executor escribe, el critic (inyectado via
opts.criticExecutor) evalua contra el checklist y emite `agentic.reflect`
(veredicto PASS|REVISE|FAIL del contrato). REVISE re-ejecuta el writer una
vez; tras 2 evaluaciones sin PASS (o un FAIL) la corrida escala a humano
con `agentic.abstain` reason 'critic_exhausted'. Solo con flag activo.
- Memoria episodica (CW-91, slice 4): cada aprobacion/rechazo/edicion humana
se persiste en `approval_memory` (tenant, nodo, decision, motivo) y las 5
decisiones mas recientes se inyectan al writer como few-shot en
`V2ExecutorContext.approvalMemory` (solo con flag activo).

Todo OFF-by-default: este modulo solo es accesible via sus funciones exportadas;
no hay wiring en rutas ni en la pipeline existente (CW-92+).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/orchestrator-v2.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
