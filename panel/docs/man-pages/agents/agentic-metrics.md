---
title: NAME
description: agentic-metrics.ts — agentic-metrics.ts - Métricas de confiabilidad del runtime agentico
audience: developer
tags: [man, pages, agentic, metrics]
last_verified: 2026-09-21
status: draft
---
# NAME

agentic-metrics.ts — agentic-metrics.ts - Métricas de confiabilidad del runtime agentico

# SYNOPSIS

```ts
import { ... } from './agentic-metrics';
```

# DESCRIPTION

agentic-metrics.ts - Métricas de confiabilidad del runtime agentico
(CW-94, slice 3).

Dos métricas concretas, pensadas para el rollout (CW-94 slice 5):

- runPassK(k, scenarioFn): estabilidad de un escenario bajo repeticion.
Corre el escenario k veces de corrido y reporta cuantas pasaron (pass^k =
las k corridas pasan). Una corrida "pasa" cuando el escenario resuelve
true; una excepcion cuenta como corrida fallida (el error queda
registrado para debugging). Es la metrica del gauntlet: el happy path
E2E debe dar pass^k = k para considerar el runtime estable.

- autoApprovalRate(tenantId): fraccion de nodos con gate de aprobacion que
completaron SIN intervencion humana, sobre las ultimas corridas de goals
del tenant. Numerador/denominador se calculan contra el grafo de la
definicion del workflow (`goal-<id>`, versionada): un node_completed
cuenta solo si el nodo tiene approval distinto de 'never' en el grafo.
1.0 = todo auto-aprobado (autonomia plena), 0.0 = todo humano, null =
sin muestra todavia.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/agentic-metrics.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
