---
title: NAME
description: twitch-routes.ts — twitch-routes.ts - Twitch connector HTTP routes
audience: developer
tags: [man, pages, twitch, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

twitch-routes.ts — twitch-routes.ts - Twitch connector HTTP routes

# SYNOPSIS

```ts
import { ... } from './twitch-routes';
```

# DESCRIPTION

twitch-routes.ts - Twitch connector HTTP routes

Wires the Twitch OAuth flow, account management UI, stream status page and
JSON API into the Hono app. The module delegates Twitch API calls to
twitch.ts and persists accounts through the db helpers.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/twitch-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
