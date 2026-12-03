---
title: NAME
description: threads.ts — Publish a carousel (2-10 images) to Threads (CW-117).
audience: developer
tags: [man, pages, threads]
last_verified: 2026-09-21
status: draft
---
# NAME

threads.ts — Publish a carousel (2-10 images) to Threads (CW-117).

# SYNOPSIS

```ts
import { ... } from './threads';
```

# DESCRIPTION

Publish a carousel (2-10 images) to Threads (CW-117).
Requires the `threads_carousels` toggle: child IMAGE containers are created
with is_carousel_item, then a CAROUSEL parent container with their ids.
@param accessToken - Valid Threads access token.
@param threadsUserId - Threads user id.
@param items - Carousel items with public image URLs and optional captions.
@param content - Text of the parent post.
@param options - crosspostToInstagram also publishes the carousel to IG feed.
@returns Standard publish result.

# FILES

- Source: `panel/src/threads.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
