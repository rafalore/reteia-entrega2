---
title: NAME
description: ops-emitter.ts — Emisor de eventos operativos hacia el motor de notificaciones de SgChat (NotifierEvent@1.0.0).
audience: developer
tags: [man, pages, agents, ops-emitter, notifier]
last_verified: 2026-09-29
status: draft
---
# NAME

ops-emitter.ts — Emisor de eventos operativos del panel hacia el motor de
notificaciones de SgChat (Veneia), segun el contrato FROZEN
`NotifierEvent@1.0.0`.

# SYNOPSIS

```ts
import {
  emitOpsEvent,        // API base contratada
  emitOpsLlmDown,      // helpers tipados por evento ops.*
  emitOpsDegraded,
  emitOpsBreakerOpen,
  emitOpsLatencyHigh,
  emitOpsErrorRateHigh,
  isOpsNotifierGloballyEnabled,   // gate env (default OFF)
  isOpsNotifierEnabledForTenant,  // opt-in per-tenant (default OFF)
  setOpsNotifierOptIn,
  opsDomainIdForRun,
} from './ops-emitter';
```

# DESCRIPTION

Emite SOLO eventos `ops.*` al endpoint del notifier de SgChat. Ownership
split (coordinado con Veneia, CT 2010): SgChat owns la notification engine +
transports + ABM de destinatarios; Reteia solo emite y no consume nada. El
banner HITL in-panel (`notifications.ts`) NO se extiende para ops, y nunca se
emiten eventos `handoff.*` (eso es del engine de Veneia).

Shape exacto del contrato:

```
{ tenant_id|null, event_type, area, severity, dedupe_key, payload, summary }
dedupe_key = <event_type>:<domain_id>   // domain_id = route/sector id
```

Eventos emitibles (set cerrado): `ops.llm_down` (critical/high),
`ops.degraded` (warning), `ops.breaker_open` (critical),
`ops.latency_high` (warning), `ops.error_rate_high` (high).

Gates (todo OFF-by-default, sin costo cuando estan apagados):

- **Global**: env `OPS_NOTIFIER_ENABLED` (solo el valor `true` prende).
- **Per-tenant**: opt-in en `app_settings` bajo la key
  `ops_notifier_enabled:<tenantId>` (mismo patron per-tenant que
  `home_brief:<tenantId>:*`); helpers `isOpsNotifierEnabledForTenant` /
  `setOpsNotifierOptIn`. Los eventos platform-global (`tenant_id` null) solo
  pasan por el gate global.
- **Endpoint**: env `OPS_NOTIFIER_ENDPOINT`; vacio = no-op local con log
  debug (no sale red). El transporte es POST JSON fire-and-forget con timeout
  de 5s y fail-open absoluto: un fallo de transporte nunca tira ni retrasa al
  llamador. Test hook: `__setOpsTransportForTest` (mismo patron que
  `__setProviderExecutorForTest` en llm.ts).

El payload incluye contexto temporal del tenant (`emitted_at` ISO +
`timezone` de `time-context.ts`).

Senales cableadas hoy (reales, en `orchestrator-v2.ts`):

- Nodo `llm` fallido -> `ops.llm_down` (domain id `goal-<id>` o
  `preset-<preset>` via `opsDomainIdForRun`; el dedupe_key coalesce el burst
  por sector del lado de SgChat).
- Nodo `llm` salvado por fallback Ollama -> `ops.degraded` con
  `detail: 'fallback:ollama'`.

API-only (helpers listos, senal aun no existe en el panel):
`ops.breaker_open` (no hay circuit breaker), `ops.latency_high` y
`ops.error_rate_high` (no hay sampler de latencia/tasa de error).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/ops-emitter.ts`
- Tests: `panel/src/agents/ops-emitter.test.ts`
- Contract: `/mnt/mail/shared/contracts/notifier_event_v1.json` (FROZEN)
- Related: `panel/src/agents/notifications.ts` (banner HITL, ownership aparte),
  `panel/src/time-context.ts` (timezone del tenant).

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
- [notifications.ts](notifications.md)
