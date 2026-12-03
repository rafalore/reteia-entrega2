---
title: Project Memory — Reteia AI Panel
description: Conservar las decisiones arquitectónicas, el estado actual y las convenciones de trabajo de Reteia de forma centralizada, accesible tanto para agentes de IA…
audience: internal
tags: [project, memory, reteia, ai, panel]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Punto de entrada canónico a la memoria del proyecto Reteia. Para el detalle completo lee [`MEMORY-reteia-project.md`](./MEMORY-reteia-project.md) (memoria de proyecto) y [`MEMORY-panel.md`](./MEMORY-panel.md) (memoria técnica del panel).

# Project Memory — Reteia AI Panel

## Current state (2026-11-12) — "Reteia 100% SOTA 2026" complete: global activation + full test cycle

- **Global activation (owner decision, this installation):** the 8 SOTA toggles were turned ON globally via `feature_overrides` with tenant `''`: `rag_hybrid`, `graphrag`, `evals`, `observabilidad`, `tool_intent_guard`, `reflexion`, `tot_planner`, `lora_adapters`. The code's factory behavior stays OFF-by-default (product docs describe the toggle as opt-in; this deployment has them ON).
- **Service:** `reteia-panel.service` enabled and active under systemd.
- **Full test cycle (final):** E2E **17/17** (CW-199: `/admin/upload-image` y `/admin/upload-reference-image` devolvían 200 ante rechazos de validación → ahora 413 >5MB / 400 otro rechazo, con test de regresión `src/upload-image-endpoint.test.ts`); regresión visual **0% en 6 shots x3 corridas** (CW-200: el tour de producto scrolleaba la página durante la captura → `scrollIntoView`/`scrollTo` no-op en captura; hardening: las 5 cards del home siempre renderizan métrica estable ante fallo de tool); baselines promovidos (los 5 diffs eran cambios UI SOTA intencionales, cero regresiones). Suite final **3927 pass / 0 fail / 313 test files** ver §Verification abajo. `bun audit`: **13 → 0 vulnerabilidades** (CW-201, ver abajo).
- **Seguridad (CW-2026-11-12, entrada BACKLOG CW-201):** `bun audit` de 13 a 0 — update de dependencias (Capacitor 8.6.0 resuelve las 2 críticas, zod 4.6.7, happy-dom 21.0.4, @hono/node-server 2.1.7) + overrides package.json (glob ^14.0.2 / minimatch ^11.0.1 / brace-expansion ^5.0.11) para la cadena dev-only de @capacitor/cli; CLI verificada (`cap --version` 8.6.0). Migración de código zod 3→4 en 7 archivos — incluye 2 bugs reales de runtime (`.error.errors` no existe en zod 4; quedó `.issues`). Ruta pública `/entrega/` (entrega UTN) eliminada del nginx → 404 verificado (archivos conservados en disco en /home/claude/mailing-preview).
- **Wizard nuevo `ia-sota`** (8 módulos IA SOTA con toggle + link a guía) integrado al wizard inicial (paso skippable "Inteligencia artificial"); guías nuevas REFLEXION.md y TOT_PLANNER.md; fix de typo `instagram_resable_video` en `scripts/enable-instagram-video.ts`.
- **CW-202/203 (auditoría 1:1 + wizards para todo + capturas reales):** auditoría de las 165 guías en 10 lotes (~60 drift menor corregido, 21 DRIFT-MAYOR con nota WARNING para decisión de rewrite/deprecar, 15 bugs de producto registrados en BACKLOG; secreto SSH redactado de BUILD_AND_DEPLOY.md — owner debe rotarlo). 10 wizards nuevos (equipo-accesos, contenido-avanzado, audiencia, multimedia, analitica, conocimiento, api-acceso, marca-blanca, agentes-autonomos, ajustes-sistema) → 48 wizards, cobertura completa de lo configurable; Resumen del onboarding enlaza la configuración inicial completa del tenant; sistema de capturas rediseñado a navegación real (server real + login TOTP + Playwright), 43/43 ventanas con imagen real, gate `--check` estricto verde. Suite 323 archivos.
- **Groq + pre-compresión SLM (2026-11-12):** Groq Cloud agregado al catálogo de proveedores LLM (modelos gpt-oss verificados en vivo; Llama del free tier fue deprecado 2026-08-16), con fixes de paso: enum de providers en llmConfigSchema, endpoint default por proveedor, modelo default del wizard. Nuevo flag `slm_precompress` (9º módulo de ia-sota): pre-compresión del contexto con Ollama local antes del modelo principal, fail-open total, aislamiento por tenant, guía SLM_PRECOMPRESION.md + topic de ayuda. Suite 338 archivos.
- **CW-202 CERRADO (2026-11-12):** los 15 bugs de producto resueltos con tests E2E (13 archivos `src/cw202-*.test.ts` — Reddit publicable, hilo en campañas, picker de plantillas en omni, descarga MP4/guardar asset, co-editing cableado, sidebar Goals autónomos, llm-adapters en el hub, reset 2FA con botón, pantalla de notificaciones, signing secret de Slack, copys de menú, 2 limpiezas de código muerto) y las 19 guías DRIFT-MAYOR reescritas contra el código final (incl. API_REFERENCE regenerada y las 4 .en sincronizadas). Suite: **4077 pass / 0 fail / 336 archivos**. Lección: el rate limiter global por IP (200 req/15min, in-memory) se agota con la suite completa → patrón `resetRateLimits()` por archivo (aplicado en omni-seguimiento). Pendiente menor: recaptura de 2 screenshots de docs/screenshots (script de captura requiere arreglo o credenciales owner).
- **Fixes / cleanups:**
  - Removed the `instagram_resable_video` typo row from `feature_overrides` (real flag: `instagram_resumable_video`). Follow-up: `scripts/enable-instagram-video.ts` still writes the typo key if run — reported to the owner.
  - Fixed a placeholder with georeferencing in `src/ai-writers-views.ts` (zero-georeferencing law); verified the file now has geo-free placeholders.
