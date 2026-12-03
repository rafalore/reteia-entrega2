---
title: NAME
description: video-generation.ts — Workflow completo de generación de video.
audience: developer
tags: [man, pages, video, generation, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: video-generation.ts — Workflow completo de generación de video.
audience: developer
tags: [man, pages, video, generation]
last_verified: 2026-09-21
status: draft
---
# NAME

video-generation.ts — Workflow completo de generación de video.

# SYNOPSIS

```ts
import { ... } from './video-generation';
```

# DESCRIPTION

Workflow completo de generación de video.

Orquesta:
- obtención de imagen inicial (ya resuelta por el endpoint) y final opcional
- creación del video job
- generación de video con Replicate / ComfyUI / Fal / Runway (con fallback)
- generación opcional de audio
- creación del video_project con text overlays, audio y branding
- post-producción con ffmpeg (overlays + branding + audio)
- registro del output final en public/generated/videos/ y video_projects

# FILES

- Source: `panel/src/video-generation.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
