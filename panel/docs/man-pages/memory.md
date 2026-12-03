---
title: NAME
description: memory.ts — memory.ts - Persistent vector memory for the AI panel
audience: developer
tags: [man, pages, memory, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: memory.ts — memory.ts - Persistent vector memory for the AI panel
audience: developer
tags: [man, pages, memory]
last_verified: 2026-09-21
status: draft
---
# NAME

memory.ts — memory.ts - Persistent vector memory for the AI panel

# SYNOPSIS

```ts
import { ... } from './memory';
```

# DESCRIPTION

memory.ts - Persistent vector memory for the AI panel

Provides long-term storage and semantic retrieval of content, decisions and
context across sessions. Items are embedded with the project's embedding
service and ranked by cosine similarity at query time. This module is the
backing store for the panel's "memory" capabilities and for periodic
ingestion of MEMORY.md summaries.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/memory.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
