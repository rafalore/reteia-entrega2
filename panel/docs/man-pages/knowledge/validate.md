---
title: NAME
description: validate.ts — validate.ts - Test-generate and score candidate prompts against the KB.
audience: developer
tags: [man, pages, validate]
last_verified: 2026-09-21
status: draft
---
# NAME

validate.ts — validate.ts - Test-generate and score candidate prompts against the KB.

# SYNOPSIS

```ts
import { ... } from './validate';
```

# DESCRIPTION

validate.ts - Test-generate and score candidate prompts against the KB.

testPrompt() asks the active LLM for two sample pieces of content using
the candidate prompt, then scores them against the brand knowledge base
(forbidden phrases, claims, tone, format). The pure scoring function
scoreAgainstKb() is exported separately so it can be unit-tested without
calling any LLM.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/validate.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
