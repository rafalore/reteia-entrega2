---
title: NAME
description: trigger-feature.ts — trigger-feature.ts - Feature flags por tipo de trigger (CW-93, slice 1).
audience: developer
tags: [man, pages, trigger, feature]
last_verified: 2026-09-21
status: draft
---
# NAME

trigger-feature.ts — trigger-feature.ts - Feature flags por tipo de trigger (CW-93, slice 1).

# SYNOPSIS

```ts
import { ... } from './trigger-feature';
```

# DESCRIPTION

trigger-feature.ts - Feature flags por tipo de trigger (CW-93, slice 1).

Mismo patron opt-in estricto que agentic_runtime (runtime-feature.ts): cada
tipo de trigger (webhook/schedule/inbox/rss) tiene su flag
`agentic_trigger_<tipo>` que solo prende con un override explicito
`enabled = 1`. Sin override, apagado: nunca se prende solo, y ningun preset
de modulos lo prende (DEFAULT_OFF_FEATURES en modules.ts).

Ademas del flag propio, disparar un trigger exige el runtime agentico
prendido (isAgenticRuntimeEnabled): los triggers son una pieza del runtime,
no un modulo independiente.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/trigger-feature.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
