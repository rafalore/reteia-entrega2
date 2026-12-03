---
id: CW-90
title: 'F1: Registry roles + agent_runs (runtime agentico)'
status: Done
assignee: []
created_date: '2026-09-15 22:27'
updated_date: '2026-09-16 05:24'
labels:
  - agents
milestone: in-progress
dependencies:
  - CW-89
ordinal: 89000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Tablas: agent_roles (por tenant), agent_runs (observability), workflow_events (event sourcing append-only, idempotency keys), workflow_definitions (grafo declarativo, STEP_SEQUENCE migra a definicion). Orchestrator v2: fan-out paralelo + barreras, timeouts, reintentos con backoff, cancelacion, reanudacion tras crash desde event log. Blackboard namespaced por tenant con TTL. llm_calls (atributos gen_ai.*: modelo, tokens, latencia, costo). Presupuestos tokens/$ por corrida/tenant/dia; al agotar: PAUSAR + aviso + reanudar cuando vuelven creditos (decidido owner); degradacion a Ollama local = flag opt-in por tenant. Pipeline actual intacto (modo compat), todo OFF-by-default. Ver panel/docs/project/BRAINSTORM-agentic-product.md sec 4.1 y 9.7.
<!-- SECTION:DESCRIPTION:END -->
