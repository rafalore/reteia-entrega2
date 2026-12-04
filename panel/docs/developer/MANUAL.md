---
title: Reteia — Developer Manual
description: Reteia is a self-hosted AI content and social-media operations platform. It is distributed as four main artefacts:
audience: developer
tags: [developer, manual, reteia]
last_verified: 2026-09-04
status: verified
---
# Reteia — Developer Manual

> **Audience:** senior developers joining the Reteia project.
> **Scope:** architecture, build/run flow, auth/security, AI/media pipelines, social connectors, ads, ops/license/update systems, testing, and deployment.
> **Conventions:** UI text and user-facing docs are in Spanish; code, identifiers, and this manual are in English.

---

## 1. Introduction

Reteia is a self-hosted AI content and social-media operations platform. It is distributed as three main artefacts:

1. **`panel/`** — Hono + TypeScript admin application (this repo).
2. **`landing/`** — Astro marketing site.
3. **`browser-extension/`** — Manifest v3 extension for clip-to-draft quick posting.

This manual focuses on `panel/` and its surrounding systems. Read it together with `DATABASE_SCHEMA.md` and `SECURITY_ARCHITECTURE.md`.

---

## 2. Architecture Overview

### 2.1 C4 Context

```mermaid
graph LR
    A[Marketing User / Admin] -->|HTTPS /admin| B(Reteia Panel)
    C[Social Networks APIs] <-->|OAuth + REST| B
    D[LLM Providers<br/>Ollama / OpenRouter / OpenAI / etc.] <-->|HTTP| B
    E[Image / Video / Audio Providers] <-->|HTTP| B
    H[Browser Extension] -->|API key| B
    I[SgChat / MCP Clients] <-->|MCP over HTTP| B
    J[Visitors] -->|HTTPS /blog| K[Public site / Astro]
```

### 2.2 Container Diagram

```mermaid
graph TB
    subgraph "Panel Server (Bun + Hono)"
        R[src/index.ts — routes]
        V[src/views.ts — HTML]
        D[src/db.ts — SQLite]
        A[src/auth.ts]
        RB[src/rbac.ts]
        S[src/security.ts]
        L[src/llm.ts]
        IG[src/image-generation.ts]
        VG[src/video-generation.ts]
        AG[src/audio-generation.ts]
        SOC[src/linkedin.ts / twitter.ts / ...]
        ADS[src/ads-connectors.ts]
        MCP[src/mcp/server.ts]
        LIC[src/license.ts]
    end
    DB[(panel.db — SQLite/WAL)]
    FS[public/ generated/]
    EXT[browser-extension]
    WEB[Social Network APIs]
    LLM[LLM / Guard providers]
    MED[Media providers]

    R --> D
    R --> V
    R --> A & RB & S & L & IG & VG & AG & SOC & ADS & MCP & LIC
    D --> DB
    IG & VG & AG --> FS
    SOC --> WEB
    ADS --> WEB
    L --> LLM
    IG & VG & AG --> MED
    EXT -->|X-Extension-Api-Key| R
```

### 2.3 Request Lifecycle

```mermaid
sequenceDiagram
    participant C as Client
    participant H as Hono App
    participant SH as securityHeadersMiddleware
    participant BSL as bodySizeLimitMiddleware
    participant SM as securityMonitorMiddleware
    participant RL as globalRateLimitMiddleware
    participant IP as adminIpAllowlistMiddleware
    participant CS as csrfMiddleware
    participant LM as licenseMiddleware
    participant FG as featureGateMiddleware
    participant RH as Route Handler

    C->>H: HTTP request
    H->>SH: set nonce, CSP, HSTS, frame-options
    H->>BSL: enforce max body size
    H->>SM: observe response, record events
    H->>RL: per-route IP rate limit
    H->>IP: /admin IP allowlist
    H->>CS: mutating method CSRF check
    H->>LM: valid license?
    H->>FG: licensed feature gate
    H->>RH: execute handler
    RH-->>C: response
```

---

## 3. Tech Stack

| Layer | Technology | Notes |
|-------|------------|-------|
| Runtime | Bun + TypeScript ESM | `bun` required; Node not supported for production. |
| Web framework | Hono | `src/index.ts` mounts all routes and middleware. |
| Server adapter | `@hono/node-server` | Listens on `PORT` (default 4322). |
| Database | SQLite via `bun:sqlite` | WAL mode + FK enforcement. File at `database/panel.db`. |
| Migrations | `scripts/migrate.ts` | Idempotent SQL; core tables also ensured at runtime in `src/db.ts`. |
| Auth | bcrypt, JWT (`jose`), TOTP (`speakeasy`) | Mandatory 2FA; legacy SHA-256 migration path exists. |
| Frontend | Server-side HTML + custom CSS | No React/Vue; `src/views.ts` generates markup. |
| Icons | Inline SVG (`src/icons.ts`) | |
| LLM router | `src/llm.ts` | Cloud-first cascade with privacy mode, cost caps, retries. |
| Image processing | `@napi-rs/canvas`, ImageMagick | Brand overlays and variant generation are local. |
| Video/audio post-production | ffmpeg / ffprobe | Required for mixing, text overlays, branding. |
| Reverse proxy | nginx | TLS termination; templates in `panel/nginx/`. |
| Process manager | systemd user units | `comway-panel.service`, `comway-watchdog.service`. |

---

## 4. Project Structure

