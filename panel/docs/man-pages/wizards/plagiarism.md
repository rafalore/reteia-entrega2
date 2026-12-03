---
title: NAME
description: plagiarism.ts — plagiarism.ts - Originality verification wizard configuration
audience: developer
tags: [man, pages, wizards, plagiarism, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: plagiarism.ts — plagiarism.ts - Originality verification wizard configuration
audience: developer
tags: [man, pages, plagiarism]
last_verified: 2026-09-21
status: draft
---
# NAME

plagiarism.ts — plagiarism.ts - Originality verification wizard configuration

# SYNOPSIS

```ts
import { ... } from './plagiarism';
```

# DESCRIPTION

plagiarism.ts - Originality verification wizard configuration

Defines the plagiarism and originality-checking wizard. It configures
a layered detection strategy using local embeddings, public web search,
and Copyleaks as a paid fallback. The wizard persists provider URLs and
encrypted API keys for use by the draft review pipeline.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/wizards/plagiarism.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
