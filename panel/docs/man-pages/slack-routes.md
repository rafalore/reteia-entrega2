---
title: NAME
description: slack-routes.ts — slack-routes.ts - Slack notification settings routes
audience: developer
tags: [man, pages, slack, routes, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: slack-routes.ts — slack-routes.ts - Slack notification settings routes
audience: developer
tags: [man, pages, slack, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

slack-routes.ts — slack-routes.ts - Slack notification settings routes

# SYNOPSIS

```ts
import { ... } from './slack-routes';
```

# DESCRIPTION

slack-routes.ts - Slack notification settings routes

Registers the /admin/settings/slack UI and API endpoints that let
administrators configure Slack incoming-webhook notifications. The module
persists encrypted secrets, toggles individual alert channels, and provides a
connection test. It depends on the slack-notify module for runtime config and
message delivery.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/slack-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
