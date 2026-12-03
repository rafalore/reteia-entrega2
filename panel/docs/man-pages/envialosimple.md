---
title: NAME
description: envialosimple.ts — envialosimple.ts - EnvialoSimple (esmsv) API v4 client and configuration.
audience: developer
tags: [man, pages, envialosimple]
last_verified: 2026-10-20
status: draft
---
# NAME

envialosimple.ts — envialosimple.ts - EnvialoSimple (esmsv) API v4 client and configuration.

# SYNOPSIS

```ts
import { ... } from './envialosimple';
```

# DESCRIPTION

envialosimple.ts - EnvialoSimple (esmsv) API v4 client and configuration.

Loads the EnvialoSimple API key from app_settings (encrypted, write-only in
the UI) falling back to the ENVIALOSIMPLE_API_KEY env var, and exposes a
small fetch-based client for the API v4 endpoints used by the panel
(administrator profile and contact lists). The legacy v3 API is deprecated
and intentionally not supported.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/envialosimple.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
