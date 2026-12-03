---
title: NAME
description: jobs-routes.ts — jobs-routes.ts - Admin UI routes for the persistent job queue (slice S8d).
audience: developer
tags: [man, pages, jobs, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

jobs-routes.ts — jobs-routes.ts - Admin UI routes for the persistent job queue (slice S8d).

# SYNOPSIS

```ts
import { ... } from './jobs-routes';
```

# DESCRIPTION

jobs-routes.ts - Admin UI routes for the persistent job queue (slice S8d).

Wires the jobs module (src/jobs.ts) into the Hono app:
GET  /admin/jobs              -> listado de la cola (tenant-scoped; el
dueno ve todos los tenants con columna
tenant). Filtro opt ?status=.
GET  /admin/jobs/:id          -> detalle de un trabajo (404 si no existe o
es de otro tenant, fail-closed).
POST /admin/jobs/:id/retry    -> reencola un trabajo failed/dead (409 con
microcopy humano si no es retriable).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/jobs-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
