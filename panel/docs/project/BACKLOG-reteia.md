---
title: Reteia Backlog
description: Centralize creation, scheduling, and publishing of content across multiple social networks using AI while preserving brand voice.
audience: internal
tags: [project, backlog, reteia]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical project backlog. Entry point: [`BACKLOG.md`](./BACKLOG.md). Skill/memory map: [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md).

# Reteia Backlog

## Brand

- **Name**: Reteia
- **Origin**: Latin *rete* (network/net) + *-ia* (intelligence/AI)
- **Meaning**: "Network with intelligence" / "The network that works for you"
- **Domain**: `reteia.com` (available)
- **Slogan (Spanish, user-facing)**: "La red que trabaja por vos."
- **Tagline**: Intelligent social media management for brands that want to grow without losing control.

## Target Audience

- Digital marketing agencies
- Freelance community managers
- Small and medium businesses without in-house content teams
- Companies that want to resell the platform to their clients

## Value Proposition

Centralize creation, scheduling, and publishing of content across multiple social networks using AI while preserving brand voice.

## Key Differentiators

- Local AI (Ollama) + OpenRouter fallback + user-owned API keys
- Multimodal generation: text, image, video, audio
- Multi-network publishing including LinkedIn, blog, Google Business, Facebook, Instagram, X, TikTok, Pinterest, YouTube, Threads, Bluesky, Mastodon
- LinkedIn ABM: personal profiles + company pages
- Configurable brand kit for white-label reselling
- Per-brand pricing (not per-seat)

## LLM Configuration Policy

- Ollama is **one option among many**, not the primary LLM.
- Supported providers: OpenAI, Anthropic Claude, Google Gemini, xAI Grok, DeepSeek, Qwen, Cerebras, Ollama, OpenRouter.
- Model selection via dropdown menus in UI (no typing).
- User-configurable fallback order.
- Each client pays their own API provider.
- Ollama URL configurable including `ollama.com` or local IP.

## Competitors

- Agorapulse
- Metricool
- Buffer
- Later
- Sprout Social
- SocialBee
- Planable
- Hootsuite

## Skills

- `.kimi/skills/reteia-project/SKILL.md`
- `.kimi/skills/reteia-cowork/SKILL.md`
- `.kimi/skills/reteia-watchdog/SKILL.md`
- `.kimi/skills/reteia-test/SKILL.md`
- `.kimi/skills/reteia-docs/SKILL.md`
- `.kimi/skills/reteia-sota/SKILL.md`
- `.kimi/skills/reteia-pwa/SKILL.md`

## Development Workflow

1. Watchdog starts phase and initializes state.
2. Lead reads backlog + watchdog state.
3. Lead creates plan in `.reteia/cowork/plan.md`.
4. Lead dispatches AgentSwarm of specialists.
5. Specialists work in parallel and report progress.
6. Lead syncs results and resolves conflicts.
7. Review + test + docs swarms verify everything.
8. Lead integrates, tests, commits.
9. Watchdog saves checkpoint.

## Single Unified Phase: Reteia v1.0

All work is contained in one phase. Testing and documentation are not afterthoughts; they run in parallel with every work stream.

### Recently completed (2026-08-23)

