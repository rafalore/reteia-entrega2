---
title: NAME
description: embed.ts — embed.ts - Embeddable chat widget for client websites.
audience: developer
tags: [man, pages, embed]
last_verified: 2026-09-21
status: draft
---
# NAME

embed.ts — embed.ts - Embeddable chat widget for client websites.

# SYNOPSIS

```ts
import { ... } from './embed';
```

# DESCRIPTION

embed.ts - Embeddable chat widget for client websites.

Serves a zero-dependency vanilla JS widget (GET /embed.js) that any static
site can load with a single <script> tag, plus the JSON endpoint it calls
(POST /api/embed/chat). Answers are grounded on the company knowledge base
(knowledge_sources, company 1): term-frequency retrieval over the ready
sources (no embeddings, keeps it cheap), top 3 snippets wrapped in <info>
blocks, and a strict system prompt that forbids inventing data. When no
provider is available or generation fails, it falls back to the raw
snippets; when the KB is empty it answers a friendly generic greeting
without calling the LLM at all.

Gating lives in app_settings:
embed_chat_enabled  ('true' to activate)
embed_chat_domains  (comma-separated allowlist; empty = all domains)

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/embed.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
