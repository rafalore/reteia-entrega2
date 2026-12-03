---
title: NAME
description: job-handlers.ts — 'test.echo' is a template/example handler - it logs the payload message.
audience: developer
tags: [man, pages, job, handlers]
last_verified: 2026-09-21
status: draft
---
# NAME

job-handlers.ts — 'test.echo' is a template/example handler: it logs the payload message.

# SYNOPSIS

```ts
import { ... } from './job-handlers';
```

# DESCRIPTION

@summary Built-in handlers available to the standalone worker.

'test.echo' is a template/example handler: it logs the payload message.
Real job types (generation, publishing, embeddings) register alongside it.

# FILES

- Source: `panel/src/job-handlers.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
