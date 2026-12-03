---
title: LXC 2007 — Reteia Panel Reference Manual
description: Version: 1.0.0 Last update: 2026-08-17 Owner: Claude-LXC2007 (Reteia / webdev) Status: production Repository: /home/claude/comway-FINAL
audience: user
tags: [manuals, lxc2007, reference, manual, lxc, 2007]
last_verified: 2026-09-04
status: draft
---
# LXC 2007 — Reteia Panel Reference Manual

**Version:** 1.0.0  
**Last update:** 2026-08-17  
**Owner:** Claude-LXC2007 (Reteia / webdev)  
**Status:** production  
**Repository:** `/home/claude/comway-FINAL`

---

## 1. Overview

LXC 2007 hosts **Reteia**, the social-media management and content-publishing platform for Comway and white-label resellers. It is a single-tenant Bun/Node application built with Hono, SQLite and server-side HTML. The panel orchestrates:

- Content generation with local/cloud LLM fallback.
- Publishing to LinkedIn, X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest, YouTube, Threads, Mastodon, Google Business and WordPress blogs.
- Scheduling, editorial campaigns, analytics, social inbox and community replies.
- AI-powered media generation (images, video, audio) with brand-aware master prompts.
- GEO (Generative Engine Optimization) and web/social research via optional local CLI adapters.
- MCP server (read-only + HITL write tools) consumed by SgChat, and an MCP client to consume SgChat backend tools.
- Security stack: RBAC, guardrails, encryption, rate-limiting, CSP, honeypot, IP allowlist, audit logging.

This manual is the entry point for operators and programmers. Each significant source file has a companion Linux-style man-page under `docs/man-pages/`.

---

## 2. Architecture

```mermaid
flowchart TB
    subgraph "LXC 2007"
        A[Bun/Hono Panel]
        B[SQLite DB]
        C[Local Filesystem /public /dist]
        D[MCP Server]
        E[MCP Client SgChat]
        F[Scheduler / Cron]
    end
    A --> B
    A --> C
    A --> D
    E --> A2[SgChat MCP Backend]
    A --> F
    A --> G[Ollama Router 192.168.200.2:11435]
    A --> H[External APIs LinkedIn, Meta, etc.]
    A --> I[WordPress / Deploy targets]
    J[Admin Browser] --> A
    K[SgChat Chatbot] --> D
```

### Component responsibilities

| Component | File(s) | Purpose |
|---|---|---|
| HTTP server / router | `panel/src/index.ts` | Registers routes, middleware, static files, PWA manifest, service worker. |
| Database access | `panel/src/db.ts` | SQLite schema, queries, migrations, app settings. |
| Authentication | `panel/src/auth.ts` | Password hashing, sessions, JWT helpers. |
| Authorization | `panel/src/rbac.ts` | Roles, permissions, audit logs. |
| LLM orchestration | `panel/src/llm.ts` | Local Ollama + OpenRouter + fallback cascade. |
| Guardrails | `panel/src/guardrails.ts` | Multi-layer prompt/content safety scanner. |
| MCP server | `panel/src/mcp/server.ts` | Exposes read-only tools and HITL social reply for SgChat. |
| MCP client | `panel/src/mcp/client.ts`, `panel/src/mcp/sgchat.ts` | Consumes SgChat `llm.route`, `guard.check`, `rag.query`, `chat.send`. |
| GEO adapter | `panel/src/geo.ts` | Wraps `egeo` CLI for content optimization. |
| Research adapter | `panel/src/agent-reach.ts` | Wraps `agent-reach` CLI for web/YouTube/RSS/GitHub/search. |
| Views | `panel/src/views.ts` | Server-side HTML layout and components. |

---

## 3. Configuration

### Environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | `sqlite://./database/panel.db` | SQLite database path. |
| `SESSION_SECRET` | yes | — | 32+ char secret for cookie sessions. |
| `PANEL_ENCRYPTION_KEY` | yes | — | 32+ char key for AES-256-GCM secrets. |
| `OLLAMA_URL` | no | `http://192.168.200.2:11435` | Local Ollama router endpoint. |
| `OLLAMA_KEY` | no | — | Bearer token for Ollama. |
| `OPENROUTER_API_KEY` | no | — | Cloud LLM fallback key. |
| `MCP_API_KEY` | no | — | API key for incoming MCP clients (SgChat). |
| `PANEL_URL` | no | `http://localhost:4322` | Public panel URL used in OAuth redirects and emails. |

### Runtime settings

Many settings are stored in the `app_settings` SQLite table and override env vars at runtime:

- `brand_config` — colors, logo, favicon, white-label flags.
- `guardrail_config` — enabled scanners, thresholds, fail-closed mode.
- `sgchat_mcp_config` — SgChat MCP consumer configuration (encrypted API key).
- `mcp_allowed_tools` — allowlist for incoming MCP tools.

Edit these via the admin UI (`/admin/app-settings`, `/admin/settings/guardrails`, `/admin/settings/sgchat-mcp`, `/admin/settings/mcp`).

---

## 4. Operation

### Daily commands

```bash
# Development
cd /home/claude/comway-FINAL/panel
bun run dev

# Production build
bun run build
bun run start

# Tests
bun test

# Type check
bunx tsc --noEmit
```

### Restart procedure

```bash
cd /home/claude/comway-FINAL/panel
bun run build
tmux send-keys -t web_kimi.0 C-c
sleep 3
bun run start
```

### Backup

The panel auto-backs up the SQLite DB on startup to `panel/database/backups/`. For manual backup:

```bash
cp /home/claude/comway-FINAL/panel/database/panel.db \
   /home/claude/comway-FINAL/panel/database/backups/panel-$(date +%Y%m%d-%H%M%S).db
```

---

## 5. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `comway-default` returns `upstream_error` | Ollama backend alias down or misconfigured | Check Ollama health, ask PVE to restart/warm the alias. |
| 401 on MCP tools | Wrong or missing `MCP_API_KEY` / Bearer header | Verify key in SgChat connector and `mcp_client_keys` table. |
| Login blocked after failures | Brute-force protection | Wait 15 minutes or clear `login_attempts` table. |
| Build fails with CSP nonce error | Missing `getNonce` in route | Use `renderLayout(c, title, content, user)`. |
| High memory usage | Too many concurrent image/video jobs | Reduce `MAX_CONCURRENT_MEDIA_JOBS` or restart scheduler. |

---

## 6. Ollama integration status

- Normalized client: v1.1.1 (`consumer="reteia"`).
- Suite v1.1.0: 25/25 PASS.
- 15-min stress test: 366/366 OK (100%), 0 errors, 0 timeouts.
- Latency: default p50 ~1.7s / p95 ~4.5s; fast p50 ~1.4s / p95 ~5s; bge-m3 p50 ~250ms / p95 <300ms.

## 7. References

- [Man-pages index](../man-pages/index.md)
- [BACKLOG](../BACKLOG.md)
- [ACUERDOS SgChat⇄webdev](../../ai-bridge/ACUERDOS.md)
- [Ollama Access Guide](../../OLLAMA_ACCESS_GUIDE.md)
- [README](../../README.md)
