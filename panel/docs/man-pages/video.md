---
title: NAME
description: video.ts — Generates short videos from images using cloud providers (Replicate, Fal.ai,
audience: developer
tags: [man, pages, video, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: video.ts — Generates short videos from images using cloud providers (Replicate, Fal.ai,
audience: developer
tags: [man, pages, video]
last_verified: 2026-09-21
status: draft
---
# NAME

video.ts — Generates short videos from images using cloud providers (Replicate, Fal.ai,

# SYNOPSIS

```ts
import { ... } from './video';
```

# DESCRIPTION

@file video.ts
@brief AI video generation and ffmpeg-based post-production.

@description
Generates short videos from images using cloud providers (Replicate, Fal.ai,
Runway) or a local ComfyUI instance. After generation it supports a full
post-production stage: branding overlay, animated text overlays and mixed
audio tracks, all rendered through ffmpeg. Compositions are stored under
`public/generated/videos/final`.

Responsibilities:
- Build video prompts from the video master prompt.
- Normalize video config from DB or environment fallbacks.
- Generate videos via Replicate, Fal.ai, ComfyUI and Runway.
- Poll asynchronous providers (Replicate, ComfyUI) for results.
- Download generated videos and save them locally.
- Mix external audio into a generated video.
- Render branding overlay as a transparent PNG via @napi-rs/canvas.
- Build ffmpeg text-overlay filters (fade, slide-up, typewriter).
- Render final post-produced video with branding, text and audio.
- Test video configurations.

Related files:
- `config.ts`: video generation defaults and panel URL.
- `db.ts`: video/audio config and job records.
- `brand.ts`: brand colors, logo, company data and template rendering.
- `security.ts`: SSRF allow-list checks.
- `master-prompts.ts`: video master prompt retrieval.
- `@napi-rs/canvas`: branding overlay rendering.

# FILES

- Source: `panel/src/video.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
