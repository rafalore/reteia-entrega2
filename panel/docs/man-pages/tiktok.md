---
title: NAME
description: tiktok.ts — const url = getTiktokAuthUrl(state);
audience: developer
tags: [man, pages, tiktok, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: tiktok.ts — const url = getTiktokAuthUrl(state);
audience: developer
tags: [man, pages, tiktok]
last_verified: 2026-09-21
status: draft
---
# NAME

tiktok.ts — const url = getTiktokAuthUrl(state);

# SYNOPSIS

```ts
import { ... } from './tiktok';
```

# DESCRIPTION

@summary Build the TikTok OAuth authorization URL.
@param state - CSRF/state value to round-trip.
@returns Full authorization URL.
@example
const url = getTiktokAuthUrl(state);

# FILES

- Source: `panel/src/tiktok.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
