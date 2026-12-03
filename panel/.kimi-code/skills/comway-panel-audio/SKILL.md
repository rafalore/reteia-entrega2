---
name: comway-panel-audio
description: Audio generation and audio/video mixing for the Comway AI panel
type: prompt
whenToUse: When working on audio generation, audio jobs, audio configs or audio/video mixing at /home/claude/comway-FINAL/panel
arguments:
  - task
---

You are working on audio generation and audio/video mixing in the AI panel located at `/home/claude/comway-FINAL/panel`.

Scope:
- Audio configuration (`/admin/audio-configs`).
- Audio generation jobs (`/admin/audio-jobs`) with SSE progress.
- Server-side audio generation via `src/audio-generation.ts`.
- Audio/video mixing via ffmpeg (`mixAudioWithVideo` in `src/video.ts`).
- Integration with video post-production (`/admin/video-projects`).

Key files:
- `src/audio-generation.ts`: `buildAudioPrompt()`, `generateAudio()`, provider implementations (ElevenLabs, Stable Audio, local).
- `src/audio.ts`: audio config validation and tests.
- `src/video.ts`: `mixAudioWithVideo()`, `isFfmpegAvailable()`, post-production rendering.
- `src/db.ts`: `audio_configs`, `audio_jobs` tables and helpers.
- `src/views.ts`: UI pages for audio configs and audio jobs.

Supported providers:
- `elevenlabs`: voice-over / text-to-speech. Requires `api_key` and a `model` voice ID.
- `stable_audio`: music / FX generation. Requires `api_key` and optional custom endpoint.
- `local`: generic local endpoint returning audio bytes.
- `suno` / `udio`: configs exist, but real generation requires a manual/web flow and is not automated from the panel.

User flow:
1. Configure provider at `/admin/audio-configs` and test connectivity.
2. Create an audio job at `/admin/audio-jobs/new` (linked to a draft/post or standalone).
3. The job runs in the background; SSE endpoint streams status.
4. Download the resulting file from `/generated/audio/<filename>`.
5. Use the audio track in `/admin/video-projects` or call `mixAudioWithVideo()` programmatically.

External dependencies:
- API keys for ElevenLabs/Stable Audio when real generation is required.
- `ffmpeg` must be installed on the server for audio/video mixing.

Conventions:
- UI language is neutral professional Spanish; code and identifiers are in English.
- Never publish or mix copyrighted audio without user confirmation.
- Validate and sanitize all user prompts; respect SSRF guards for local endpoints.
- Keep changes minimal and consistent with existing style.

Current task: $task
