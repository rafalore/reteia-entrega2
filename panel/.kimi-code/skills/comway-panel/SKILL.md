---
name: comway-panel
description: Context and conventions for the Comway / resellable AI admin panel
type: prompt
whenToUse: When working on the admin panel at /home/claude/comway-FINAL/panel
arguments:
  - task
---

You are working on the AI admin panel located at `/home/claude/comway-FINAL/panel`.

Stack and architecture:
- Runtime: Bun + TypeScript (ESM).
- Web framework: Hono with server-side HTML rendering.
- Database: SQLite (`bun:sqlite`).
- Auth: bcrypt + JWT (jose) + TOTP (speakeasy) + RBAC.
- Frontend: HTML generated in `src/views.ts`, custom CSS, responsive sidebar, SVG icons.
- AI: Ollama + OpenAI-compatible APIs (OpenRouter, OpenAI, Groq, Cerebras, DeepSeek, Qwen, etc.).
- Images: `@napi-rs/canvas` for branding, providers Pollinations/OpenAI/Stability/Flux/local.
- Video: providers Replicate/Fal/Runway/Kling/Luma/Pika/local ComfyUI.
- Audio: providers ElevenLabs/Suno/Udio/Stable Audio/local.

Key structure:
- `src/index.ts`: routes and handlers.
- `src/views.ts`: HTML page generators.
- `src/db.ts`: SQLite models and helpers.
- `src/config.ts`: environment variables.
- `src/auth.ts`: login, sessions, 2FA.
- `src/rbac.ts`: roles, permissions, audit logs.
- `src/brand.ts`: configurable and generic brand settings.
- `src/llm.ts`: text generation, computer vision and `buildSystemPrompt()`.
- `src/image-generation.ts`: txt2img + img2img.
- `src/image-branding.ts`: brand overlays.
- `src/image-composer.ts`: layer-based graphic composer (text/image/shape layers, server-side render).
- `src/image.ts`: secure upload processing.
- `src/video.ts`: image-to-video, ffmpeg audio mix and server-side post-production.
- `src/audio.ts`: audio config tests.
- `src/audio-generation.ts`: real audio generation (ElevenLabs, Stable Audio, local) with jobs and SSE.
- `src/linkedin.ts`: OAuth and LinkedIn publishing.
- `src/scraper.ts`: web scraping with SSRF guard.
- `src/rag.ts`, `src/embeddings.ts`, `src/memory.ts`: RAG and vector memory.
- `src/reports.ts`: analytics, KPI reports and A/B test metrics.
- `src/notifier.ts`, `src/smtp.ts`: notifications.
- `src/backup.ts`: backups.
- `src/deploy.ts`: build & deploy.
- `src/help.ts`: help center.
- `src/docs.ts`, `src/markdown.ts`: in-panel docs renderer.
- `src/icons.ts`: SVG icon library.
- `src/agents.ts`: coworker agent tasks.
- `scripts/migrate.ts`: database migrations.
- `scripts/watchdog.ts`: service watchdog.
- `scripts/e2e-test.ts`: E2E + load tests.
- `docs/guides/`: user-facing Spanish guides.

Conventions:
- UI in neutral professional Spanish; code and identifiers in English.
- Admin routes under `/admin/*`.
- Use `requireAuth` to protect private routes; use `requirePermission` for granular access.
- No git commits/push/reset/rebase without explicit confirmation.
- No automatic deploy to GoDaddy; always require human confirmation.
- Do not publish anything real on social media without confirmation.
- Apply OWASP security practices: validate inputs, escape outputs, secure headers, rate limits, audit logs.
- Keep changes minimal and consistent with existing style.

Essential commands:
```bash
cd /home/claude/comway-FINAL/panel
PANEL_LOG_SILENT=1 bun run build
PANEL_LOG_SILENT=1 bun test
PANEL_LOG_SILENT=1 bunx tsc --noEmit
PANEL_LOG_SILENT=1 bun run scripts/e2e-test.ts
bun run migrate
systemctl --user restart comway-panel.service
systemctl --user restart comway-watchdog.service
```

Key routes:
- `/admin` — dashboard.
- `/admin/deploy` — build site and publish approved content (replaces any old `/admin/publish` route).
- `/admin/publications` — publication history.
- `/admin/generate` — content generation.
- `/admin/image-generation`, `/admin/image-editor` — image generation and layer-based graphic editor.
- `/admin/video`, `/admin/video-projects` — video generation and post-production.
- `/admin/audio-configs`, `/admin/audio-jobs` — audio configuration and generation jobs.
- `/admin/ab-tests` — A/B testing framework.
- `/admin/analytics`, `/admin/analytics/goals`, `/admin/analytics/alerts` — KPIs, metrics, goals and alerts.
- `/admin/accounts`, `/admin/accounts/linkedin/diagnostics` — social accounts and LinkedIn diagnostics.
- `/admin/settings-panel`, `/admin/settings/llm`, `/admin/brand`, `/admin/prompts`, `/admin/backups` — configuration.
- `/admin/roles`, `/admin/users` — RBAC.
- `/admin/agents` — coworker agents.
- `/admin/help`, `/admin/docs/*` — documentation viewer.

Services:
- `comway-panel.service` runs the panel at `http://localhost:4322`.
- `comway-watchdog.service` monitors health and restarts if needed.

External dependencies (not automatically available):
- OAuth developer apps for X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest and LinkedIn.
- LinkedIn Community Management API approval for company-page analytics.
- `ffmpeg`/`ffprobe` must be installed for video post-production and audio/video mixing.
- API keys for image/video/audio providers when real generation is required.

Current task: $task
