---
title: NAME
description: white-label.ts — Runs the given function inside an AsyncLocalStorage context with the
audience: developer
tags: [man, pages, white, label, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: white-label.ts — Runs the given function inside an AsyncLocalStorage context with the
audience: developer
tags: [man, pages, white, label]
last_verified: 2026-09-21
status: draft
---
# NAME

white-label.ts — Runs the given function inside an AsyncLocalStorage context with the

# SYNOPSIS

```ts
import { ... } from './white-label';
```

# DESCRIPTION

Runs the given function inside an AsyncLocalStorage context with the
white-label flag set. Views and other synchronous helpers can then read
the flag via isWhiteLabelEnabled() without needing the Hono context.

# FILES

- Source: `panel/src/white-label.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
