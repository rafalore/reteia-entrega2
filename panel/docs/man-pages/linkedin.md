---
title: NAME
description: linkedin.ts — linkedin module
audience: developer
tags: [man, pages, linkedin, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: linkedin.ts — CW-110 - LinkedIn sunsetea versiones viejas (la 202306 queda fuera de soporte
audience: developer
tags: [man, pages, linkedin]
last_verified: 2026-09-21
status: draft
---
# NAME

linkedin.ts — CW-110: LinkedIn sunsetea versiones viejas (la 202306 queda fuera de soporte

# SYNOPSIS

```ts
import { ... } from './linkedin';
```

# DESCRIPTION

@summary Version de la API de LinkedIn usada en los headers `LinkedIn-Version`.

CW-110: LinkedIn sunsetea versiones viejas (la 202306 queda fuera de soporte
y la 202510 lo hace el 15/oct/2026), asi que el conector apunta siempre a
la version vigente declarada en los docs oficiales. Las llamadas REST
(/rest/posts) y de analytics la envian en cada request.

# FILES

- Source: `panel/src/linkedin.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