- **Docs 1:1:** new guides `docs/guides/REFLEXION.md` and `docs/guides/TOT_PLANNER.md` (verified against `src/reflexion.ts`, `src/agents/goal-runner.ts`, `src/tot-planner.ts`, `src/agents/goals.ts`, `src/agentic-routes.ts`; both modules have no admin screen and no route in `index.ts`, so the guides document how each module manifests). `docs/guides/RAG.md` already covered hybrid search + GraphRAG — no duplicate guide created. Indexes updated: `docs/guides/INDEX.md` and `docs/INDEX.md` (`INDEX.en.md` intentionally deferred: it does not list the recent SOTA guides either). `MISSING_GUIDES.md` needed no change (these modules have no routes).

## Current state (2026-11-11) — SOTA program phases 1-5 delivered

The "Reteia 100% SOTA" program (UTN course as validating checklist; workflow: `docs/workflows/sota-course-workflow.md`, backlog entry 2026-11-11) closed its phases 1-5 with **13 SOTA pieces delivered**, all behind feature flags that are **OFF by default** (DEFAULT_OFF pattern: flag OFF → friendly notice with a link to Configurar → Módulos, never a 403).

Pieces and activation (all in **Configurar → Módulos**, group "Inteligencia artificial", unless noted):

| # | Piece | Flag | Where |
|---|---|---|---|
| 1 | LLM provider carousel: 429/quota cooldowns with auto-recovery (CW-195) | always on | Proveedores de IA |
| 2 | Guaranteed structured output (`chatWithSchema`, per-provider schema) (CW-195) | always on | LLM layer |
| 3 | Hybrid RAG: BM25 + vectorial + RRF + LLM re-ranking (CW-196) | `rag_hybrid` | Configuración → IA → Contexto del sitio web |
| 4 | GraphRAG: triples extraction + multi-hop BFS local search (CW-197) | `graphrag` | `/admin/knowledge/graph` |
| 5 | AI evals: golden set + LLM judge + pass^k (CW-198) | `evals` | `/admin/evals` |
| 6 | Tree-of-Thoughts planning with heuristic pruning | `tot_planner` | agentic runtime |
| 7 | CAG: stable brand context prefix + Ollama keep_alive | config | LLM provider options |
| 8 | Reflexion: episodic lessons buffer for the critic | `reflexion` | agentic runtime |
| 9 | Observability: OTel gen_ai traces, cost per tenant, p50/p95 | `observabilidad` | `/admin/observability` |
| 10 | Formal skills loader: SKILL*.md frontmatter + progressive disclosure | n/a | `docs/project/` skill files |
| 11 | Hardened MCP: Streamable HTTP transport + DNS-rebinding guard (CW-200) | `MCP_STREAMABLE_ENABLED` | `/mcp/streamable` |
| 12 | Tenant fine-tuning: QLoRA dataset from approvals → GGUF → Ollama adapter | `lora_adapters` | `/admin/settings/llm-adapters` |
| 13 | AgentDojo tool guard: allowlist per intention + audit (fail-closed) | `tool_intent_guard` | agentic runtime |

