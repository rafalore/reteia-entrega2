---
title: NAME
description: automation-webhooks.ts — automation-webhooks module
audience: developer
tags: [man, pages, automation, webhooks]
last_verified: 2026-09-21
status: draft
---
# NAME

automation-webhooks.ts — automation-webhooks module

# SYNOPSIS

```ts
import { ... } from './automation-webhooks';
```

# DESCRIPTION

@summary Sign a webhook body with HMAC-SHA256.

@param secret - Shared secret.
@param body - Raw body string to sign.
@returns Hex signature.

# FILES

- Source: `panel/src/automation-webhooks.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
