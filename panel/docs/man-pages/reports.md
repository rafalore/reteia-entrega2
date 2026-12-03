---
title: NAME
description: reports.ts — reports.ts - Generate daily, weekly, and A/B test reports
audience: developer
tags: [man, pages, reports, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: reports.ts — reports.ts - Generate daily, weekly, and A/B test reports
audience: developer
tags: [man, pages, reports]
last_verified: 2026-09-21
status: draft
---
# NAME

reports.ts — reports.ts - Generate daily, weekly, and A/B test reports

# SYNOPSIS

```ts
import { ... } from './reports';
```

# DESCRIPTION

reports.ts - Generate daily, weekly, and A/B test reports

Aggregates panel activity from the local SQLite database and formats it
as plain text and HTML. Daily and weekly reports count drafts, generations,
publications, and scheduled posts, while A/B test reports compute per-variant
engagement metrics and pick a winner.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/reports.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