Plus CW-199 (official vendor doc links in every settings screen + consolidated `enlaces-oficiales` help topic) and new help topics (`graphrag`, `evals`, `tot-planner`, `reflexion`, `observabilidad`, `tool-intent_guard`, `lora-adapters`).

**Closed debt (decided, documented):**
- LoRA orchestrator wiring: explicitly deferred to phase 6 (TODO in `src/lora-adapter-routes.ts`); the panel exports data + training script, training runs externally (Colab/local GPU).
- AgentDojo redteam: adversarial cases live in `src/tool-intent-guard.test.ts` (guard + orchestrator-v2 dispatch integration) and the `src/agents/redteam2-agentic-orchestrator-bypass.test.ts` regression suite (bypasses B1/B4/B7 must stay green).

**Live debt (owner's call):**
- Working tree changes are **uncommitted by owner's request** (program delivery + docs closure pending owner's commit/push).
- LinkedIn OAuth connection with real accounts remains a pending human step (CW-193).

Docs 1:1 for the program: `docs/guides/EVALUACIONES.md` (new), `docs/guides/RAG.md` (hybrid + GraphRAG sections), `docs/guides/OBSERVABILIDAD.md` (new), `docs/guides/PERMISOS_INTENCION.md` (new), `docs/guides/LORA_ADAPTERS.md` (in creation by another agent), `docs/guides/mcp-sgchat.md` §12-13, `docs/project/CHANGELOG.md` (entry 2026-11-11), `docs/project/BACKLOG.md` (decision: OAuth 2.1 out of scope).

## Purpose

Conservar las decisiones arquitectónicas, el estado actual y las convenciones de trabajo de Reteia de forma centralizada, accesible tanto para agentes de IA como para desarrolladores humanos.

## Current architecture decisions

- **Single source of truth:** toda la documentación de proyecto (skills, memory, backlog, planes) vive en `panel/docs/project/`.
- **Stack:** Bun + TypeScript (ESM) + Hono + SQLite (`bun:sqlite`) + server-side HTML.
- **Auth:** bcrypt, JWT sessions (`jose`), TOTP 2FA (`speakeasy`), RBAC con roles/permisos y audit logs.
- **AI router:** cascade cloud-first con fallback local (Ollama); `privacy_mode=true` salta proveedores no locales.
- **Multi-network publishing:** LinkedIn, X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest, YouTube, Threads, Mastodon, Telegram, Reddit, Twitch, Google Business, blog, WordPress, email (Brevo/Resend/Mailchimp/SMTP).
- **Ads module:** conectores reales para Meta, LinkedIn, X, TikTok, Pinterest; job queue SQLite, rate limiter centralizado y A/B testing.
- **License / ops / updates:** license server self-hosted (Hono + SQLite + Ed25519), ops dashboard, telemetry cada 6 h, updates firmados con rollback.
- **PWA-first:** manifest dinámico, service worker, instalación, white-label vía AsyncLocalStorage.
- **Guardrails:** escaneo heurístico + modelos Ollama locales + proveedores hosted, fail-closed por defecto.
- **Quality guardrails:** opciones configurables por prompt en `prompts.quality_options` para reducir contenido genérico de IA; escáner de frases genéricas con tabla `phrases_to_avoid` gestionable desde UI.
- **Security:** CSP, CSRF, HSTS, rate limiting, IP allowlist, dependency scanning, smoke tests en `/admin/security`.
- **GDPR / LGPD compliance:** módulo de privacidad con inventario de datos personales, políticas de retención, exportaciones JSON, solicitudes de eliminación con aprobación y ejecución, y consentimiento de cookies con banner público. Permisos `gdpr.view` / `gdpr.manage` en RBAC.
- **Browser extension:** manifest v3 en `browser-extension/`, scoped API keys, endpoint `POST /api/extension/quick-post`.

