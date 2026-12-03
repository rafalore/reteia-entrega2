---
title: NAME
description: account-test.ts — account-test.ts - Listado y test de conexión de cuentas sociales, reusable
audience: developer
tags: [man, pages, account, test]
last_verified: 2026-09-21
status: draft
---
# NAME

account-test.ts — account-test.ts - Listado y test de conexión de cuentas sociales, reusable

# SYNOPSIS

```ts
import { ... } from './account-test';
```

# DESCRIPTION

account-test.ts - Listado y test de conexión de cuentas sociales, reusable
entre la ruta admin (/admin/deploy/api/test-linkedin) y los tools MCP
accounts.list / accounts.test (slice S4 del workflow multi-tenant/MCP).

Soporta el scoping de tenant del MCP server-to-server: cuando se pasa un
tenantId las queries se filtran fail-closed via tenant.ts; sin tenantId el
comportamiento es el legacy de owner (ve todas las cuentas).

Copyright (C) 2024-2026 Reteia core team

This file is part of the Reteia panel. Related files: tenant.ts, mcp/server.ts.
License: see the LICENSE file at the project root.

# FILES

- Source: `panel/src/account-test.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
