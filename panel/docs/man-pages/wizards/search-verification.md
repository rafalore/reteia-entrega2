---
title: NAME
description: search-verification.ts — search-verification.ts - Google Search Console / Bing verification wizard
audience: developer
tags: [man, pages, search, verification]
last_verified: 2026-09-21
status: draft
---
# NAME

search-verification.ts — search-verification.ts - Google Search Console / Bing verification wizard

# SYNOPSIS

```ts
import { ... } from './search-verification';
```

# DESCRIPTION

search-verification.ts - Google Search Console / Bing verification wizard

Guides administrators through proving ownership of a domain so that Reteia
can later submit sitemaps and read search analytics. The wizard only creates
the verification record and prints the required DNS TXT or HTML file; it does
not perform live provider API calls because those require OAuth/app consent.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/wizards/search-verification.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
