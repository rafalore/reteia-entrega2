---
title: NAME
description: facebook.ts — const url = getFacebookAuthUrl(state);
audience: developer
tags: [man, pages, facebook, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: facebook.ts — const url = getFacebookAuthUrl(state);
audience: developer
tags: [man, pages, facebook]
last_verified: 2026-09-21
status: draft
---
# NAME

facebook.ts — const url = getFacebookAuthUrl(state);

# SYNOPSIS

```ts
import { ... } from './facebook';
```

# DESCRIPTION

@summary Build the Facebook OAuth dialog URL.
@param state - CSRF/state value to round-trip.
@returns Full OAuth dialog URL.
@example
const url = getFacebookAuthUrl(state);

# FILES

- Source: `panel/src/facebook.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
