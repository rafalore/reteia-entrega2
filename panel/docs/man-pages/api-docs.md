---
title: NAME
description: api-docs.ts — api-docs.ts - API reference scanner and generator.
audience: developer
tags: [man, pages, api, docs]
last_verified: 2026-09-21
status: draft
---
# NAME

api-docs.ts — api-docs.ts - API reference scanner and generator.

# SYNOPSIS

```ts
import { ... } from './api-docs';
```

# DESCRIPTION

api-docs.ts - API reference scanner and generator.

Scans panel route modules and the MCP server source to produce an
OpenAPI-like specification and a Spanish user guide. The generator is
invoked by `scripts/generate-api-docs.ts` to update static docs.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/api-docs.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
