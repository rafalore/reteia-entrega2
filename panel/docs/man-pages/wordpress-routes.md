---
title: NAME
description: wordpress-routes.ts — wordpress-routes.ts - WordPress site management and publishing routes
audience: developer
tags: [man, pages, wordpress, routes, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: wordpress-routes.ts — wordpress-routes.ts - WordPress site management and publishing routes
audience: developer
tags: [man, pages, wordpress, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

wordpress-routes.ts — wordpress-routes.ts - WordPress site management and publishing routes

# SYNOPSIS

```ts
import { ... } from './wordpress-routes';
```

# DESCRIPTION

wordpress-routes.ts - WordPress site management and publishing routes

Provides CRUD endpoints for registered WordPress sites (/admin/wordpress-sites)
and the API used by the editorial workflow to publish drafts directly to
WordPress via application passwords. The module delegates remote calls to the
wordpress-connector and audits every create, update, delete, test, and publish
action through RBAC.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/wordpress-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
