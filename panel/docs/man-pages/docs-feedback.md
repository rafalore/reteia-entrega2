---
title: NAME
description: docs-feedback.ts — docs-feedback.ts - Public docs page feedback (👍/👎) storage + rate limit.
audience: developer
tags: [man, pages, docs, feedback]
last_verified: 2026-09-21
status: draft
---
# NAME

docs-feedback.ts — docs-feedback.ts - Public docs page feedback (👍/👎) storage + rate limit.

# SYNOPSIS

```ts
import { ... } from './docs-feedback';
```

# DESCRIPTION

docs-feedback.ts - Public docs page feedback (👍/👎) storage + rate limit.

Persists votes to docs/feedback.json (one JSON array, append-only, capped)
with an atomic temp+rename write, and applies a light in-memory
sliding-window rate limit per client IP. Used by POST /docs/feedback.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/docs-feedback.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
