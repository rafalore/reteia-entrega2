---
title: NAME
description: twitch-views.ts — twitch-views.ts - Twitch connector HTML views
audience: developer
tags: [man, pages, twitch, views]
last_verified: 2026-09-21
status: draft
---
# NAME

twitch-views.ts — twitch-views.ts - Twitch connector HTML views

# SYNOPSIS

```ts
import { ... } from './twitch-views';
```

# DESCRIPTION

twitch-views.ts - Twitch connector HTML views

Provides Spanish-language page renderers for the Twitch account list,
OAuth connection flow, account detail, and stream status card. Views are
kept in a dedicated file so the Lead can wire them without touching the
shared views.ts hot file.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/twitch-views.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
