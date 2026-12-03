---
name: comway-panel-brand
description: Generic brand configuration, master prompts and resale of the AI panel
type: prompt
whenToUse: When working on branding, master prompts, or resale of the panel at /home/claude/comway-FINAL/panel
arguments:
  - task
---

You are working on the generic brand configuration of the AI panel located at `/home/claude/comway-FINAL/panel`.

Branding principles:
- The panel must be 100% rebrandable: name, colors, logo, slogan, domain, favicon, email and default social networks.
- Do not hardcode Comway data in routes, views, prompts or notifications.
- Default values must come from `brand_settings` in SQLite and be editable via `/admin/brand`.
- If `brand_settings` has no row, create one with generic placeholder values.

Key tables and files:
- `src/brand.ts`: `getBrand()` and `getEffectiveBrand()` helpers.
- `src/views.ts`: all views must inject brand from `brand`.
- `public/brand/`: logos, favicon and brand images uploaded via UI.
- `media_assets`: library of reusable logos, images, fonts, sounds.
- `prompts`: `system_master`, `community_master`, `image_master`, `image_edit_master`, `video_master`, `audio_master`.

Master prompts:
- `system_master`: integral pillar prompt applied to all generations and analyses (text, image, video, audio, research, vision, help). Defines identity, mission, system knowledge, tone, security guardrails, output formats and workflow. Rendered with brand variables via `buildSystemPrompt()` in `src/llm.ts`.
- `community_master`: voice identity, company data, tone, forbidden words, default hashtags. Combined with `system_master` for text generation.
- `image_master`: visual aesthetic, colors, typography, logo usage, composition, photographic style. Combined with `system_master` for image generation.
- `image_edit_master`: instructions for editing images while keeping identity (e.g. "keep the scene and only open the gate"). Combined with `system_master`.
- `video_master`: video aesthetic, rhythm, transitions, music, voice-over, motion branding. Combined with `system_master` for video generation.
- `audio_master`: sound style, mood, duration, instruments, voice characteristics. Combined with `system_master` for audio generation.

UI requirements:
- Live color and logo previews in `/admin/brand`.
- Fields for name, slogan, short description, email, phone, website, social networks.
- Upload light logo, dark logo and favicon.
- Immediate application without restarting the service.
- Asset library at `/admin/assets` with tags, folders, search and preview.

Resale:
- Allow exporting/importing brand and prompt configuration as JSON.
- Do not include sensitive data in exports.
- Keep `brand_settings` separate from `site_context`.

Current task: $task