- Looker Studio integration skeleton: `src/looker-studio.ts`, admin UI, wizard, tests and guide.
- HubSpot / Salesforce / Slack connector skeletons: DB tables, admin UI pages, wizard, tests and guides.
- Zapier / Make / n8n webhook integrations: DB tables, admin UI, inbound/outbound event triggers, tests and guide.
- ffmpeg / ffprobe install helper: diagnostic script `scripts/check-ffmpeg.sh`, UI status indicator, notifications, tests and guide.
- Google Search Console / Bing verification wizard: DB table, admin UI, DNS/HTML helpers, tests and guide.
- WCAG 2.2 AA accessibility audit: automated scanner (`scripts/accessibility-audit.ts`), regression tests (`src/accessibility.test.ts` — 17 pass), accessibility fixes in `src/accessibility.ts`/`src/views.ts`, user guide `docs/guides/AUDITORIA_WCAG.md`.
- Test reports and coverage dashboards: backend `src/test-reports.ts`, routes `src/test-reports-routes.ts`, tests `src/test-reports.test.ts` (6 pass), migration `test_reports`, permissions `test_reports.view`/`test_reports.manage`, static report serving at `/reports/*`, user guide `docs/guides/REPORTES_TESTS.md`.
- SgChat MCP bridge activated end-to-end for tenant `comway` (4 tools: `llm.route`, `guard.check`, `rag.query`, `chat.send`). Real credentials persisted in panel, `/etc/hosts` SNI resolution added, and all 4 tools verified with live responses.
- Feature gating by plan/license expanded: base features enabled by default, premium modules (`ads`, `video_generation`, `ai_image_editor`, `employee_advocacy`, `influencer_crm`, `sgchat_integration`, `paid_reports`, `white_label`, `api_access`) gated by license token.
- Added 15 base module routes to `PATH_FEATURE_MAP` in `src/features.ts`.
- TypeScript clean (`bunx tsc --noEmit`) after license/feature refactor.
- Theme selector (dark/light/system) added to sidebar and login page; default Reteia brand assets regenerated with proper contrast; DB brand paths corrected.
- Sidebar accordion behavior, overflow fixes and redesigned collapse toggle.
- User admin password confirmation: password + repeat password fields on create/edit.
- User self-admin panel: edit own profile, change own password at `/admin/profile`.
- System update/management console: superadmin page at `/admin/ops/system-console`, agent endpoints `/api/agent/update-check` and `/api/agent/commands`, RBAC `ops.view`/`ops.manage`.
- Non-frontier backlog integration (Telegram, Reddit, Twitch, co-editing, tutorials, Capacitor):
  - Added menu entries, RBAC permissions, help topics and contextual routes for Telegram, Reddit, Twitch and Tutorials.
  - Verified TypeScript clean and full test suite: `bun test` 1174 pass / 0 fail.
  - Co-editing collision locks already integrated in draft editors; tutorial system configurable via UI wizard.

### Recently completed (2026-08-19)

- Implemented selectable quality guardrails for AI-generated content:
  - Backend `src/quality-guardrails.ts` with 10 toggles + generic-phrase scanner.
  - UI checkboxes in prompt editor, dedicated `phrases_to_avoid` CRUD page.
  - Injection into `buildSystemPromptWithQuality`; scanner logs detected generic phrases.
  - Migration updated, 21 unit tests pass, TypeScript clean.
- Generated official panel screenshots for the user manual (`docs/screenshots/*.png`) using Playwright and a licensed local panel.
- Created `docs/guides/MANUAL_USUARIO.md` with embedded real screenshots covering dashboard, content generation, review, community, deploy, settings, brand, users, image/video/audio configs and help.
- Added local license activation script `scripts/activate-local-license.ts` to solve fingerprint mismatches between `.env` and DB `panel_url`.
- Fixed Playwright sandbox issues for LXC/containers in `scripts/capture-help-screenshots.ts`.
- Documentation 1:1 cowork pass completed:
  - New developer docs: `panel/docs/developer/MANUAL.md`, `panel/docs/developer/DATABASE_SCHEMA.md`, `panel/docs/developer/SECURITY_ARCHITECTURE.md`, `panel/docs/developer/MCP_INTEGRATION.md`.
  - New route map: `panel/docs/reference/ROUTE_MAP.md`.
- Responsive audit + 68 responsive regression tests.
- PWA support: manifest, service worker, icons, installable panel.
- Let's Encrypt / nginx SSL preparation: configs + setup script + guide.
- Dashboard KPI improvements with sparklines, alerts, health checks.
- SgChat MCP integration verified GREEN end-to-end (7 tools, dual-header auth).
- Ollama access verified (health, chat, embeddings, fallback).
- Frontier technology added to SOTA research skill.
- PWA-first + app-native-ready strategy documented in skill and memory.
- Comway logo rule updated to `logo-blanco-slogan.webp` (white/transparent, dark backgrounds only).
- Reteia landing logo fix deployed to GoDaddy.
- Hostinger AI content tools SOTA analysis saved and mapped to future backlog.
- User creation form/schema aligned with password policy + graceful error handling.
- AI provider logos rendered inline in the landing carousel (ES + EN) and deployed to GoDaddy.
- Hero whitespace reduced on mobile for a tighter first-screen experience.
- Section vertical spacing drastically reduced across the Reteia landing (ES + EN).

## Work Streams

### Work Stream 1 — Foundation & Stability
- ✅ Fix current panel bugs (mobile menu, build/deploy selector, image preview)
- ✅ Responsive UX/UI refactor + 68 regression tests
- ✅ Refactor menu into logical groups with collapse/expand navigation
- ✅ Search functionality across the panel
- ✅ Favicon and brand consistency across all pages
- ✅ Error boundaries and user-friendly error messages
- ✅ Loading states and progress indicators for long operations
- ✅ PWA support (manifest, service worker, icons)
- ✅ Let's Encrypt / HTTPS preparation (nginx configs, setup script, docs)
- ✅ User self-admin panel: edit own profile, change own password at `/admin/profile`
- ✅ Refactor collapsible sidebar UI: accordion behavior, no horizontal scroll, redesigned toggle
- ✅ User admin password confirmation: password + repeat password fields on create/edit
- ✅ Theme selector (dark/light/system)

