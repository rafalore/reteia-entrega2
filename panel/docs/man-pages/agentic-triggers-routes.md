---
title: NAME
description: agentic-triggers-routes.ts — agentic-triggers-routes.ts - Rutas de la UI de triggers del runtime agentico
audience: developer
tags: [man, pages, agentic, triggers, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

agentic-triggers-routes.ts — agentic-triggers-routes.ts - Rutas de la UI de triggers del runtime agentico

# SYNOPSIS

```ts
import { ... } from './agentic-triggers-routes';
```

# DESCRIPTION

agentic-triggers-routes.ts - Rutas de la UI de triggers del runtime agentico
(CW-93, slice 4).

GET  /admin/agentic/triggers              -> listado del tenant.
GET  /admin/agentic/triggers/new          -> formulario de alta.
POST /admin/agentic/triggers              -> crea (arma next_fire en
schedule/rss).
GET  /admin/agentic/triggers/:id          -> ficha + historial de eventos.
GET  /admin/agentic/triggers/:id/edit     -> formulario de edicion.
POST /admin/agentic/triggers/:id          -> guarda cambios (re-arma
next_fire si toca config).
POST /admin/agentic/triggers/:id/delete   -> borra el trigger.
POST /admin/agentic/triggers/events/:eventId/confirm
-> confirma un disparo que quedo
esperando (autonomia 0).

Gating doble (fail-closed), el mismo que el wizard de goals: flag opt-in
estricto agentic_runtime ON y feature premium del tenant. Todo CRUD se
scopea por tenant; el 404 es la respuesta de cualquier acceso cruzado.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agentic-triggers-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