```text
comway-FINAL/
├── panel/                          # Main admin application
│   ├── src/
│   │   ├── index.ts                # Hono app, route wiring, startup
│   │   ├── config.ts               # Environment variables + DB-reloadable settings
│   │   ├── db.ts                   # SQLite connection, schema bootstrap, CRUD helpers
│   │   ├── auth.ts                 # Passwords, sessions, TOTP
│   │   ├── rbac.ts                 # Roles, permissions, audit logs
│   │   ├── security.ts             # Headers, CSRF, rate limiting, IP allowlist, SSRF
│   │   ├── views.ts                # HTML layout + page generators
│   │   ├── llm.ts                  # LLM router and vision analysis
│   │   ├── guardrails.ts           # Prompt safety cascade
│   │   ├── image-generation.ts     # Text/image generation pipeline
│   │   ├── video-generation.ts     # End-to-end video workflow
│   │   ├── audio-generation.ts     # Audio generation
│   │   ├── {linkedin,twitter,...}.ts # Social network adapters
│   │   ├── ads-*.ts                # Ads module (connectors, routes, AI, jobs, queue, rate limiter)
│   │   ├── license.ts              # License stub: always-active status, no external server
│   │   ├── features.ts             # Feature-gate middleware
│   │   ├── updates.ts              # Update apply/rollback
│   │   ├── update-routes.ts        # Update UI/API (/admin/ops/releases)
│   │   ├── releases.ts             # Release manifest CRUD
│   │   ├── docs.ts                 # In-app docs engine (/admin/help, /admin/docs, public /docs)
│   │   ├── markdown.ts             # Markdown→HTML renderer (front-matter, callouts, code)
│   │   ├── docs-chat.ts            # AI chat over the docs vault
│   │   ├── inbox.ts                # Unified social inbox (HITL reply queue)
│   │   ├── mcp/                    # MCP server implementation
│   │   ├── wizards/                # Step-by-step config wizards
│   │   └── *.test.ts               # Unit/integration tests (co-located)
│   ├── browser-extension/          # Chrome/Firefox extension
│   │   ├── manifest.json
│   │   ├── service-worker.js
│   │   ├── content-script.js
│   │   ├── popup.html / popup.js
│   │   └── options.html
│   ├── scripts/                    # Migrations, E2E, stress tests, packaging
│   ├── docs/                       # Developer docs (this file) + user guides
│   ├── database/                   # panel.db + backups
│   └── public/                     # Static assets, generated media
├── landing/                        # Astro marketing site
│   ├── src/
│   ├── public/
│   └── package.json
└── .kimi/skills/                   # Kimi skill files for agent context
```

---

## 5. Build and Run Instructions

### 5.1 Development

```bash
cd /home/claude/comway-FINAL/panel
bun install
bun run migrate
bun run create-admin  # interactive
bun run dev           # src/index.ts on :4322
```

### 5.2 Production

```bash
bun run migrate
bun run build
systemctl --user restart comway-panel.service
systemctl --user restart comway-watchdog.service
journalctl --user -u comway-panel.service -f
```

### 5.3 Useful Commands

| Command | Purpose |
|---------|---------|
| `bun run build` | Bundle `src/index.ts`, `src/tour.ts`, copy public assets. |
| `bun test` | Run full suite against `panel-test.db`. |
| `bun run scripts/e2e-test.ts` | E2E + load tests. |
| `bunx tsc --noEmit` | Type-check. |
| `bun run migrate` | Apply migrations. |
| `bun run create-admin` | Create first admin user. |
| `bun run scripts/package-extension.ts` | Build `browser-extension.zip`. |

### 5.4 Required Environment Variables

See `src/config.ts` for the complete list. Required at minimum:

- `SESSION_SECRET`
- `DATABASE_PATH` (optional, defaults to `database/panel.db`)
- `PANEL_URL`
- `SITE_ROOT`

Optional depending on features: `OLLAMA_URL`, `OPENROUTER_API_KEY`, social OAuth credentials, `RELEASE_SERVER_URL`.

---

## 6. Authentication, Sessions, 2FA, RBAC, Audit Logs

### 6.1 Auth Flow

```mermaid
sequenceDiagram
    participant U as User
    participant L as /admin/login
    participant A as auth.ts
    participant DB as SQLite
    participant C as Cookie

    U->>L: username + password + 2FA token
    L->>A: verifyPassword
    A->>DB: fetch user
    alt first login
        A->>U: require setup code 100104
        U->>L: setup 2FA with TOTP secret
    else normal login
        A->>A: verifyTOTP
        A->>C: issue JWT session + CSRF cookie
    end
```

### 6.2 Passwords

- `hashPassword()` uses `Bun.password.hash` with **bcrypt cost 12**.
- `verifyPassword()` supports legacy SHA-256 hashes and migrates them on success.
- Password policy is enforced by `passwordSchema` in `src/security.ts`:
  - minimum 12 characters
  - upper, lower, digit, symbol
  - common-password rejection (`isCommonPassword`)

### 6.3 Sessions

- JWT signed with `SESSION_SECRET` (`HS256`).
- 8-hour expiration.
- HttpOnly, Secure in production, SameSite=Strict.
- Each JWT embeds a `csrf` claim used for double-submit CSRF protection.

### 6.4 Mandatory TOTP

- `speakeasy` generates base32 secrets, displayed as QR codes in `views.setup2FAPage`.
- First-time users must enter the hard-coded bootstrap code `100104`, then set up TOTP.
- `verifyTOTP()` allows a window of ±2 steps.

### 6.5 RBAC

```mermaid
erDiagram
    USERS ||--o{ USER_ROLES : has
    ROLES ||--o{ USER_ROLES : assigned
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : included
```

