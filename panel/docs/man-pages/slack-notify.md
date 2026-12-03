---
title: NAME
description: slack-notify.ts — Load the current Slack configuration from appsettings.
audience: developer
tags: [man, pages, slack, notify, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: slack-notify.ts — Load the current Slack configuration from app_settings.
audience: developer
tags: [man, pages, slack, notify]
last_verified: 2026-09-21
status: draft
---
# NAME

slack-notify.ts — Load the current Slack configuration from app_settings.

# SYNOPSIS

```ts
import { ... } from './slack-notify';
```

# DESCRIPTION

Load the current Slack configuration from app_settings.
Falls back to the legacy SLACK_WEBHOOK_URL env var when no UI config exists.

# FILES

- Source: `panel/src/slack-notify.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
