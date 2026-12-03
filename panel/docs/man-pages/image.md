---
title: NAME
description: image.ts — Recorta/resizea una imagen master a las dimensiones objetivo usando cover centrado.
audience: developer
tags: [man, pages, image, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: image.ts — Recorta/resizea una imagen master a las dimensiones objetivo usando cover centrado.
audience: developer
tags: [man, pages, image]
last_verified: 2026-09-21
status: draft
---
# NAME

image.ts — Recorta/resizea una imagen master a las dimensiones objetivo usando cover centrado.

# SYNOPSIS

```ts
import { ... } from './image';
```

# DESCRIPTION

Recorta/resizea una imagen master a las dimensiones objetivo usando cover centrado.
Si la imagen es más ancha que el objetivo, escala por altura y recorta los costados.
Si es más alta, escala por ancho y recorta arriba/abajo.

# FILES

- Source: `panel/src/image.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
