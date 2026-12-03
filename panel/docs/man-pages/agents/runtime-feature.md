---
title: NAME
description: runtime-feature.ts — runtime-feature.ts - Feature flag del runtime agentico v2 (CW-90, slice 3).
audience: developer
tags: [man, pages, runtime, feature]
last_verified: 2026-09-21
status: draft
---
# NAME

runtime-feature.ts — runtime-feature.ts - Feature flag del runtime agentico v2 (CW-90, slice 3).

# SYNOPSIS

```ts
import { ... } from './runtime-feature';
```

# DESCRIPTION

runtime-feature.ts - Feature flag del runtime agentico v2 (CW-90, slice 3).

`agentic_runtime` es el unico modulo con default OFF real: a diferencia del
resto (default ON salvo override explicito), el runtime agentico solo corre
con un override activo (`enabled = 1`). El preset Total del catalogo de
modulos usa el borrado de override para "prender" modulos, lo que en este
caso lo deja apagado: prenderlo exige el toggle individual o
`setFeatureOverride('agentic_runtime', true)`.

OFF-by-default: sin wiring en rutas; este helper solo es consumido por el
runtime y sus tests (CW-92+).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/runtime-feature.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