## Active backlogs

- [`BACKLOG.md`](./BACKLOG.md) — índice de backlogs.
- [`BACKLOG-reteia.md`](./BACKLOG-reteia.md) — backlog de proyecto (work streams, features comerciales).
- [`BACKLOG-panel.md`](./BACKLOG-panel.md) — backlog técnico detallado del panel.
- Originales en el filesystem:
  - `comway-FINAL/panel/BACKLOG.md`
  - `.reteia/backlog.md`

## Cowork conventions

> **Invariant rules — always apply. Full text and priority order in [`RULES.md`](./RULES.md): token saving > backlog tracking > docs/tests after dev.**

- Usar `reteia-cowork` para cualquier tarea no trivial (>3 archivos, >30 min, feature nueva, integración o investigación).
- Investigar SOTA antes de codear.
- **Token saving — always applies (priority #1):** use scripts, local file operations and the local Ollama endpoint first; after 2 failed attempts fall back to the main assistant. Reserve the main assistant for architecture, complex debugging, user-facing decisions and final integration.
- **Backlog state tracking — always applies (priority #2):** every task must be recorded in the canonical backlog with status before work starts (✅ done, 🚧 in dev, ⏳ pending/blocked, ❌ out of scope). Critical hotfixes may be recorded right after the first recovery action.
- **Development first, then docs/tests — always applies (priority #3):** finish the implementation stream before running full QA passes or writing documentation. Verification and guides come after the feature is code-complete. Focused unit tests before a small function (TDD) are allowed.
- Escribir tests para todo cambio; no romper tests existentes.
- Ejecutar `bun run build`, `bunx tsc --noEmit`, `bun test` y `bun run scripts/e2e-test.ts` antes de declarar una tarea terminada.
- Actualizar docs, backlog y memory tras decisiones significativas.
- Checkpoint de contexto al ~70 %: actualizar esta memoria, los skills y el backlog, luego compactar/resumir.
- No deploy en GoDaddy ni mutaciones de git sin confirmación explícita.

## Skills and memory map

Ver [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md) para el mapa completo de skills y memoria.

## Detailed memory files

- [`MEMORY-reteia-project.md`](./MEMORY-reteia-project.md) — brand, audiencia, políticas de LLM, work streams, estado UI/UX, licencias, PWA.
- [`MEMORY-panel.md`](./MEMORY-panel.md) — detalle técnico completo: estructura de archivos, tablas principales, features implementadas, convenciones, comandos útiles, bloqueadores.

## Developer docs

1. [`panel/docs/developer/MANUAL.md`](../../docs/developer/MANUAL.md)
2. [`panel/docs/developer/DATABASE_SCHEMA.md`](../../docs/developer/DATABASE_SCHEMA.md)
3. [`panel/docs/developer/SECURITY_ARCHITECTURE.md`](../../docs/developer/SECURITY_ARCHITECTURE.md)
4. [`panel/docs/developer/MCP_INTEGRATION.md`](../../docs/developer/MCP_INTEGRATION.md)
5. [`panel/docs/reference/ROUTE_MAP.md`](../../docs/reference/ROUTE_MAP.md)

## Last Updated

2026-11-11 — SOTA program phases 1-5 closed: 13 pieces delivered behind OFF-by-default flags (see "Current state" above). OAuth 2.1 for the MCP recorded as out of scope by design (BACKLOG decision entry).

2026-08-24 — Non-frontier backlog integration completed: Telegram, Reddit, Twitch, co-editing, tutorials and Capacitor UI wired into `src/views.ts`, `src/help.ts`, `src/rbac.ts` and wizards. Full verification: `bunx tsc --noEmit` clean, `bun run build` OK, `bun test` 1174 pass / 0 fail. SgChat MCP bridge remains verified 100% end-to-end; no pending actions on that front. Landing one-pager amount fixed to €500K; deploy to GoDaddy in progress.
