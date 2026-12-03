---
title: NAME
description: api-keys.ts — api-keys.ts - API key issuance, revocation, and verification for external integrations.
audience: developer
tags: [man, pages, api, keys, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: api-keys.ts — api-keys.ts - API key issuance, revocation, and verification for external integrations.
audience: developer
tags: [man, pages, api, keys]
last_verified: 2026-09-21
status: draft
---
# NAME

api-keys.ts — api-keys.ts - API key issuance, revocation, and verification for external integrations.

# SYNOPSIS

```ts
import { ... } from './api-keys';
```

# DESCRIPTION

api-keys.ts - API key issuance, revocation, and verification for external integrations.

This module manages long-lived API keys stored in SQLite. Keys are hashed with
SHA-256 before persistence, verified in constant time, and scoped to specific
capabilities such as the browser extension quick-post feature. It is used by
the admin panel UI and by incoming API requests that authenticate via key.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/api-keys.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
