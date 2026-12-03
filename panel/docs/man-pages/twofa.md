---
title: NAME
description: twofa.ts — supervisor ni operador como tales - se mapea owner→super_admin y
audience: developer
tags: [man, pages, twofa]
last_verified: 2026-09-21
status: draft
---
# NAME

twofa.ts — supervisor ni operador como tales: se mapea owner→super_admin y

# SYNOPSIS

```ts
import { ... } from './twofa';
```

# DESCRIPTION

@summary Roles del contrato. El sistema real no tiene partner_admin,
supervisor ni operador como tales: se mapea owner→super_admin y
usuario con tenant→admin_tenant (ver mapContractRole).

# FILES

- Source: `panel/src/twofa.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
