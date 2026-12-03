---
title: NAME
description: ads-rate-limiter.ts — Returns the current rate-limit state for a platform/bucket, loading from the
audience: developer
tags: [man, pages, ads, rate, limiter, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: ads-rate-limiter.ts — Returns the current rate-limit state for a platform/bucket, loading from the
audience: developer
tags: [man, pages, ads, rate, limiter]
last_verified: 2026-09-21
status: draft
---
# NAME

ads-rate-limiter.ts — Returns the current rate-limit state for a platform/bucket, loading from the

# SYNOPSIS

```ts
import { ... } from './ads-rate-limiter';
```

# DESCRIPTION

Returns the current rate-limit state for a platform/bucket, loading from the
in-memory cache or the database and falling back to a platform default.
@param platform - Ads platform identifier.
@param bucket - Rate-limit bucket (default, buc or insights).
@returns Current remaining calls, reset timestamp and last update time.

# FILES

- Source: `panel/src/ads-rate-limiter.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
