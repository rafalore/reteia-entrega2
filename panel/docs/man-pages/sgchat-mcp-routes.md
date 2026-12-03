---
title: NAME
description: sgchat-mcp-routes.ts — Allows administrators to enable/disable and configure Reteia's consumption
audience: developer
tags: [man, pages, sgchat, mcp, routes, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: sgchat-mcp-routes.ts — Allows administrators to enable/disable and configure Reteia's consumption
audience: developer
tags: [man, pages, sgchat, mcp, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

sgchat-mcp-routes.ts — Allows administrators to enable/disable and configure Reteia's consumption

# SYNOPSIS

```ts
import { ... } from './sgchat-mcp-routes';
```

# DESCRIPTION

@file sgchat-mcp-routes.ts
@brief Admin UI and API routes for the SgChat MCP consumer.

Allows administrators to enable/disable and configure Reteia's consumption
of SgChat backend MCP tools (llm.route, guard.check, rag.query, chat.send).
Secrets are encrypted at rest. A test button verifies JWT login + discovery.

@module sgchat-mcp-routes

# FILES

- Source: `panel/src/sgchat-mcp-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
