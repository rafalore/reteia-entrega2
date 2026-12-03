---
title: NAME
description: connectors-routes.ts — connectors-routes.ts - Admin API for external knowledge connectors.
audience: developer
tags: [man, pages, connectors, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

connectors-routes.ts — connectors-routes.ts - Admin API for external knowledge connectors.

# SYNOPSIS

```ts
import { ... } from './connectors-routes';
```

# DESCRIPTION

connectors-routes.ts - Admin API for external knowledge connectors.

Hono sub-router intended to be mounted under
/admin/api/knowledge/connectors. Exposes connector CRUD plus sync and
connection-test endpoints; the sources each sync produces live in the
existing /admin/api/knowledge/sources endpoints of the knowledge base.
All routes reuse the prompts module permissions, like knowledge/routes.ts.

All user-facing copy is Spanish; code and comments are English.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/connectors-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
