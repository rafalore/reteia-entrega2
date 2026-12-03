---
title: NAME
description: looker-studio-routes.ts — looker-studio-routes.ts - Admin routes for Looker Studio integration
audience: developer
tags: [man, pages, looker, studio, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

looker-studio-routes.ts — looker-studio-routes.ts - Admin routes for Looker Studio integration

# SYNOPSIS

```ts
import { ... } from './looker-studio-routes';
```

# DESCRIPTION

looker-studio-routes.ts - Admin routes for Looker Studio integration

Registers the /admin/integrations/looker-studio UI and the OAuth/API routes.
Connects with Google Looker Studio (Data Studio) using OAuth 2.0, persists
encrypted tokens and updates connection status after exchange and test.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/looker-studio-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
