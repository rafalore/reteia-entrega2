---
title: NAME
description: db.ts — Determines whether a limit check should run for a creation function.
audience: developer
tags: [man, pages, db, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: db.ts — Determines whether a limit check should run for a creation function.
audience: developer
tags: [man, pages, db]
last_verified: 2026-09-21
status: draft
---
# NAME

db.ts — Determines whether a limit check should run for a creation function.

# SYNOPSIS

```ts
import { ... } from './db';
```

# DESCRIPTION

Determines whether a limit check should run for a creation function.
In test mode checks are skipped unless the caller explicitly requests them
by passing skipLimitCheck=false.

# FILES

- Source: `panel/src/db.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
