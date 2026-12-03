---
title: NAME
description: config.ts — Used at startup for values that the panel cannot safely default.
audience: developer
tags: [man, pages, config, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: config.ts — Used at startup for values that the panel cannot safely default.
audience: developer
tags: [man, pages, config]
last_verified: 2026-09-21
status: draft
---
# NAME

config.ts — Used at startup for values that the panel cannot safely default.

# SYNOPSIS

```ts
import { ... } from './config';
```

# DESCRIPTION

@summary Throw if a required environment variable is missing.

Used at startup for values that the panel cannot safely default.

@param key - Name of the environment variable to read.
@returns The non-empty variable value.
@throws {Error} When the variable is missing or empty.

# FILES

- Source: `panel/src/config.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
