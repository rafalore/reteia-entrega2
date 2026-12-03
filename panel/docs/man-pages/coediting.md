---
title: NAME
description: coediting.ts — coediting.ts - Real-time co-editing business logic for the Reteia panel.
audience: developer
tags: [man, pages, coediting]
last_verified: 2026-09-21
status: draft
---
# NAME

coediting.ts — coediting.ts - Real-time co-editing business logic for the Reteia panel.

# SYNOPSIS

```ts
import { ... } from './coediting';
```

# DESCRIPTION

coediting.ts - Real-time co-editing business logic for the Reteia panel.

Builds on top of the existing collision lock system to share cursor positions
and field-level edits between concurrent draft editors. All persistence is
handled by src/db.ts; this module owns the public API and event broadcasting.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/coediting.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