- Tables: `roles`, `permissions`, `role_permissions`, `user_roles`.
- `src/rbac.ts` seeds default permissions (`brand.view`, `posts.publish`, `ads.manage`, etc.) and maps them to roles:
  - `superadmin` — all permissions.
  - `admin` — broad management (users excluded; can view only).
  - `editor` — content creation and publishing.
  - `viewer` — read-only.
  - `developer` — LLM/image/video/audio/config + deploy view.
  - `advocate` — employee advocacy only.
- `hasPermission(userId, permission)` uses an in-memory `permissionCache` invalidated on role changes.
- `requirePermission(...)` is the Hono middleware used on admin routes.

### 6.6 Audit Logs

- `audit_logs` table records `user_id`, `username`, `action`, `resource`, `resource_id`, `details`, `ip_address`, `created_at`.
- `rbac.audit(c, action, resource, resourceId, details)` is called from route handlers.
- Security-sensitive actions (login failures, guardrail blocks, rate-limit blocks) are also logged to `security_events`.

---

## 7. Security Model Summary

Implemented in `src/security.ts`, `src/security-monitor.ts`, `src/security-scan.ts`, `src/guardrails.ts`, and `src/features.ts`.

### 7.1 Secure Headers

`securityHeadersMiddleware()` sets per request:

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- Strict `Permissions-Policy`
- `Cross-Origin-Resource-Policy: same-origin`
- `Cross-Origin-Opener-Policy: same-origin`
- `Strict-Transport-Security` in production
- Nonce-based `Content-Security-Policy` (scripts allowed only with nonce or trusted origins)

### 7.2 CSRF Protection

- Session-bound random CSRF token stored in the JWT claim and in a `csrf_token` cookie.
- Double-submit: mutating requests must provide matching token via `X-CSRF-Token` header or `_csrf` form field.
- Exemptions: `/admin/login`, `/admin/logout`, `/admin/health-cooldown`, `/health`, `/admin/review/:id/client-preview`.

### 7.3 Rate Limiting

`globalRateLimitMiddleware()` enforces per-IP limits:

| Route prefix | Limit | Window |
|--------------|-------|--------|
| `/admin/login` | 10 | 60 s |
| `/admin/*` | 120 | 60 s |
| `/api/*` | 300 | 60 s |
| `/webhooks/*` | 60 | 60 s |

`adminRateLimitMiddleware()` is the legacy layer still used by some routes.

### 7.4 Brute-Force Protection

- Failed logins are recorded in `login_attempts`.
- After `BRUTE_FORCE_MAX_FAILURES` (5) failures within `BRUTE_FORCE_WINDOW_MINUTES` (15), the IP is blocked for 15 minutes.
- Triggers a Slack security alert.

### 7.5 IP Allowlist

- `ADMIN_IP_ALLOWLIST` env variable (comma-separated IPs or CIDRs).
- `adminIpAllowlistMiddleware()` rejects non-matching IPs for `/admin/*` with a 403.
- Empty allowlist = allow all.

### 7.6 SSRF Prevention

- `isUrlAllowed()` blocks non-http(s) protocols and private/reserved IPv4/IPv6 targets in every environment (fail closed): bracketed IPv6 literals are canonicalized (`::1`, `fc00::/7`, `fe80::/10`, IPv4-mapped/NAT64/6to4 embedded IPv4 re-checked), ALL resolved addresses are checked and DNS failure blocks. Opt-outs: `ALLOW_PRIVATE_IPS=true` (self-hosted local providers, e.g. Ollama on 127.0.0.1) and `NODE_ENV=test`. Guarded fetches in `llm.ts` go through `pinnedFetch()` (and `fetchGuardedText()` through `pinRequest()`): the connection goes to the validated IP with the original `Host` header and TLS `serverName`, so DNS rebinding cannot redirect it; `redirect: 'manual'` (3xx rejected in `llm.ts`, re-validated per hop in `fetchGuardedText`).
- Producers call the `assertUrlAllowed()` wrapper (returns an error message instead of a boolean) before outbound fetch. Verified call sites: `src/llm.ts` (all provider endpoints), `src/image-generation.ts`, `src/video.ts` (ComfyUI) and `src/plagiarism.ts`.
- `src/scraper.ts` and `src/audio-generation.ts` do **not** call it today; validate URLs before piping untrusted fetches through them.

### 7.7 Input Validation

- Zod schemas in `src/security.ts`: `loginSchema`, `createUserSchema`, `updateUserSchema`, `changePasswordSchema`, `generateSchema`, `publishSchema`, `llmConfigSchema`, etc.
- File uploads are validated by MIME type, magic bytes, extension, and size (`config.mediaUpload`).

### 7.8 Guardrails

See `src/guardrails.ts` and section 9.3.

### 7.9 License Enforcement

`licenseMiddleware` blocks `/admin/*` when no valid license token exists (except whitelisted routes). `features.ts` gates specific modules by licensed feature flags.

---

## 8. MCP Architecture and SgChat Integration Boundaries

### 8.1 Mounting

When `MCP_SERVER_ENABLED=true`, `src/index.ts` mounts:

```ts
app.route('/mcp', createMcpServer({ apiKey: config.mcp.apiKey, allowedTools: config.mcp.allowedTools }));
```

### 8.2 Auth

- Optional API key via `Authorization: Bearer <key>` or `X-Api-Key: <key>`.
- The key is stored in `app_settings` as `mcp_api_key` (encrypted at rest).

### 8.3 Tools

`src/mcp/server.ts` exposes a fixed tool set. Default allowed tools:

- `get_publication_status`
- `get_recent_analytics`
- `get_deploy_status`
- `get_content_inventory`

Optional tools include:

