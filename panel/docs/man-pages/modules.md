---
title: NAME
description: modules.ts — modules.ts - Module registry and presets for the on/off feature system.
audience: developer
tags: [man, pages, modules]
last_verified: 2026-09-21
status: draft
---
# NAME

modules.ts — modules.ts - Module registry and presets for the on/off feature system.

# SYNOPSIS

```ts
import { ... } from './modules';
```

# DESCRIPTION

modules.ts - Module registry and presets for the on/off feature system.

Purpose:
Give non-technical users a friendly, grouped catalog of everything the
panel can do, with human descriptions (no jargon) and one-click presets
by company size. A client may hold a Total license and still run only the
basics: presets are a starting point, never a floor, and every toggleable
module can be switched off locally regardless of plan.

Resolution order (see license.ts hasFeature):
1. License (hard gate): premium features need the token entry.
2. Local override (feature_overrides table): enabled=0 turns a module OFF.
The core modules below are not toggleable at all.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/modules.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
