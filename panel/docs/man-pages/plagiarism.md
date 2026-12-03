---
title: NAME
description: plagiarism.ts — Plagiarism / originality checker.
audience: developer
tags: [man, pages, plagiarism, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: plagiarism.ts — Plagiarism / originality checker.
audience: developer
tags: [man, pages, plagiarism]
last_verified: 2026-09-21
status: draft
---
# NAME

plagiarism.ts — Plagiarism / originality checker.

# SYNOPSIS

```ts
import { ... } from './plagiarism';
```

# DESCRIPTION

Plagiarism / originality checker.

Estrategia de capas:
1. Similitud local con embeddings + cosine similarity (siempre disponible).
2. Búsqueda web: DuckDuckGo Lite y/o SearxNG self-hosted.
3. Fallback pago: Copyleaks API (cliente paga su propio token).

# FILES

- Source: `panel/src/plagiarism.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
