---
title: NAME
description: ads-job-queue.ts — Inserts a new pending ads job into the queue.
audience: developer
tags: [man, pages, ads, job, queue, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: ads-job-queue.ts — Inserts a new pending ads job into the queue.
audience: developer
tags: [man, pages, ads, job, queue]
last_verified: 2026-09-21
status: draft
---
# NAME

ads-job-queue.ts — Inserts a new pending ads job into the queue.

# SYNOPSIS

```ts
import { ... } from './ads-job-queue';
```

# DESCRIPTION

Inserts a new pending ads job into the queue.
@param type - Job type (sync_metrics, create_campaign, etc.).
@param payload - Arbitrary JSON-serializable payload for the handler.
@param platform - Optional platform/channel the job belongs to.
@returns The created ads job record.

# FILES

- Source: `panel/src/ads-job-queue.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
