---
title: NAME
description: goal-runner.ts — goal-runner.ts - Ejecuta un goal contra el orchestrator v2 (CW-92, slice 4).
audience: developer
tags: [man, pages, goal, runner]
last_verified: 2026-09-21
status: draft
---
# NAME

goal-runner.ts — goal-runner.ts - Ejecuta un goal contra el orchestrator v2 (CW-92, slice 4).

# SYNOPSIS

```ts
import { ... } from './goal-runner';
```

# DESCRIPTION

goal-runner.ts - Ejecuta un goal contra el orchestrator v2 (CW-92, slice 4).

Punto de integracion entre el goal model (goals.ts) y el runtime declarativo
(orchestrator-v2.ts): toma el plan validado del goal, lo mapea a grafo v2,
crea la definicion versionada del workflow y dispara la corrida con
ejecutores default determinísticos.

Reglas duras (BRAINSTORM §9 + decisiones CW-92):
- Nunca se ejecuta un plan invalido: se re-valida con goalPlanSchema antes
de crear cualquier corrida (defensa en profundidad: el wizard ya valida).
- El publish gate es siempre humano: el executor de publish es un stub
determinístico que NO publica nada real; el nodo queda en
awaiting_human por su approval 'always' (solo con flag agentic_runtime).
- Los nodos critic del plan SIEMPRE reciben un critic executor: el default
(CW-94) evalua contra el checklist con el mismo LLM del paso; si el LLM
no devuelve un veredicto parseable, el fail-safe devuelve FAIL y escala
a humano en vez de dejar pasar el artefacto sin evaluar.
- Cada ejecucion crea una corrida nueva (createAgentRun sin clave de
idempotencia: re-ejecutar un goal hecho es una corrida nueva, no un
resume del run viejo).
- Al completar la corrida (outcome 'completed') se cierra el goal y se
drena la cola FIFO (drainGoalQueue): el goal promovido corre aca mismo,
con los mismos executores de la corrida que libero el cupo. Si la corrida
queda awaiting_human (gate HITL) o pausada (presupuesto), el goal sigue
'active', el drain se detiene y el humano decide (resumeGoal).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/goal-runner.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
