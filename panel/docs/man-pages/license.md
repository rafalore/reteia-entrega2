---
title: NAME
description: license.ts — módulo stub de licencia (estado perpetuo, sin servidor externo)
audience: developer
tags: [man, pages, license, name]
last_verified: 2026-09-06
status: draft
---
---
title: NAME
description: license.ts — Tests override it via test-setup.ts (RETEIA_ENV_PATH) to isolate writes
audience: developer
tags: [man, pages, license]
last_verified: 2026-09-21
status: draft
---
# NAME

license.ts — Tests override it via test-setup.ts (RETEIA_ENV_PATH) to isolate writes

# SYNOPSIS

```ts
import { ... } from './license';
```

# DESCRIPTION

@summary Effective path of the .env file where setEnvVar/getInstanceId persist.
Tests override it via test-setup.ts (RETEIA_ENV_PATH) to isolate writes
(INSTANCE_ID) from the panel's real .env.

# FILES

- Source: `panel/src/license.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
