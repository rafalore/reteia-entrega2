---
title: NAME
description: feature-routes.ts — feature-routes.ts - HTTP routes for advanced panel features.
audience: developer
tags: [man, pages, feature, routes, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: feature-routes.ts — feature-routes.ts - HTTP routes for advanced panel features.
audience: developer
tags: [man, pages, feature, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

feature-routes.ts — feature-routes.ts - HTTP routes for advanced panel features.

# SYNOPSIS

```ts
import { ... } from './feature-routes';
```

# DESCRIPTION

feature-routes.ts - HTTP routes for advanced panel features.

This file aggregates routes for agent workflows, content repurposing, social
inbox actions, narrative reports, webhooks, calendar moves, draft edit locks,
MCP/SgChat settings, and the unified inbox. Most endpoints are feature-gated
through RBAC and, where applicable, the feature flags system.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/feature-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
