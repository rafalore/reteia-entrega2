---
title: NAME
description: docs-chat.ts — docs-chat.ts - Documentation chatbot - chunking, retrieval, answers, feedback.
audience: developer
tags: [man, pages, docs, chat]
last_verified: 2026-09-21
status: draft
---
# NAME

docs-chat.ts — docs-chat.ts - Documentation chatbot: chunking, retrieval, answers, feedback.

# SYNOPSIS

```ts
import { ... } from './docs-chat';
```

# DESCRIPTION

docs-chat.ts - Documentation chatbot: chunking, retrieval, answers, feedback.

Splits every markdown guide under docs/ into section chunks (heading →
content until the next heading), keeps the index in memory with an
on-demand rebuild, retrieves the top-k chunks for a user question reusing
the searchDocs scoring weights (title 10 / heading 5 / meta 3 / body 1),
and answers through the system LLM router (src/llm.ts). When no provider
is available or generation fails, it falls back to returning the raw top
chunks with deep links.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/docs-chat.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
