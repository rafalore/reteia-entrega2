---
title: NAME
description: routes.ts — knowledge/routes.ts - Admin API for the brand knowledge base + prompt factory.
audience: developer
tags: [man, pages, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

routes.ts — knowledge/routes.ts - Admin API for the brand knowledge base + prompt factory.

# SYNOPSIS

```ts
import { ... } from './routes';
```

# DESCRIPTION

knowledge/routes.ts - Admin API for the brand knowledge base + prompt factory.

Hono sub-router mounted under /admin/api/knowledge. Implements the REST
contract of WORKFLOW_KB_PROMPT_FACTORY.md: KB read/write, source CRUD,
extraction trigger, consolidation, prompt generation, validation and
version management. All routes are admin-auth protected with the same
permission the prompts module uses.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
