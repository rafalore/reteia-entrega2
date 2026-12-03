---
title: NAME
description: sentiment.ts — Analiza el sentimiento de un texto.
audience: developer
tags: [man, pages, sentiment, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: sentiment.ts — Analiza el sentimiento de un texto.
audience: developer
tags: [man, pages, sentiment]
last_verified: 2026-09-21
status: draft
---
# NAME

sentiment.ts — Analiza el sentimiento de un texto.

# SYNOPSIS

```ts
import { ... } from './sentiment';
```

# DESCRIPTION

Analiza el sentimiento de un texto.
Primero intenta un LLM configurado con un prompt muy corto; si falla o no hay
configuración, usa un puntaje heurístico por palabras clave. Los resultados se
cachean en memoria para evitar re-analizar el mismo texto.

# FILES

- Source: `panel/src/sentiment.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
