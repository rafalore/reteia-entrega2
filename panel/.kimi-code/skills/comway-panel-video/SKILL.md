---
name: comway-panel-video
description: Video generation and post-production for the Comway AI panel
type: prompt
whenToUse: When working on video generation, video jobs, video projects or post-production at /home/claude/comway-FINAL/panel
arguments:
  - task
---

You are working on video generation and post-production in the AI panel located at `/home/claude/comway-FINAL/panel`.

Scope:
- Image-to-video generation (`/admin/video`).
- Video post-production projects (`/admin/video-projects`).
- Server-side rendering with ffmpeg (`applyVideoPostProduction` in `src/video.ts`).
- Animated text overlays, branding watermark and audio mix.

Key files:
- `src/video.ts`: `generateVideo()`, provider implementations, `applyVideoPostProduction()`, `mixAudioWithVideo()`, `isFfmpegAvailable()`.
- `src/db.ts`: `video_configs`, `video_jobs`, `video_projects`, `textOverlays` helpers.
- `src/views.ts`: video generation gallery, video project editor UI.
- `src/index.ts`: routes under `/admin/video` and `/admin/video-projects`.

Supported providers:
- `replicate`: image-to-video with polling.
- `fal`: queue-based image-to-video.
- `runway`, `kling`, `luma`, `pika`, `comfyui`: configurable endpoints.
- Real generation requires API keys with available quota.

Post-production features (`/admin/video-projects`):
1. Create a project from an existing `video_job`.
2. Add animated text overlays (text, position, timing, font, color, shadow).
3. Enable branding watermark using configured logo and colors.
4. Select an audio track from a succeeded `audio_job` or existing asset.
5. Render server-side with ffmpeg; track status and receive notification on completion.

External dependencies:
- `ffmpeg` and `ffprobe` must be installed on the server.
- API keys and quota for the chosen video provider.
- Audio track file must exist locally.

Conventions:
- UI language is neutral professional Spanish; code and identifiers are in English.
- Do not trigger real provider calls or rendering without user confirmation in production unless explicitly requested.
- Keep `video_projects` tied to their source `video_jobs` for traceability.
- Minimal, consistent changes with existing style.

Current task: $task
