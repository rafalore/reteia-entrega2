---
title: NAME
description: case-studies-routes.ts — case-studies-routes.ts - HTTP routes for managing marketing case studies.
audience: developer
tags: [man, pages, case, studies, routes, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: case-studies-routes.ts — case-studies-routes.ts - HTTP routes for managing marketing case studies.
audience: developer
tags: [man, pages, case, studies, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

case-studies-routes.ts — case-studies-routes.ts - HTTP routes for managing marketing case studies.

# SYNOPSIS

```ts
import { ... } from './case-studies-routes';
```

# DESCRIPTION

case-studies-routes.ts - HTTP routes for managing marketing case studies.

Provides a Hono sub-router mounted under /admin/marketing/case-studies. It
wires list, create, edit, and delete operations to the case-studies module
and renders server-side HTML via the views module. All routes are protected
by permission-aware authentication.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/case-studies-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
