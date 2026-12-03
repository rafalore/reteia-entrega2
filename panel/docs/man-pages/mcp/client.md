---
title: NAME
description: client.ts — Minimal client that speaks the MCP REST-by-method transport used by the
audience: developer
tags: [man, pages, mcp, client, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: client.ts — Minimal client that speaks the MCP REST-by-method transport used by the
audience: developer
tags: [man, pages, client]
last_verified: 2026-09-21
status: draft
---
# NAME

client.ts — Minimal client that speaks the MCP REST-by-method transport used by the

# SYNOPSIS

```ts
import { ... } from './client';
```

# DESCRIPTION

@file mcp/client.ts
@brief Generic JSON-RPC MCP client for Reteia.

Minimal client that speaks the MCP REST-by-method transport used by the
SgChat server and by Reteia's own MCP server. It handles initialize,
tools/list and tools/call with Bearer/X-Api-Key auth and returns typed
results or structured errors.

@module mcp/client

# FILES

- Source: `panel/src/mcp/client.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
