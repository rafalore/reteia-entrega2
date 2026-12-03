---
title: NAME
description: grammar-routes.ts — grammar-routes.ts - Grammar checker configuration and API routes
audience: developer
tags: [man, pages, grammar, routes, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: grammar-routes.ts — grammar-routes.ts - Grammar checker configuration and API routes
audience: developer
tags: [man, pages, grammar, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

grammar-routes.ts — grammar-routes.ts - Grammar checker configuration and API routes

# SYNOPSIS

```ts
import { ... } from './grammar-routes';
```

# DESCRIPTION

grammar-routes.ts - Grammar checker configuration and API routes

Provides the /admin/grammar-config UI for managing the LanguageTool,
Ollama, and cloud fallback grammar checker stack, plus an internal API used
by the WYSIWYG editor to check text on demand. Settings are persisted
through the grammar-checker module and audited via RBAC.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/grammar-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
