---
title: NAME
description: ingest.ts — ingest.ts - Knowledge source ingestion for the brand knowledge base.
audience: developer
tags: [man, pages, ingest]
last_verified: 2026-09-21
status: draft
---
# NAME

ingest.ts — ingest.ts - Knowledge source ingestion for the brand knowledge base.

# SYNOPSIS

```ts
import { ... } from './ingest';
```

# DESCRIPTION

ingest.ts - Knowledge source ingestion for the brand knowledge base.

Registers raw knowledge sources (website pages, PDF/DOCX documents, wizard
Q&A pairs and the company's own published posts) into the
`knowledge_sources` table so the extractor can later consolidate them into
a structured brand knowledge base.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/knowledge/ingest.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
