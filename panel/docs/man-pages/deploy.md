---
title: NAME
description: deploy.ts — deploy.ts - Build and deploy orchestration for the Reteia panel.
audience: developer
tags: [man, pages, deploy, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: deploy.ts — deploy.ts - Build and deploy orchestration for the Reteia panel.
audience: developer
tags: [man, pages, deploy]
last_verified: 2026-09-21
status: draft
---
# NAME

deploy.ts — deploy.ts - Build and deploy orchestration for the Reteia panel.

# SYNOPSIS

```ts
import { ... } from './deploy';
```

# DESCRIPTION

deploy.ts - Build and deploy orchestration for the Reteia panel.

This module drives the Astro site build process and copies the resulting
assets to one or more configured website destinations. It supports a mock
mode for safe local testing and truncates long command outputs so they can
be shown in the admin UI without overwhelming the logs.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/deploy.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
