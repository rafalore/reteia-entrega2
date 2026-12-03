---
title: NAME
description: task-prompts.ts — Task-specific system prompts and post-processing helpers.
audience: developer
tags: [man, pages, task, prompts, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: task-prompts.ts — Task-specific system prompts and post-processing helpers.
audience: developer
tags: [man, pages, task, prompts]
last_verified: 2026-09-21
status: draft
---
# NAME

task-prompts.ts — Task-specific system prompts and post-processing helpers.

# SYNOPSIS

```ts
import { ... } from './task-prompts';
```

# DESCRIPTION

Task-specific system prompts and post-processing helpers.

Local models (especially smaller instruction-tuned ones) need stricter,
more explicit prompts than frontier cloud models. These prompts are
designed to keep Ollama/7B-class models on-rails for doc, translation
and copy-writing tasks without drifting into meta-text, emojis or
formal "usted".

# FILES

- Source: `panel/src/task-prompts.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
