---
title: NAME
description: event-bus.ts — event-bus.ts - Bus de eventos interno del runtime agentico (CW-93, slice 1).
audience: developer
tags: [man, pages, event, bus]
last_verified: 2026-09-21
status: draft
---
# NAME

event-bus.ts — event-bus.ts - Bus de eventos interno del runtime agentico (CW-93, slice 1).

# SYNOPSIS

```ts
import { ... } from './event-bus';
```

# DESCRIPTION

event-bus.ts - Bus de eventos interno del runtime agentico (CW-93, slice 1).

Pub/sub en proceso, tipado por los eventos que pueden disparar goals:
webhook.received  -> un webhook entrante llego con token valido.
inbox.message     -> entro un mensaje a la bandeja (canal interno).
rss.items         -> un poll de RSS trajo items (puede ser lista vacia).
schedule.due      -> un cron de schedule llego a su hora.

Reglas duras:
- El emit NUNCA bloquea al emisor: los handlers corren fire-and-forget y
sus errores se loguean sin cortar a los demas handlers.
- El bus solo despacha: las decisiones (guardrails, deny-list, niveles de
autonomia) las toma el trigger-engine (slice 2), que es el unico
suscriptor de estos eventos.
- Nada de red aca: las fuentes (rutas, polls) emiten eventos ya masticados.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/event-bus.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