- `list_drafts`, `create_draft`, `schedule_post`
- `get_metrics`, `generate_content`, `list_campaigns`
- `list_published_content`, `social_list_inbound`, `social_reply`
- `get_account_credentials` (disabled by default; exposes decrypted tokens)
- `guard_check` (disabled by default)

### 8.4 SgChat Boundaries

```mermaid
sequenceDiagram
    participant S as SgChat
    participant M as /mcp/v1/tools/call
    participant I as inbox.ts
    participant SOC as Social APIs

    S->>M: MCP tool call
    alt read-only tool
        M->>DB: query
        M-->>S: result
    else social_reply
        M->>I: queueItemForSgChat / sendManualInboxReply
        Note over I: always pending_approval (human approves)
        I->>SOC: real send only for google_business
        I-->>M: status
    end
```

- SgChat must interact with Reteia **only** through MCP tools.
- `social_reply` defaults to `pending_approval` (HITL). Auto-approval is accepted only when `isSgChatAutoReplyEnabled(channel)` returns true.
- Real outbound delivery is currently implemented only for Google Business reviews; other channels queue as `pending_manual`.
- `get_account_credentials` is gated because it returns decrypted OAuth tokens.
- `guard_check` is OFF by default and returns the frozen `{ blocked, categories, layer, reason, latency_ms }` verdict shape.

### 8.5 Inbound Webhook

`POST /webhooks/reteia/inbound` receives social items from SgChat/Reteia bridge:

- Validates `X-Reteia-Signature` HMAC-SHA256.
- Creates `social_inbox_items` rows.
- If `mcp_server_enabled`, `social_bridge_enabled`, and channel auto-reply are on, queues the item for SgChat.
- Runs sentiment analysis in the background.

---

## 9. LLM Integration and Guardrails

### 9.1 Prompt Framework

Master prompts stored in `prompts`:

| Prompt | Purpose |
|--------|---------|
| `system_master` | Applied to every generation/analysis. |
| `community_master` | Social/blog content domain. |
| `image_master` | Image generation prompts. |
| `image_edit_master` | Image-to-image edits. |
| `video_master` | Video generation. |
| `audio_master` | Audio/FX/music generation. |

`buildSystemPrompt(domainPrompt?, extraContext?)` in `src/llm.ts` renders `system_master` with brand variables and optionally injects an active brand-voice profile.

### 9.2 Cloud-First LLM Router

`routeAndGenerate(request, config?)` implements the SgChat interface contract:

- Request: `{ prompt, system?, temperature?, max_tokens?, privacy_mode?, preferred_providers? }`
- Response: `{ text, provider, model, latency_ms, fallback_count, error? }`

Flow:

1. Load active `llm_configs` rows.
2. Order by priority / `preferred_providers`.
3. If `privacy_mode=true`, filter to local providers (`is_local` or `ollama`).
4. Try each provider with exponential backoff and per-provider `retries`/`timeout_ms`.
5. Track `cost_cap_usd` using best-effort token-cost estimation; skip provider if cap exceeded.
6. Return first successful result or aggregated error.

Supported providers: `ollama`, `openrouter`, `openai`, `openai_compatible`, `generic`, `anthropic`, `google`.

`generateContent()` in `src/llm.ts` is the higher-level wrapper used by the panel:

- Runs `checkPrompt()` first.
- Detects writing task and injects task-specific system prompt if none provided.
- Calls `routeAndGenerate()`.
- Cleans model output before returning.

### 9.3 Guardrails

`src/guardrails.ts` provides a three-layer cascade:

```mermaid
flowchart TD
    P[Prompt] --> D{Disabled?}
    D -->|yes| A[Allowed]
    D -->|no| H[Layer 1: heuristicScan]
    H -->|fail| B[Blocked]
    H -->|pass| O[Layer 2: Ollama guard models]
    O -->|fail| B
    O -->|pass| R[Layer 3: remote scanners]
    R -->|fail| B
    R -->|pass| A
    B --> L[Audit log]
```

- **Layer 1 (deterministic):** regex-based detection of prompt injection, jailbreaks, PII (credit card, DNI, email), secret-extraction wording, zero-width/bidi Unicode, oversize/repetition.
- **Layer 2 (local models):** `comway-guard` (safety) and `comway-guard-inject` (prompt injection) via Ollama. Uses `X-Ollama-No-Cloud-Fallback: true`.
- **Layer 3 (hosted):** OpenAI Moderation, Perspective API, Azure Content Safety, generic OpenAI-compatible endpoint. Configurable via `/admin/settings/guardrails`.
- **Fail-closed by default:** any configured scanner that errors or times out blocks the prompt unless `failClosed` is disabled.
- Audit logs every guard decision.

### 9.4 Agentic Runtime v2 (CW-90/91)

`src/agents/orchestrator-v2.ts` is an event-sourced runner for autonomous AI
agent runs over declarative graphs (`V2Graph`: nodes of type `llm | tool |
barrier | branch` with `depends_on` edges, stored in `workflow_definitions`).
It is separate from the legacy approval-pipeline orchestrator
(`src/agents/orchestrator.ts`), which remains the default path.

Key mechanics:

- **Event log as source of truth:** every lifecycle step is appended to
  `workflow_events` (plan, node start/complete/fail, replan, abstain) with a
  monotonic per-run `seq` and an `idempotency_key`. Replay of the log
  reconstructs node states; `resumeAgentRun` skips completed nodes and
  re-drives interrupted attempts, so a crash or pause never re-executes work.
- **Fan-out with barriers:** all dependency-ready nodes run in parallel up to
  a per-run concurrency cap; barrier nodes complete only after every
  dependency completes.
