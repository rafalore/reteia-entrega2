---
title: NAME
description: ads-connectors.ts — Validates whether an ad account's stored OAuth scopes include all required scopes.
audience: developer
tags: [man, pages, ads, connectors, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: ads-connectors.ts — Validates whether an ad account's stored OAuth scopes include all required scopes.
audience: developer
tags: [man, pages, ads, connectors]
last_verified: 2026-09-21
status: draft
---
# NAME

ads-connectors.ts — Validates whether an ad account's stored OAuth scopes include all required scopes.

# SYNOPSIS

```ts
import { ... } from './ads-connectors';
```

# DESCRIPTION

Validates whether an ad account's stored OAuth scopes include all required scopes.

@summary Scope-based access control for ads write operations. When no scope
metadata exists the check is permissive so legacy accounts keep working.
@param account - Ads account whose metadata contains granted scopes.
@param requiredScopes - List of required scope identifiers.
@returns Object indicating whether the scopes are sufficient and an optional error message.
@example
const result = validateAdsScopes(account, ['ads_management']);

# FILES

- Source: `panel/src/ads-connectors.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
