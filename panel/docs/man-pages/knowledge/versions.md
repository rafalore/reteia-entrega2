---
title: NAME
description: versions.ts — versions.ts - Versioning for factory-generated prompts.
audience: developer
tags: [man, pages, versions]
last_verified: 2026-09-21
status: draft
---
# NAME

versions.ts — versions.ts - Versioning for factory-generated prompts.

# SYNOPSIS

```ts
import { ... } from './versions';
```

# DESCRIPTION

versions.ts - Versioning for factory-generated prompts.

Every generated prompt is stored in `prompt_versions` as a draft. Activating
a version archives the previously active one for the same scope AND writes
the content into the existing `prompts` table using the same mechanism the
admin UI uses (getPromptByName + updatePrompt / createPrompt), so the rest
of the panel keeps resolving prompts exactly as before.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/versions.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
