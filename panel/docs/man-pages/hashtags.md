---
title: NAME
description: hashtags.ts — No vienen de seeds globales - se calculan desde company_name / website_name
audience: developer
tags: [man, pages, hashtags]
last_verified: 2026-09-21
status: draft
---
# NAME

hashtags.ts — No vienen de seeds globales: se calculan desde company_name / website_name

# SYNOPSIS

```ts
import { ... } from './hashtags';
```

# DESCRIPTION

@summary Tags branded derivados de la brand config del tenant (CW-100).

No vienen de seeds globales: se calculan desde company_name / website_name
de getBrand(). Sin brand config cargada devuelve [] (nada genérico).

# FILES

- Source: `panel/src/hashtags.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
