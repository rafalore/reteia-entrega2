---
title: NAME
description: modules-views.ts — modules-views.ts - Server-side HTML for the on/off module system (F2).
audience: developer
tags: [man, pages, modules, views]
last_verified: 2026-09-21
status: draft
---
# NAME

modules-views.ts — modules-views.ts - Server-side HTML for the on/off module system (F2).

# SYNOPSIS

```ts
import { ... } from './modules-views';
```

# DESCRIPTION

modules-views.ts - Server-side HTML for the on/off module system (F2).

Purpose:
Render the admin page where users inspect and toggle panel modules
(presets, search, per-module switches, always-on section, read-only
mode) and the friendly 403 page shown by the feature gate. Resolution
logic is synchronous on purpose: pages render without awaiting the
license client, using the in-memory status cache instead.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/modules-views.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
