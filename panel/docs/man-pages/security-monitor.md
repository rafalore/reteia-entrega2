---
title: NAME
description: security-monitor.ts — Record an authentication or authorization failure for an IP.
audience: developer
tags: [man, pages, security, monitor, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: security-monitor.ts — Record an authentication or authorization failure for an IP.
audience: developer
tags: [man, pages, security, monitor]
last_verified: 2026-09-21
status: draft
---
# NAME

security-monitor.ts — Record an authentication or authorization failure for an IP.

# SYNOPSIS

```ts
import { ... } from './security-monitor';
```

# DESCRIPTION

Record an authentication or authorization failure for an IP.
Triggers a security event when many 401/403 responses occur in a short window.

# FILES

- Source: `panel/src/security-monitor.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
