---
title: NAME
description: cron.ts — cron.ts - Parser minimal de expresiones cron de 5 campos (CW-93, slice 2).
audience: developer
tags: [man, pages, cron]
last_verified: 2026-09-21
status: draft
---
# NAME

cron.ts — cron.ts - Parser minimal de expresiones cron de 5 campos (CW-93, slice 2).

# SYNOPSIS

```ts
import { ... } from './cron';
```

# DESCRIPTION

cron.ts - Parser minimal de expresiones cron de 5 campos (CW-93, slice 2).

Soporta: asterisco (cualquier valor), pasos cada N, valores sueltos,
listas separadas por coma y rangos con o sin paso, en los campos minuto
(0-59), hora (0-23), dia del mes (1-31), mes (1-12)
y dia de la semana (0-6, 0 = domingo).

Semantica dom/dow: si AMBOS estan restringidos, vale la convencion Vixie
(dispara si cualquiera de los dos coincide); si uno es `*`, manda el otro.

Sin dependencias externas: el panel no tiene parser de cron y no vale
agregar una solo para esto. El computo del proximo disparo avanza dia a
dia (no minuto a minuto), asi que expresiones raras como `0 0 29 2 *`
no cuelgan el tick.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/cron.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
