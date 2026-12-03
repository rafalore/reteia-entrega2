---
title: NAME
description: telegram.ts — telegram.ts - Telegram Bot API social connector.
audience: developer
tags: [man, pages, telegram]
last_verified: 2026-09-21
status: draft
---
# NAME

telegram.ts — telegram.ts - Telegram Bot API social connector.

# SYNOPSIS

```ts
import { ... } from './telegram';
```

# DESCRIPTION

telegram.ts - Telegram Bot API social connector.

Handles Telegram bot account linking, validation, chat info retrieval,
and publishing text/photo messages through the Telegram Bot API
(https://core.telegram.org/bots/api). CW-112 adds inline keyboard buttons,
a HITL approval flow (approve/reject buttons answered by POST /webhooks/telegram)
and Business Bots support (business_connection_id, Bot API 7.2+).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/telegram.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
