---
title: NAME
description: extract.ts — extract.ts - Consolidate knowledge sources into the brand knowledge base.
audience: developer
tags: [man, pages, extract]
last_verified: 2026-09-21
status: draft
---
# NAME

extract.ts — extract.ts - Consolidate knowledge sources into the brand knowledge base.

# SYNOPSIS

```ts
import { ... } from './extract';
```

# DESCRIPTION

extract.ts - Consolidate knowledge sources into the brand knowledge base.

Gathers all `ready` knowledge sources for a company and asks the active
LLM (via generateContent, so the user's LLM config is respected) to merge
them into a single structured JSON knowledge base. The result is upserted
into `brand_knowledge_base` as a draft for human review.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/extract.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
