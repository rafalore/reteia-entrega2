---
title: NAME
description: bluesky.ts — Build a fully qualified AT Protocol service URL.
audience: developer
tags: [man, pages, bluesky, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: bluesky.ts — Build a fully qualified AT Protocol service URL.
audience: developer
tags: [man, pages, bluesky]
last_verified: 2026-09-21
status: draft
---
# NAME

bluesky.ts — Build a fully qualified AT Protocol service URL.

# SYNOPSIS

```ts
import { ... } from './bluesky';
```

# DESCRIPTION

Build a fully qualified AT Protocol service URL.
@param service - Service hostname or full URL (e.g. "bsky.social").
@param path - RPC path starting with "/".
@returns Normalized service URL.

# FILES

- Source: `panel/src/bluesky.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
