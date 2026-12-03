---
title: NAME
description: modules-routes.ts — modules-routes.ts - HTTP API for the on/off module system.
audience: developer
tags: [man, pages, modules, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

modules-routes.ts — modules-routes.ts - HTTP API for the on/off module system.

# SYNOPSIS

```ts
import { ... } from './modules-routes';
```

# DESCRIPTION

modules-routes.ts - HTTP API for the on/off module system.

Purpose:
Let admins inspect and change which panel modules are active, apply
one-click presets, and restore defaults. Reads combine the license
(hard gate) with local overrides (feature_overrides); writes only touch
local overrides and never bypass the license.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/modules-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
