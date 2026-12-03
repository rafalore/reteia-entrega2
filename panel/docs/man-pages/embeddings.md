---
title: NAME
description: embeddings.ts — embeddings.ts - Text embedding generation for vector memory.
audience: developer
tags: [man, pages, embeddings, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: embeddings.ts — embeddings.ts - Text embedding generation for vector memory.
audience: developer
tags: [man, pages, embeddings]
last_verified: 2026-09-21
status: draft
---
# NAME

embeddings.ts — embeddings.ts - Text embedding generation for vector memory.

# SYNOPSIS

```ts
import { ... } from './embeddings';
```

# DESCRIPTION

embeddings.ts - Text embedding generation for vector memory.

Wraps Ollama and OpenAI-compatible embedding endpoints, normalizes vectors,
and provides a deterministic keyword-hash fallback when no provider is
available. Used by the RAG search pipeline to score chunk relevance.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/embeddings.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
