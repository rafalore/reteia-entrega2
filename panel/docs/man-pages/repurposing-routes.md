---
title: NAME
description: repurposing-routes.ts — repurposing-routes.ts - HTTP routes for turning long-form drafts into
audience: developer
tags: [man, pages, repurposing, routes, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: repurposing-routes.ts — repurposing-routes.ts - HTTP routes for turning long-form drafts into
audience: developer
tags: [man, pages, repurposing, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

repurposing-routes.ts — repurposing-routes.ts - HTTP routes for turning long-form drafts into

# SYNOPSIS

```ts
import { ... } from './repurposing-routes';
```

# DESCRIPTION

repurposing-routes.ts - HTTP routes for turning long-form drafts into
network-specific social-media variants.

Registers the UI wizard and approval endpoints under /admin/review/:id/repurpose.
It delegates AI generation to the repurposing module, scores each variant, and
creates child drafts when the user approves a generated post.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/repurposing-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
