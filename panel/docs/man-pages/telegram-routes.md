---
title: NAME
description: telegram-routes.ts — telegram-routes.ts - Telegram bot account management and publishing routes.
audience: developer
tags: [man, pages, telegram, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

telegram-routes.ts — telegram-routes.ts - Telegram bot account management and publishing routes.

# SYNOPSIS

```ts
import { ... } from './telegram-routes';
```

# DESCRIPTION

telegram-routes.ts - Telegram bot account management and publishing routes.

Provides CRUD endpoints for Telegram accounts (/admin/telegram) and the API
used by the editorial workflow to publish drafts through the Telegram Bot API.
Every create, update, delete, test, and publish action is audited through RBAC.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/telegram-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
