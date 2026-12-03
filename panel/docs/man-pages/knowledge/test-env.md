---
title: NAME
description: test-env.ts — test-env.ts - Safe environment defaults for the knowledge module tests.
audience: developer
tags: [man, pages, test, env]
last_verified: 2026-09-21
status: draft
---
# NAME

test-env.ts — test-env.ts - Safe environment defaults for the knowledge module tests.

# SYNOPSIS

```ts
import { ... } from './test-env';
```

# DESCRIPTION

test-env.ts - Safe environment defaults for the knowledge module tests.

Imported FIRST by the connector tests (import order matters: module side
effects run before later imports) so config.ts never throws on a machine
without SESSION_SECRET, and so a stray run without DATABASE_PATH never
touches the real panel database.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/test-env.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