### Work Stream 2 — Platform Integrations
- ✅ LinkedIn personal profiles + company pages (publishing + diagnostics + token refresh)
- ✅ Blog web (Astro site integration with ABM)
- ✅ Bluesky
- ✅ Mastodon
- ✅ YouTube
- ✅ Threads
- ✅ Google Business Profile
- ⏳ Facebook + Instagram (UI/OAuth ready, needs live Meta app credentials)
- ⏳ X / Twitter (UI/OAuth ready, needs live X app credentials)
- ⏳ TikTok (UI/OAuth ready, needs live TikTok app credentials)
- ⏳ Pinterest (UI/OAuth ready, needs live Pinterest app credentials)
- 🚧 Telegram (in development — Bot API connector)
- 🚧 Reddit (in development — app + API connector)
- ❌ WhatsApp Business (out of scope; handled by SgChat)
- 🚧 Twitch (in development — EventSub + Clip API connector)

### Work Stream 3 — Content Creation & AI
- ✅ Master prompt system (general, image, video, audio)
- ✅ Prompt investigation from websites
- ✅ Text generation with platform adaptation
- ✅ Image generation with brand kit and size variants
- ✅ Video generation from images/audio
- ✅ Audio generation and voiceover
- ✅ Upload + analyze existing images for variation
- ✅ Content repurposing from existing posts
- ✅ Human-in-the-loop editing and approval
- ✅ Professional WYSIWYG editor for drafts/posts
- ✅ Plagiarism checker + citation suggestions (`src/plagiarism.ts`, Copyleaks fallback, UI score + citations)
- ✅ Research & citations assistant (`src/research.ts`, SearxNG/DuckDuckGo/Tavily/SerpAPI/Firecrawl)
- ✅ SEO assistant in composer (`src/seo-assistant.ts`, keyword/SEO/readability score, GSC integration)
- ✅ Grammar/style assistant (`src/grammar-checker.ts`, LanguageTool + Ollama fallback, WYSIWYG underlines)
- ✅ Expanded template library (`src/templates.ts`, 50+ templates by industry/network/goal)
- ✅ Brand RAG / custom AI voice from approved historical content (`brand_voice_profiles`, `src/brand-voice.ts`, active profile injected into `buildSystemPrompt`)
- ✅ Quality guardrails: 10 selectable options per prompt to reduce generic AI output, plus UI-managed `phrases_to_avoid` table and heuristic scanner (`src/quality-guardrails.ts`, `panel/docs/quality-guardrails.md`)

### Work Stream 4 — Publishing & Scheduling
- ✅ Unified content composer
- ✅ Platform-specific adaptation
- ✅ Scheduling and calendar
- ✅ Agenda / queue
- ✅ Bulk upload CSV
- ✅ RSS auto-post
- ✅ Evergreen recycling
- ✅ Content categories
- ✅ Optimal send times
- ✅ First comment / alt text / hashtags
- ✅ Build & Deploy with account/post selector
- ✅ Email channel integration (Mailchimp / Brevo / Resend) in composer
- ✅ WordPress direct publishing connector (`src/wordpress-connector.ts`)

### Work Stream 5 — Inbox & Engagement
- ✅ Unified inbox (comments, DMs, mentions, reviews) with manual reply
- ✅ Saved replies
- ✅ Conversation assignment
- ✅ Review management (Google reviews)
- ✅ Notification center (clean and configurable)
- ✅ Collision detection (`draft_edit_locks`, `collision_locks`, SSE indicators)
- ✅ SgChat automation toggle per network

### Work Stream 6 — Intelligence & Analytics
- ✅ Social listening (keywords, hashtags, mentions)
- ✅ Competitor tracking
- ✅ Sentiment analysis
- ✅ Trend detection and content suggestions
- ✅ Centralized KPI dashboard with sparklines + alerts
- ✅ Automated reports (email + white-label PDF)
- ✅ ROI attribution (UTM builder)
- ✅ Ad tracking (Meta, LinkedIn, X, TikTok, Pinterest Ads)
- ✅ Enhanced engagement predictor v2 (`src/social-intel/predictor.ts`): rules + historical metrics + embeddings + optional Ollama scoring
- ✅ Google Search Console / Bing verification wizard (`src/search-verification.ts`, `src/wizards/search-verification.ts`, `docs/guides/SEARCH_VERIFICATION.md`)
- ✅ Looker Studio integration skeleton (`src/looker-studio.ts`, `src/wizards/looker-studio.ts`, `docs/guides/LOOKER_STUDIO.md`)

