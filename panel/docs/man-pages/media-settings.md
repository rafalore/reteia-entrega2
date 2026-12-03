---
title: NAME
description: media-settings.ts — media-settings.ts - Diagnostic UI and notification helper for ffmpeg / ffprobe.
audience: developer
tags: [man, pages, media, settings]
last_verified: 2026-09-21
status: draft
---
# NAME

media-settings.ts — media-settings.ts - Diagnostic UI and notification helper for ffmpeg / ffprobe.

# SYNOPSIS

```ts
import { ... } from './media-settings';
```

# DESCRIPTION

media-settings.ts - Diagnostic UI and notification helper for ffmpeg / ffprobe.

Exposes:
- checkFfmpegStatus(): runtime status object for ffmpeg, ffprobe and codecs.
- notifyFfmpegMissing(): creates an admin notification when video features
are used but ffmpeg is not installed.
- registerMediaSettingsRoutes(): Hono routes for /admin/settings/media.

The routes read the script `scripts/check-ffmpeg.sh` (or shell out directly
when the script is unavailable) so the UI always reflects the server state.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/media-settings.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
