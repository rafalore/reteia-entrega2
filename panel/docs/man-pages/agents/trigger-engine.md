---
title: NAME
description: trigger-engine.ts — trigger-engine.ts - Motor de disparo de triggers (CW-93, slice 2).
audience: developer
tags: [man, pages, trigger, engine]
last_verified: 2026-09-21
status: draft
---
# NAME

trigger-engine.ts — trigger-engine.ts - Motor de disparo de triggers (CW-93, slice 2).

# SYNOPSIS

```ts
import { ... } from './trigger-engine';
```

# DESCRIPTION

trigger-engine.ts - Motor de disparo de triggers (CW-93, slice 2).

Unico suscriptor del bus de eventos agenticos: cada evento
(webhook.received, inbox.message, rss.items, schedule.due) se traduce en
una decision sobre los triggers del tenant. El bus solo despacha; las
decisiones viven aca.

Pipeline por evento (en orden, fail-closed):
1. Flags: agentic_runtime prendido Y flag del tipo de trigger prendido.
2. Trigger habilitado (enabled) y del tenant del evento.
3. Deny-list: el plan actual del goal no puede contener pasos denegados
(se valida en cada disparo: el plan es editable).
4. Presupuesto: si el tenant tiene presupuesto configurado, tiene que
quedar cupo para arrancar (el agotamiento a mitad de corrida lo frena
el orchestrator, F1).
5. Nivel de autonomia: 0 = evento 'awaiting_confirmation' (el humano
confirma en la UI con confirmTriggerEvent); 1 = dispara solo con los
gates HITL del runtime; 2 = ademas auto-aprueba acciones INTERNAS del
plan (publish y approval_gate siguen siempre humanos).

Schedule y RSS no empujan eventos desde afuera: processDueAgenticTriggers
(corre en un setInterval del proceso, sin daemon) detecta vencidos y emite
schedule.due / rss.items al bus; de ahi en mas el pipeline es el mismo.

Regla de oro: un evento nunca tira el proceso. Todo error de ejecucion del
goal queda registrado como evento 'error' en trigger_events.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/trigger-engine.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