- **Timeout, retries, replan:** per-node timeout (default 45s hard cap) with
  exponential backoff. When a node's attempts are exhausted the run does NOT
  abort silently: it pauses and emits `agentic.replan` (if the preset's
  replan budget remains) or escalates to `awaiting_human` with
  `agentic.abstain { escalate_to: 'HUMAN' }`.
- **Budget pause semantics:** before each LLM step the run checks its own
  counters (caps: 12 llm_calls, 20 tool_calls, 60k tokens, 16 steps) and, if
  configured, the tenant's `tenant_budgets` row for the current period. When
  either is exhausted the run pauses with `agentic.abstain
  {reason:'budget_exhausted'}` — it never aborts and never publishes partial
  work. Resuming re-checks the budget, so the run continues only after caps
  are raised or the period resets.
- **User notifications:** every pause/escalation writes one notification per
  run and reason into the global `notifications` table via
  `src/agents/notifications.ts` (deduped by the natural key in
  `createNotification`). Messages are actionable: what happened and how to
  resume.
- **Feature flag:** the whole runtime is gated by `agentic_runtime`
  (FEATURES_PREMIUM), the only module with a real default-OFF semantic —
  `isAgenticRuntimeEnabled` (`src/agents/runtime-feature.ts`) returns true
  only for an explicit ON override. No preset turns it on; the route toggle
  persists an explicit ON override for it. There is no wiring in routes yet
  (CW-92+).

HITL and quality loops (CW-91, all gated by `agentic_runtime`, additive over
CW-90; see the `docs/guides/AGENTIC_RUNTIME.md` guide):

- **Per-node approval gates:** `V2Node.approval` (`always | never |
  on_guardrail_fail`) pauses the run in `awaiting_human` after an ok result
  until a human resolves it via the exported `resolveNodeApproval` (approve →
  `agentic.node_completed` with `approved_by:'human'`; reject →
  `agentic.abstain` reason `approval_rejected`). `V2Node.escalation_after` N
  escalates directly to a human after failure N, bypassing replans.
- **Edit-and-resume:** the exported `editNodeArtifact` lets a human overwrite
  a node's artifact (blackboard) and emits `agentic.node_completed` with
  `edited_by:'human'`; replay then treats the node as done, so resuming moves
  on with the corrected value.
- **Bounded critic (evaluator-optimizer):** a node with `critic.checklist`
  and a `criticExecutor` (injected via run options) is evaluated after the
  writer runs. Each evaluation emits `agentic.reflect` (verdict
  PASS|REVISE|FAIL). REVISE re-executes the writer once; after
  `CRITIC_MAX_ITERATIONS = 2` evaluations without PASS (or a FAIL) the run
  escalates with `agentic.abstain` reason `critic_exhausted`. The run budget
  is re-checked before each evaluation.
- **Approval memory (few-shot):** every approve/reject/edit also writes an
  `approval_memory` row (tenant, run, node, decision, reason). Before each
  node execution the runner injects the 5 most recent decisions as
  `V2ExecutorContext.approvalMemory` strings (`APROBADO|RECHAZADO|EDITADO
  (nodo X: motivo)`), so the writer sees the tenant's recent taste.

Design decision: no new contract event types were introduced. The gates reuse
the frozen types (`agentic.abstain`, `agentic.node_completed`,
`agentic.reflect`) with additive payload fields (`approved_by`, `edited_by`,
`approval_reason`, `edit_reason`), which keeps the append-only log compatible
with the frozen contract (new types would require an MSG + dual-ACK cycle).

Schema: see "Agentic Runtime (CW-90/91)" in `DATABASE_SCHEMA.md`. Tests:
`src/agents/orchestrator-v2.test.ts`, `src/agents/runtime-db.test.ts`,
`src/agents/agentic-runtime.test.ts`, `src/agents/orchestrator-v2-hitl.test.ts`
(slices 1-2), `src/agents/orchestrator-v2-critic.test.ts` (slice 3),
`src/agents/orchestrator-v2-memory.test.ts` (slice 4).

CW-94 (gauntlet E2E, queue drain, metrics; gaps found and fixed):

- **Goal runner (`src/agents/goal-runner.ts`):** the integration between the
  goal model (`src/agents/goals.ts`) and the v2 runtime. `executeGoal`
  validates the plan (defence in depth), requests a concurrency slot, maps
  the plan to a `V2Graph` (`planToGraph`), persists a versioned workflow
  definition (`goal-<id>` v1, v2, ...) and awaits the full run. LLM, tool,
  branch and critic executors are injectable via options; the defaults are
  deterministic (the tool executor's `publish` NEVER publishes: it returns
  `awaiting_approval` and the node stops at the human gate). `resumeGoal`
  re-drives the goal's paused/`awaiting_human` run after a HITL decision or a
  budget refill, and closes the goal when the run completes.
- **Goal queue with real drain:** `AGENT_GOALS_MAX_CONCURRENT` caps concurrent
  goals per tenant (default 2); `requestGoalExecution` enqueues the rest in
  FIFO order. Gap found by the gauntlet: promotion gave the next queued goal
  its slot but nobody ran it. `drainGoalQueue` fixes the contract — when a
  run completes, each promoted goal executes immediately (with the parent's
  executors) until the queue is empty or a run pauses at a HITL gate/budget.
  Broken plans found in the queue demote the goal to `draft` and the drain
  continues.
