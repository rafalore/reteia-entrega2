---
title: NAME
description: notifier.ts — notifier.ts - Route panel events to email and Slack subscribers
audience: developer
tags: [man, pages, notifier, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: notifier.ts — notifier.ts - Route panel events to email and Slack subscribers
audience: developer
tags: [man, pages, notifier]
last_verified: 2026-09-21
status: draft
---
# NAME

notifier.ts — notifier.ts - Route panel events to email and Slack subscribers

# SYNOPSIS

```ts
import { ... } from './notifier';
```

# DESCRIPTION

notifier.ts - Route panel events to email and Slack subscribers

Receives notification payloads from the rest of the panel, persists an
internal notification record, and fans the event out to configured email
subscriptions and Slack channels. Event helpers provide a simple API for
generation and publishing lifecycle events.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/notifier.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
