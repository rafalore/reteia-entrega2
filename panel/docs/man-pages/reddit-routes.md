---
title: NAME
description: reddit-routes.ts — reddit-routes.ts - Admin UI and JSON API routes for Reddit accounts.
audience: developer
tags: [man, pages, reddit, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

reddit-routes.ts — reddit-routes.ts - Admin UI and JSON API routes for Reddit accounts.

# SYNOPSIS

```ts
import { ... } from './reddit-routes';
```

# DESCRIPTION

reddit-routes.ts - Admin UI and JSON API routes for Reddit accounts.

Registers list, connect, OAuth callback, detail, test and delete routes under
/admin/reddit plus JSON endpoints under /admin/api/reddit. The module is
designed to be mounted via registerRedditRoutes() without touching the main
application entry point.

Related files:
- panel/src/reddit.ts        OAuth / publishing connector functions.
- panel/src/reddit-views.ts  Spanish server-rendered pages.
- panel/src/db.ts            RedditAccount persistence helpers.

# FILES

- Source: `panel/src/reddit-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
