---
title: NAME
description: coediting-views.ts — coediting-views.ts - Client-side co-editing module for the draft composer.
audience: developer
tags: [man, pages, coediting, views]
last_verified: 2026-09-21
status: draft
---
# NAME

coediting-views.ts — coediting-views.ts - Client-side co-editing module for the draft composer.

# SYNOPSIS

```ts
import { ... } from './coediting-views';
```

# DESCRIPTION

coediting-views.ts - Client-side co-editing module for the draft composer.

Exports a helper that returns an inline `<script>` fragment ready to embed in
composer pages. The script opens an SSE stream to /admin/api/coediting/stream,
renders remote cursors as colored labels, applies incoming field edits with a
debounce, and publishes local cursor/field changes to the server.

UI strings are in Spanish. Code comments are in English.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/coediting-views.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
