---
title: NAME
description: notifications.ts — notifications.ts - Avisos al usuario del runtime agentico v2 (CW-90, slice 3).
audience: developer
tags: [man, pages, notifications]
last_verified: 2026-09-21
status: draft
---
# NAME

notifications.ts — notifications.ts - Avisos al usuario del runtime agentico v2 (CW-90, slice 3).

# SYNOPSIS

```ts
import { ... } from './notifications';
```

# DESCRIPTION

notifications.ts - Avisos al usuario del runtime agentico v2 (CW-90, slice 3).

Cada vez que una corrida se pausa o escala a revision humana, el usuario
recibe UNA notificacion por corrida y tipo (el dedup natural de
`createNotification` une avisos identicos no leidos en la ventana de 15
min: el titulo lleva el id corto de la corrida, asi corridas distintas
generan avisos distintos). Reusa la tabla global `notifications`; no hay
tabla nueva.

Todo OFF-by-default: solo el orchestrator v2 llama a estas funciones.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/notifications.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