- **Gauntlet (`src/gauntlet/`):** E2E suites that run the real functions with
  a fake LLM/critic injected through the public options seam (no module
  mocks). `agentic-gauntlet.test.ts` covers the happy path end to end (goal →
  parallel fan-out → barrier → critic → HITL publish gate → approval → done)
  and asserts `pass^4` with `runPassK` — 4 consecutive full runs must pass.
  `agentic-stress.test.ts` covers FIFO drain order under a 2-slot budget,
  tenant-budget pause + resume replay, in-flight abort (run `aborted`, goal
  stays `active`), and cross-tenant isolation (a tenant B cannot read or
  mutate tenant A's goals, triggers, approval memory, trigger events,
  blackboard or workflow events). Run them with `bun test src/gauntlet/`
  (~150 ms); they also run as part of the default `bun test` suite.
- **Reliability metrics (`src/agents/agentic-metrics.ts`):** `runPassK(k, fn)`
  reports pass^k (all k sequential runs pass; exceptions count as failed runs
  with the error recorded) — the gauntlet's stability metric. For rollout
  monitoring, `autoApprovalRate(tenantId)` computes the fraction of
  approval-gated nodes (approval ≠ `never` in the versioned workflow
  definition's graph) that completed WITHOUT human intervention
  (`node_completed` without `approved_by:'human'`) over the tenant's recent
  goal runs. 1.0 = full autonomy on internal steps, 0.0 = everything stopped
  at a human, `null` = no sample yet. Hardening: run-scoped getters
  (`listWorkflowEvents`, `getBlackboardEntry`, `listBlackboardEntries`) accept
  an optional `tenantId` and deny the read (empty/undefined) when the run
  belongs to another tenant — fail-closed for future routes.
- **Known limitation:** there is no HTTP route or UI for resolving a HITL
  node approval yet; `resolveNodeApproval` + `resumeGoal` are exported for
  programmatic use (and covered by the gauntlet). The approval screen is the
  first rollout debt — until it ships, goal runs with a `publish` step pause
  until resolved from the server console.

---

## 10. Image / Video / Audio Generation Pipelines

### 10.1 Image Generation

```mermaid
flowchart LR
    U[User prompt] --> B[buildImagePrompt]
    B --> GM[generateImage]
    GM --> P[Provider: Pollinations / OpenAI / Stability / Flux / Local]
    P --> R[Raw image]
    R --> AB[applyBranding]
    AB --> PI[processUploadedImage → WebP]
    PI --> V[generateVariants per network]
    V --> DB[(image_generations / image_variants)]
```

Key files:

- `src/image-generation.ts` — prompt building, provider dispatch, variant orchestration.
- `src/image-branding.ts` — local canvas overlay with logo/slogan/company data.
- `src/image.ts` — upload validation, WebP conversion, variant cropping/resizing.
- `src/image-composer.ts` — layer-based graphic editor (text/image/shape layers).

### 10.2 Video Generation

```mermaid
flowchart LR
    U[Images + motion prompt] --> VGW[runVideoGenerationWorkflow]
    VGW --> VJ[video_jobs]
    VGW --> VP[video_projects]
    VJ --> VG[generateVideoWithFallback]
    VG --> P[Replicate / Fal / Runway / ComfyUI]
    VP --> PP[applyVideoPostProduction]
    PP --> F[ffmpeg filter_complex]
    F --> O[public/generated/videos/final/]
```

Key files:

- `src/video-generation.ts` — orchestrates raw generation, audio jobs, post-production, asset relations.
- `src/video.ts` — provider adapters, prediction polling, ffmpeg mixing and overlay rendering.
- Requires `ffmpeg` and `ffprobe`.

### 10.3 Audio Generation

- `src/audio-generation.ts` dispatches to ElevenLabs (TTS/voice), Stable Audio (music/FX), local endpoints, or mock mode.
- Jobs stored in `audio_jobs`.
- Generated audio can be mixed into video projects.

### 10.4 Asset Relations

`asset_relations` links generated media back to source drafts, posts, video projects, etc. Used for provenance and cleanup.

---

## 11. Social Network Connectors Overview

Each network has a dedicated adapter under `src/`:

| Network | File | Auth | Publishing | Metrics | Notes |
|---------|------|------|------------|---------|-------|
| LinkedIn | `linkedin.ts` | OAuth 2.0 (personal/page/community) | `postToLinkedIn`, `postToLinkedInCommunity` | `fetchLinkedInPostAnalytics`, `fetchLinkedInPersonalPostMetrics` | `organization_urn` stored for pages. |
| X/Twitter | `twitter.ts` | OAuth 2.0 PKCE | `postToTwitterWithMedia` | `getTwitterMetrics` | v2 API; images only. |
| Facebook | `facebook.ts` | Facebook Login | `postToFacebookPage` | `getFacebookPostMetrics`, `getFacebookPageMetrics` | Page-centric. |
| Instagram | `instagram.ts` | Facebook Login | `postToInstagram` | `getInstagramMediaMetrics` | Public image URL required. |
| Bluesky | `bluesky.ts` | App password | `postToBluesky` | `getBlueskyPostMetrics` | AT Protocol; configurable service. |
| TikTok | `tiktok.ts` | OAuth 2.0 | `postToTiktok` | `getTiktokVideoMetrics` | Video-only; `video.publish` scope. |
| Pinterest | `pinterest.ts` | OAuth 2.0 | `postToPinterest` | `getPinterestPinMetrics` | Image base64 or URL. |
| Google Business | `google-business.ts` | Google OAuth | `publishGoogleBusinessPost` | Reviews only | Location-centric; review reply supported. |
| YouTube | `youtube.ts` | Google OAuth | `uploadYouTubeVideo` | `fetchYouTubeAnalytics` | Video-only; resumable upload. |
| Threads | `threads.ts` | Threads OAuth | `publishThreadsPost` | `fetchThreadsInsights` | Public media URLs only. |
| Mastodon | `mastodon.ts` | Dynamic OAuth per instance | `publishMastodonStatus` | `fetchMastodonStatusMetrics` | Per-instance app registration. |

Common flow:

```mermaid
sequenceDiagram
    participant U as User
    participant R as /admin/accounts/:network/connect
    participant A as Adapter
    participant API as Network API
    participant DB as {network}_accounts

    U->>R: start OAuth
    R->>A: getAuthUrl
    A-->>U: redirect to network
    U->>API: authorize
    API-->>R: code
    R->>A: exchangeCodeForToken
    A->>DB: store encrypted tokens
```

- Tokens are encrypted at rest via `src/crypto.ts`.
- `publications` table records one row per dispatched post.
- `social_metrics` normalizes cross-network KPIs.
- Real metric collection requires live OAuth credentials and platform approvals.

---

## 12. Ads Module Architecture

### 12.1 Components

| File | Responsibility |
|------|----------------|
| `src/ads-connectors.ts` | Platform abstraction + concrete API clients for Meta, LinkedIn, X, TikTok, Pinterest. |
| `src/ads-routes.ts` | `/admin/ads/*` UI and form handlers. |
| `src/ads-ai.ts` | LLM-powered suggestions, audience ideas, variant generation, recommendations. |
| `src/ads-jobs.ts` | Metrics sync and auto-optimization routines. |
| `src/ads-job-queue.ts` | SQLite-backed async queue. |
| `src/ads-rate-limiter.ts` | Centralized per-platform/bucket rate limiter. |

### 12.2 Data Model

```mermaid
erDiagram
    AD_ACCOUNTS ||--o{ AD_CAMPAIGNS : owns
    AD_ACCOUNTS ||--o{ AUDIENCE_SEGMENTS : owns
    AD_ACCOUNTS ||--o{ AD_CREATIVES : owns
    AD_CAMPAIGNS ||--o{ AD_SETS : contains
    AD_SETS ||--o{ ADS : contains
    AD_CREATIVES ||--o{ ADS : used_by
    ADS ||--o{ AD_METRICS : has
```

### 12.3 Connector Flow

```mermaid
sequenceDiagram
    participant R as ads-routes.ts
    participant C as AdsConnector
    participant L as ads-rate-limiter.ts
    participant API as Network API

    R->>C: createCampaign / push status
    C->>L: executeWithRateLimit
    L->>API: fetch with backoff
    API-->>L: response + rate-limit headers
    L-->>C: parsed JSON
    C-->>R: external IDs + status
```

- `BaseAdsConnector` provides `fetchJson`, `getAccessToken`, and default stubs.
- `MetaAdsConnector`, `LinkedInAdsConnector`, `XAdsConnector`, `TikTokAdsConnector`, `PinterestAdsConnector` implement network-specific logic.
- X Ads uses OAuth 1.0a signing.
- Rate limiter reads headers and persists state in `ad_rate_limit_state`.

### 12.4 Jobs

- Job types: `sync_metrics`, `create_campaign`, `create_adset`, `create_ad`, `create_creative`, `sync_campaigns`.
- Only `sync_metrics` is fully implemented today.
- `processAdsJobs()` groups pending jobs by platform, runs platforms in parallel, jobs within a platform sequentially.
- `runAdsOptimization()` pauses under-performing ads based on CTR and spend/conversion rules.

### 12.5 RBAC

- `ads.view`
- `ads.manage`
- `ads.metrics.sync`

---

## 13. Licensing and Updates

> [!NOTE]
> The license system was removed from the panel (2026-09). All features are always enabled; commercial plans and tenants live in Odoo (ABM de empresas) and are pushed to the panel via MCP entitlements (`src/tenant.ts`, `src/entitlements.ts`). The standalone `license-server/` service was excised from the repo in the same cleanup; the notes below are kept as historical reference only.

### 13.1 License Server — historical

The panel once shipped a standalone Hono service (`license-server/`, since removed) that issued Ed25519-signed license JWTs with activation, heartbeat, plan CRUD and revoke endpoints (port 4323). The panel no longer contacts any external license server.

### 13.2 Panel License Module

> [!NOTE]
> Historical. `src/license.ts` is now a stub that always reports an active status (tier `owner`, all features, no limits, `expiresAt: null`) without contacting any external server. There is no middleware, no `/admin/license` route and no CLI activation.

`src/license.ts` (historical behavior, before the stub):

- Validates stored JWT against Ed25519 public key.
- Binds to instance fingerprint (`panelUrl`, public IP, `/etc/machine-id`).
- Caches status for 1 hour.
- Enforces plan limits: `social_accounts`, `team_members`, `posts_per_month`, `image_generations_per_month`, `video_renders_per_month`, `storage_mb`.
- `getPlanUsage()` returns current vs limits.

### 13.3 Ops Dashboard — historical

The ops/fleet modules (`src/ops.ts`, `src/ops-routes.ts`, `src/system-console*.ts`, `src/telemetry.ts`, `src/scheduler.ts`) were excised in 2026-09. What survives under the `/admin/ops` prefix is only the release-management UI (`/admin/ops/releases`, see 13.4).

### 13.4 Updates and Rollback

`src/updates.ts` + `src/releases.ts` + `src/update-routes.ts`:

- `releases` table stores version, channel, changelog, download URL, SHA-256 checksum, Ed25519 signature, migration scripts.
- `checkForUpdates()` queries local DB or remote release server.
- `applyUpdate()`:
  1. Creates `update_jobs` record.
  2. Downloads tarball.
  3. Verifies checksum + Ed25519 signature.
  4. Backs up DB and files.
  5. Runs SQL migration scripts.
  6. Replaces files (excluding `.env`, `database`, `node_modules`, `dist`, `.git`).
  7. Restarts systemd service `PANEL_SERVICE_NAME`.
- `rollbackUpdate()` restores DB + files from backup metadata stored in the job log.

---

## 14. Testing Strategy

### 14.1 Unit / Integration Tests

- Co-located `*.test.ts` files throughout `src/` (108 files as of 2026-09-04).
- Run with `bun test` against a separate `panel-test.db`.
- Last recorded full run: **917 pass / 0 fail**. Counts drift as the suite grows — run `bun test` for the current number.

### 14.2 E2E Tests

- `scripts/e2e-test.ts` covers auth, drafts, publications, uploads, backups, health, concurrency, and load.
- Recent status: **14 / 14 pass**.
- Load test: 100 requests each on `/admin/login`, `/health`, invalid login; p95 ≤ 0.6 ms.

### 14.3 What Is Not Automated

- Real OAuth publishing to social networks.
- Real video/audio provider rendering.
- Real SFTP/S3 backups.
- GoDaddy auto-deploy.
- LinkedIn Community Management API analytics (pending approval).

### 14.4 Type Checking

```bash
bunx tsc --noEmit
```

---

## 15. Deployment and Operations

### 15.1 Production Layout

- Code: `/home/claude/comway-FINAL/panel/`
- Database: `panel/database/panel.db`
- Backups: `panel/database/backups/` (daily automatic + pre-update)
- Generated media: `public/generated/`
- Uploaded brand assets: `public/brand/`
- Systemd units: `panel/systemd/comway-panel.service`, `comway-watchdog.service`

### 15.2 What Must Move Between Servers

- `panel/.env`
- `panel/database/panel.db`
- `panel/database/backups/`
- `public/generated/`
- `public/brand/`

### 15.3 What Must NOT Move

- `node_modules/`, `dist/`, `.astro/`, `.cache/`
- SSH private keys, SSL certificates

### 15.4 HTTPS

- nginx terminates TLS and forwards to `127.0.0.1:4322`.
- Templates: `panel/nginx/reteia-http.conf`, `panel/nginx/reteia-https.conf`.
- Setup script: `panel/scripts/setup-ssl.sh`.
- After SSL activation, update `.env` `PANEL_URL` and all OAuth redirect URIs.

### 15.5 Watchdog

- `comway-watchdog.service` monitors health endpoint.
- Sends `POST /admin/health-cooldown` when rate-limit/quota detected.
- Backs off using `PANEL_SERVICE_NAME=comway-panel`.

### 15.6 Backup

- Automatic daily DB backup at startup (max one per 24 h, keeps last 10).
- Remote backup configs in `backup_configs` (SFTP/S3) managed via UI.

---

## 16. Conventions and Best Practices

### 16.1 Code and docs

- **Code language:** English identifiers and comments.
- **UI language:** Spanish.
- **No hardcoded secrets:** all credentials come from `.env` or DB UI configuration.
- **No logic changes in docs/comments agents:** only add documentation or comments.
- **Route auth:** always use `requireAuth(..., permission?)` or `requirePermission(...)`.
- **Audit:** log security-relevant and data-mutating actions.
- **Error handling:** global handler in `src/index.ts` strips stack traces in production.
- **UI configuration principle:** fleet-wide preference is to configure everything through the UI, not `.env` edits.

### 16.2 Documentation

- Docs live in `panel/docs/` (Obsidian-format vault) and render in-app through the custom engine (`src/docs.ts` + `src/markdown.ts`) at `/admin/help`, `/admin/docs` and public `/docs` — no build step.
- Workflow, front-matter rules and callout syntax (`> [!TIP]`, `> [!WARNING]`, `> [!IMPORTANT]`, `> [!INFO]`) are defined in [`SKILL-reteia-docs.md`](/admin/docs/project/SKILL-reteia-docs.md).
- Internal links use the `/admin/docs/<ruta>.md` format so they work both in Obsidian and in-app.
- Architecture decisions are recorded as ADRs in `docs/developer/` (see [`ADR-0001`](./ADR-0001-docs-engine-hono.md)).

### 16.3 Design system

- Design tokens (colors, spacing, typography) live in `public/css/design-tokens.css` and are consumed by the server-rendered views.
- Rules and migration plan: [`SKILL-design-system.md`](/admin/docs/project/SKILL-design-system.md).

### 16.4 Testing

- Tests are co-located `*.test.ts` next to the module under test; run `bun test`, type-check with `bunx tsc --noEmit`.
- Full QA flow (unit → e2e → build): [`SKILL-reteia-test.md`](/admin/docs/project/SKILL-reteia-test.md).

### 16.5 Multi-agent work

- Tasks touching more than ~3 files or new features go through the cowork protocol: [`SKILL-reteia-cowork.md`](/admin/docs/project/SKILL-reteia-cowork.md) and [`COWORK_PROTOCOL.md`](/admin/docs/workflows/COWORK_PROTOCOL.md).
- Immutable session rules: [`RULES.md`](/admin/docs/project/RULES.md).

---

## 17. See Also

- `DATABASE_SCHEMA.md` — full ER diagram and table reference.
- `SECURITY_ARCHITECTURE.md` — threat model and OWASP mapping.
- `MCP_INTEGRATION.md` — MCP tools, schemas, and HITL flow.
- `ADR-0001-docs-engine-hono.md` — why the docs engine is custom Hono code instead of Starlight/Docusaurus.
- `MEMORY.md` and `BACKLOG.md` — current state and remaining work.
- `docs/guides/` — user-facing Spanish guides.
