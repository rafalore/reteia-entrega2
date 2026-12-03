---
title: NAME
description: coediting-routes.ts — coediting-routes.ts - HTTP routes for real-time draft co-editing.
audience: developer
tags: [man, pages, coediting, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

coediting-routes.ts — coediting-routes.ts - HTTP routes for real-time draft co-editing.

# SYNOPSIS

```ts
import { ... } from './coediting-routes';
```

# DESCRIPTION

coediting-routes.ts - HTTP routes for real-time draft co-editing.

Provides REST endpoints to publish cursor positions and field edits, a state
endpoint to fetch the current co-editing snapshot, and an SSE stream that
reuses the existing collision lock event channel to broadcast cursor-moved,
field-edited, and lock events for a given draft.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/coediting-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
