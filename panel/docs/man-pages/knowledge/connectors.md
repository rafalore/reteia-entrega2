---
title: NAME
description: connectors.ts — connectors.ts - Sync logic for external knowledge connectors.
audience: developer
tags: [man, pages, connectors]
last_verified: 2026-09-21
status: draft
---
# NAME

connectors.ts — connectors.ts - Sync logic for external knowledge connectors.

# SYNOPSIS

```ts
import { ... } from './connectors';
```

# DESCRIPTION

connectors.ts - Sync logic for external knowledge connectors.

A connector is an external source that feeds the brand knowledge base:
a local SQLite database, a Google Drive folder or an MCP server. Each sync
extracts plain text and (re)creates `knowledge_sources` rows of type
`database`, `gdrive` or `mcp` with a `connector:{id}:` uri prefix, so one
connector always maps to the same replaceable set of sources.

All user-facing copy is Spanish; code and comments are English. Network
access goes through an injectable fetch implementation so tests stay
hermetic.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/connectors.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
