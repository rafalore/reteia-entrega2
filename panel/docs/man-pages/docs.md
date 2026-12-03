---
title: NAME
description: docs.ts — docs.ts - Markdown documentation browser and search.
audience: developer
tags: [man, pages, docs, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: docs.ts — docs.ts - Markdown documentation browser and search.
audience: developer
tags: [man, pages, docs]
last_verified: 2026-09-21
status: draft
---
# NAME

docs.ts — docs.ts - Markdown documentation browser and search.

# SYNOPSIS

```ts
import { ... } from './docs';
```

# DESCRIPTION

docs.ts - Markdown documentation browser and search.

This module reads guide files from the local docs/ directory, renders them
to HTML (including Obsidian-style wiki-links), exposes a searchable index,
and builds category navigation from docs/INDEX.md. All filesystem access is
guarded to stay inside DOCS_ROOT.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/docs.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
