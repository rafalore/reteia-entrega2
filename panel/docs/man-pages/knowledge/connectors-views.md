---
title: NAME
description: connectors-views.ts — connectors-views.ts - Knowledge connectors admin UI (ABM page).
audience: developer
tags: [man, pages, connectors, views]
last_verified: 2026-09-21
status: draft
---
# NAME

connectors-views.ts — connectors-views.ts - Knowledge connectors admin UI (ABM page).

# SYNOPSIS

```ts
import { ... } from './connectors-views';
```

# DESCRIPTION

connectors-views.ts - Knowledge connectors admin UI (ABM page).

Renders the connectors page: an educational empty state, a table of existing
connectors with friendly status badges and per-row Sync/Test/Delete actions,
and a creation form whose config fields switch with the selected connector
type. Talks to the REST API under /admin/api/knowledge/connectors.

All user-facing copy is Spanish; code and comments are English. Server-rendered
HTML with a vanilla JS inline script, following the same conventions as
knowledge/views.ts (layout/escapeHtml from views.ts, icons from icons.ts).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/connectors-views.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
