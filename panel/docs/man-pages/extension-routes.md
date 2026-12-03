---
title: NAME
description: extension-routes.ts — extension-routes.ts - Browser extension management routes
audience: developer
tags: [man, pages, extension, routes, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: extension-routes.ts — extension-routes.ts - Browser extension management routes
audience: developer
tags: [man, pages, extension, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

extension-routes.ts — extension-routes.ts - Browser extension management routes

# SYNOPSIS

```ts
import { ... } from './extension-routes';
```

# DESCRIPTION

extension-routes.ts - Browser extension management routes

This module registers the /admin/extension UI and API routes used to
configure the Reteia browser extension: generating scoped API keys,
testing connectivity, and downloading the packaged extension ZIP.
It relies on the api-keys module for credential lifecycle and on the
views module for server-rendered HTML pages.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/extension-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
