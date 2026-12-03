# Integral development workflow — AI Panel (Comway / resellable)

> Build a complete, intuitive, attractive and 100% UI-configurable AI admin panel with frontier/SOTA technology.
> Principles: everything is ABM, everything has roles/permissions, everything has help/tutorials, nothing requires manual file editing.

## Phase 0 — Research and architecture 🚧 Parcial

1. Read `MEMORY.md`, `BACKLOG.md` and current code state.
2. Research SOTA in autonomous agents, video generation, audio generation, programmatic graphics, settings UI patterns, RBAC, help centers.
3. Define final architecture and conventions.
4. Verify `comway-panel.service` and `comway-watchdog.service`.

## Phase 1 — Users, roles and permissions ✅ Implementado

1. RBAC model: `roles`, `permissions`, `role_permissions`, `user_roles`.
2. Default roles: superadmin, admin, editor, viewer, developer.
3. Granular permissions: `brand.edit`, `llm.edit`, `users.manage`, `posts.publish`, `deploy.run`, etc.
4. ABM of roles and permissions in `/admin/roles`.
5. Improved user ABM with role assignment.
6. `requirePermission` middleware.
7. UI hides/disables options based on permissions.
8. `audit_logs` table.

## Phase 2 — Windows-style settings panel ✅ Implementado

1. Redesign `/admin/settings` with visual two-level navigation:
   - Left sidebar with categories represented by clear icons (AI, social, security, system, help).
   - Expandable subcategories with their own icons.
   - Breadcrumbs and back button on every screen.
   - Large cards/tiles with icons for quick access, Windows Control Panel style.
2. Categories: General, AI, Social Accounts, Publishing, Security, System, Help.
3. Auto-generated forms from schema with help tooltips, connection test and status.
4. Visual status (ok/error/pending) with traffic lights and animated icons.
5. Coherent iconography system:
   - Use inline SVG icon library (no heavy dependencies) or icon font.
   - Every main action has an icon: generate, publish, schedule, approve, reject, edit, duplicate, delete, test, deploy.
   - Animated icons for loading, success and error states.
   - Hover tooltips explaining each icon.

## Phase 3 — Brand and assets 🚧 Parcial

1. Brand ABM in `/admin/brand` with live preview.
2. Asset library `/admin/assets`: images, logos, fonts, sounds, videos.
3. Use assets in generations by prompt or visual selection.
4. Export/import brand and prompts as JSON.

## Phase 4 — Master prompts ✅ Implementado

1. ABM and preview for:
   - `community_master`
   - `image_master`
   - `image_edit_master`
   - `video_master`
   - `audio_master`
2. Dynamic variables: `{brand.name}`, `{post.title}`, etc.
3. Link to existing drafts/posts as context.

## Phase 5 — Content generation ✅ Implementado

1. Improve `/admin/generate` with LLM selector, content type, target network, keywords, audience, tone, length.
2. Background generation with clear progress.
3. A/B variants, Markdown/WYSIWYG editor, multi-level approval.

## Phase 6 — Image generation and graphic editor ✅ Implementado

1. Configurable providers.
2. txt2img, img2img, reference + instruction.
3. Embedded graphic editor (`/admin/image-editor`) with text, fonts, colors, shadows, image/shape overlays, layers and server-side rendering via `src/image-composer.ts`.
4. Automatic branding and version comparison.

## Phase 7 — Video generation ✅ Implementado

1. Configurable providers.
2. Image-to-video from initial/final image or script.
3. Post-production (`/admin/video-projects`): animated text, brand overlays, background music/audio mix and server-side ffmpeg rendering.
4. Background jobs with preview and download.

> Real provider rendering and ffmpeg post-production require external API keys and `ffmpeg` installed on the server.

## Phase 8 — Audio generation ✅ Implementado

1. Configurable providers.
2. Background music, FX, voice-over.
3. Mood, duration, style selection.
4. Real generation for ElevenLabs, Stable Audio and local endpoints with `audio_jobs`, SSE and UI.
5. Auto-mix with video via ffmpeg (`mixAudioWithVideo`).

