---
title: NAME
description: email-routes.ts — email-routes.ts - HTTP routes for email provider configuration and campaigns.
audience: developer
tags: [man, pages, email, routes, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: email-routes.ts — email-routes.ts - HTTP routes for email provider configuration and campaigns.
audience: developer
tags: [man, pages, email, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

email-routes.ts — email-routes.ts - HTTP routes for email provider configuration and campaigns.

# SYNOPSIS

```ts
import { ... } from './email-routes';
```

# DESCRIPTION

email-routes.ts - HTTP routes for email provider configuration and campaigns.

This file registers admin UI endpoints for managing email provider credentials
plus API endpoints to preview, test, schedule, and send email campaigns tied
to content drafts. Provider selection falls back to the first enabled config.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/email-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