### Work Stream 7 — Automation & Workflows
- ✅ AI agents autonomous research and planning
- ✅ Approval workflows multi-level
- ✅ Content pipeline with human checkpoints
- ✅ Webhook triggers
- ✅ API for external integrations (MCP server)
- ✅ Browser extension for clip + quick post (Chrome/Firefox/Edge)
- ✅ HubSpot / Salesforce / Slack connector skeletons (`src/crm-connectors.ts`, `src/wizards/crm-connectors.ts`, guides)
- 🚧 Real-time co-editing (in development — expand collision locks to shared cursor/field sync)
- ✅ Zapier / Make / n8n webhook integrations (`src/automation-webhooks.ts`, `src/wizards/automation.ts`, `docs/guides/AUTOMATION_WEBHOOKS.md`)

### Work Stream 8 — Commercial & White-label
- ✅ Per-brand pricing model defined (not per-seat)
- ✅ White-label reports
- ✅ White-label login and dashboard (brand settings)
- ✅ Client user management
- ✅ RBAC with profiles
- ✅ ABM of LinkedIn accounts
- ✅ Billing and subscription management (ABM systems, VPS tracking, plan entitlement, license server hardening)
- ✅ System update/management console for deployed instances (done)
- 🚧 Mobile app: PWA ready; native app (Capacitor) wrapper in development

### Work Stream 9 — Security & Compliance
- ✅ Strong authentication with 2FA/TOTP
- ✅ Advanced RBAC
- ✅ Audit logs
- ✅ Encryption at rest (API keys/tokens) and in transit (HTTPS-ready)
- ✅ Rate limiting and abuse protection
- ✅ Secrets management
- ✅ Multi-layer prompt guardrails (heuristic + Ollama + hosted providers, fail-closed, audit logs, MCP `guard_check`)
- 🚧 OWASP 2026 full audit (continuous)
- ✅ GDPR / LGPD compliance checklist

### Work Stream 10 — Testing & Quality Assurance
- ✅ Unit tests (1029+)
- ✅ Integration tests
- ✅ E2E tests covering main user flows
- ✅ Performance and stress tests
- ✅ A/B testing framework
- ✅ Security tests
- ✅ Mobile responsiveness tests (68 regression tests)
- ✅ Regression tests after every change
- ✅ Accessibility tests (WCAG 2.2 AA)
- ✅ Test reports and coverage dashboards

### Work Stream 11 — Documentation
- ✅ User guides (Spanish) in `docs/guides/`
- ✅ Official user manual with real panel screenshots (`docs/guides/MANUAL_USUARIO.md`)
- ✅ Developer docs (English) in `panel/docs/developer/`
- ✅ Integration guides for every social network
- ✅ LLM configuration tutorials
- ✅ Deployment guide
- ✅ Troubleshooting guide
- ✅ In-app contextual help / help center
- ✅ Onboarding walkthroughs (wizards)
- ✅ API reference (auto-generated, done)
- 🚧 Video tutorials (in development — guided tours + recorded walkthroughs)

## In Progress / Blocked

