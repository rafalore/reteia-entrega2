---
title: NAME
description: extension-api.ts — extension-api.ts - Browser extension API routes for the Reteia panel
audience: developer
tags: [man, pages, extension, api, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: extension-api.ts — extension-api.ts - Browser extension API routes for the Reteia panel
audience: developer
tags: [man, pages, extension, api]
last_verified: 2026-09-21
status: draft
---
# NAME

extension-api.ts — extension-api.ts - Browser extension API routes for the Reteia panel

# SYNOPSIS

```ts
import { ... } from './extension-api';
```

# DESCRIPTION

extension-api.ts - Browser extension API routes for the Reteia panel

Registers Hono endpoints that receive clipped web content from the Reteia
browser extension, validate an API key, generate a social post via the LLM,
and store the result as a manual draft for review inside the admin panel.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/extension-api.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
