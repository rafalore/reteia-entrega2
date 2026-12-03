---
title: NAME
description: prompt-factory.ts — prompt-factory.ts - Build system prompts from the brand knowledge base.
audience: developer
tags: [man, pages, prompt, factory]
last_verified: 2026-09-21
status: draft
---
# NAME

prompt-factory.ts — prompt-factory.ts - Build system prompts from the brand knowledge base.

# SYNOPSIS

```ts
import { ... } from './prompt-factory';
```

# DESCRIPTION

prompt-factory.ts - Build system prompts from the brand knowledge base.

Contains one genuinely tailored template per scope (master prompts, social
networks, blog/ads/inbox/video/newsletter) plus the KB context injection
(identity, audience, tone, forbidden phrases, allowed claims). Prompts are
generated as drafts; activation and versioning live in versions.ts.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/prompt-factory.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