| Item | Status | Blocker / Notes |
|------|--------|-----------------|
| SgChat MCP client E2E test | ✅ done | Credentials received from SgChat (MSG 102), persisted in panel DB, `/etc/hosts` SNI resolution added. All 4 tools (`llm.route`, `guard.check`, `rag.query`, `chat.send`) verified with live responses, including `rag.query` with 3 real KB hits. SgChat confirmed server-side accounting clean. Channel left open for future integrations. |
| System update/management console | ✅ done | Superadmin page to view/manage deployed instances, license status, version, heartbeat, VPS link. |
| Accessibility (WCAG 2.2 AA) audit | ✅ done | Scanner, fixes, regression tests and user guide delivered. |
| Test reports and coverage dashboards | ✅ done | Coverage collection, persistent reports, admin UI, tests and guide. |
| API reference auto-generation | ✅ done | Auto-generated OpenAPI-like spec and Spanish guide; scans routes and MCP tools. |
| GDPR / LGPD compliance checklist | ✅ done | Data inventory, retention UI, export/delete flows, cookie consent, tests and guide. |
| Facebook + Instagram live OAuth | ⏳ pending | Needs live Meta app credentials. |
| X / Twitter live OAuth | ⏳ pending | Needs live X app credentials. |
| TikTok live OAuth | ⏳ pending | Needs live TikTok app credentials. |
| Pinterest live OAuth | ⏳ pending | Needs live Pinterest app credentials. |
| Looker Studio integration | ✅ done | Skeleton delivered: DB, admin UI, wizard and guide. Real OAuth/API blocked until Google Cloud credentials. |
| HubSpot / Salesforce / Slack connectors | ✅ done | Skeleton delivered: DB tables, admin UI pages, wizard and guides. Real OAuth/API blocked until app credentials. |
| Zapier / Make / n8n integrations | ✅ done | Webhook integrations delivered: DB, admin UI, inbound/outbound triggers, guide. Real partner accounts pending. |
| Native mobile app (Capacitor) | ⏳ pending | Needs decision on app stores / signing. |
| LinkedIn Community Management API analytics | 🔒 blocked | Needs API approval. |
| Google Search Console / Bing verification | ✅ done | Wizard, DB table, admin UI, DNS/HTML helpers and guide delivered as skeleton. Real API verification pending user action / credentials. |
| ffmpeg / ffprobe server install | ✅ done | Diagnostic script, UI indicator, notifications and guide delivered. Real server install pending user action. |

## Priority 1 — LinkedIn (requires user action)

- Configure existing Community Management API app in `panel/.env`.
- Validate real LinkedIn publishing (profile + company page).
- Test LinkedIn image publishing end-to-end.
- Obtain analytics read permissions.
- Verify automatic token refresh.

## Priority 2 — Non-blocked development (next up)

1. ✅ ~~System update/management console for deployed instances~~
2. ✅ ~~WCAG 2.2 AA accessibility audit + fixes~~
3. ✅ ~~Test reports and coverage dashboards~~
4. ✅ ~~API reference auto-generation~~
5. ✅ ~~GDPR / LGPD compliance checklist~~

## Design System

- Primary: Electric blue `#2563EB`
- AI accent: Violet `#7C3AED`
- Dark: Night blue `#0F172A`
- Light: Cold white `#F8FAFC`
- Success: Green `#10B981`
- Warning: Orange `#F59E0B`
- Logo font: Sora or Outfit
- Headings: Plus Jakarta Sans
- Body: Inter
- Code/metrics: JetBrains Mono

## Language Rules

- User-facing communication: Spanish
- Skills, memory, code comments, documentation: English
- Generated content for end users: Spanish (neutral, no slang)

## State Files

- Backlog: `.reteia/backlog.md`
- Cowork state: `.reteia/cowork/state.json`
- Cowork plan: `.reteia/cowork/plan.md`
- Progress: `.reteia/cowork/progress/<role>.md`
- Deliverables: `.reteia/cowork/deliverables/`
- Mailbox: `.reteia/cowork/mailbox/`
- Watchdog state: `.reteia/watchdog/state.json`
- Heartbeats: `.reteia/watchdog/heartbeats/`

## Development Rules — Always Apply

> These rules are **immutable** for every session, agent and task on Reteia. See [`RULES.md`](./RULES.md) for the canonical version. Priority order when they conflict: **token saving > backlog tracking > docs/tests after dev**.

1. **Token saving is mandatory and always applies (priority #1).** Prefer scripts, local file reads and the local Ollama endpoint for summaries, drafts, pattern checks and basic text work. After **2 failed attempts** with Ollama, fall back to the main assistant. Reserve the main assistant for architecture, complex debugging, user-facing decisions and final integration.
2. **Backlog state tracking is mandatory and always applies (priority #2).** Every feature, fix or research spike must appear in the canonical backlog with status (✅ done, 🚧 in dev, ⏳ pending/blocked, ❌ out of scope) **before** work starts. Exception: critical hotfixes (panel down, security issue, session loss) must be recorded **right after** the first recovery action.
3. **Docs and tests run only after development finishes and always apply (priority #3).** Do not interrupt an active development stream to write guides or run full QA passes. Code first, then verify, then document and test end-to-end. Exception: focused unit tests written before a small function (TDD) are allowed.

## Last Updated

2026-08-23 — AgentSwarm v1.4 delivered: Looker Studio, CRM/Slack connectors, Zapier/Make/n8n webhooks, ffmpeg helper, GSC/Bing verification. Full test suite green (1083 pass / 0 fail). SgChat MCP E2E verified end-to-end with live credentials; memory and backlog updated.
