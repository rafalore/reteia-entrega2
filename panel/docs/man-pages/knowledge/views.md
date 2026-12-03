---
title: NAME
description: views.ts — knowledge/views.ts - Brand Knowledge Base + Prompt Factory wizard UI.
audience: developer
tags: [man, pages, views]
last_verified: 2026-09-21
status: draft
---
# NAME

views.ts — knowledge/views.ts - Brand Knowledge Base + Prompt Factory wizard UI.

# SYNOPSIS

```ts
import { ... } from './views';
```

# DESCRIPTION

knowledge/views.ts - Brand Knowledge Base + Prompt Factory wizard UI.

Renders the /admin/knowledge page: a four-step, anchor-navigated wizard
(Sources -> Review KB -> Generate prompts -> Validate & activate) that
talks to the REST API under /admin/api/knowledge/*.

All user-facing copy is Spanish; code and comments are English. The page is
server-rendered HTML with a vanilla JS inline script, following the same
conventions as the rest of the panel (layout/escapeHtml from views.ts,
icons from icons.ts, info boxes and wizard CSS from wizard-framework.ts).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/views.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