> Suno/Udio require manual/web flow integration; real audio generation requires API keys and ffmpeg for mixing.

## Phase 9 — Centralized publishing ✅ Implementado

1. `/admin/deploy` includes **Publicar contenido aprobado** with visual checklist.
2. Select approved draft, social accounts, blog, images/video.
3. Schedule or publish now.
4. History, metrics, republish, feedback loop.
5. Full connectors for X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest and LinkedIn (personal + company page + Community API analytics).

> Real publishing depends on live OAuth credentials and platform approvals; test buttons validate connectivity where possible.

## Phase 10 — Centralized multi-network analytics and KPIs ✅ Implementado (con alcance parcial por APIs)

1. Metric connectors per network (with API permissions).
2. See `KPI_FRAMEWORK.md` for KPI framework.
3. Normalized `social_metrics` schema.
4. Automatic collection every 6h for LinkedIn personal and blog views; on-demand refresh.
5. `/admin/analytics`: scorecards, goals, trends, AI recommendations, network comparison, heatmap, drill-down.
6. Goals and alerts ABM at `/admin/analytics/goals` and `/admin/analytics/alerts`.
7. Scheduled reports and CSV export.
8. Alerts and rate-limit handling.

> Real-time metrics for X, Facebook, Instagram, Bluesky, TikTok, Pinterest and LinkedIn Community API require live OAuth/API access.

## Phase 11 — KPI-centered operational dashboard ✅ Implementado

1. Dashboard `/admin` as visual command center:
   - Critical KPIs with icons, traffic lights and trend arrows.
   - Evolution charts for top 3-5 KPIs.
   - Generated, approved, published and scheduled content with status icons.
   - Service and config status with health icons.
   - Aggregated multi-network metrics with each social network icon.
   - Recent logs and alerts with severity icons.
2. Shortcuts to generate content, publish, view analytics and configure, each with representative icon.
3. User-customizable widgets.
4. Subtle animations on transitions and states to make the interface attractive.

> Data freshness depends on the 6h scheduler and available network APIs.

## Phase 12 — Help center and tutorials ✅ Implementado

1. `/admin/help` with step-by-step guides.
2. Contextual help button (`?`) on every screen.
3. Interactive configuration checklists.
4. Prompt examples and use cases.

## Phase 13 — Build, deploy and operations ✅ Implementado

1. `/admin/deploy`: Astro build, manual GoDaddy deploy with confirmation, logs.
2. Automatic local and remote backups.
3. Robust watchdog: extended health check, rate-limit backoff, notifications.

## Phase 14 — Professional e2e testing ✅ Implementado

1. SOTA techniques: equivalence partitioning, boundary value, state transition, concurrency, load/stress, error guessing, exploratory.
2. Coverage: auth, roles, UI config, text/image/video/audio generation, graphic editor, multi-network publishing, deploy, watchdog.
3. Document in `TEST_REPORT.md`.

## Phase 15 — Delivery ✅ Implementado

1. Summary to user.
2. List of pending manual steps (developer apps, approvals, ffmpeg).
3. Updated `MEMORY.md`, `BACKLOG.md`, `TEST_REPORT.md`, `WORKFLOW.md` and skills.

---

# Unified execution mode (current)

From 2026-08-10 onwards the project runs as a **single unified phase** with multiple specialist agents in parallel:

1. **Lead agent** reads `MEMORY.md`, `BACKLOG.md` and `.reteia/cowork/state.json`.
2. **Lead** creates/updates a short plan and dispatches `Agent(run_in_background=true)` specialists:
   - backend/feature implementer
   - frontend/UI polisher
   - security hardening
   - docs/memoria updater
   - QA tester
3. **Specialists** work in parallel, each reporting to their own output log.
4. **Lead** integrates changes that touch shared files (e.g., `src/index.ts`), runs `tsc`, `bun test`, `bun run build` and restarts the panel.
5. **Docs/memoria/skills** are updated before declaring complete.

Cowork state file: `.reteia/cowork/state.json`.
