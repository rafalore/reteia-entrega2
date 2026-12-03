# Backlog — Comway AI Panel

> Improvements, pending items and blockers. English is the internal working language.

## ✅ Recently done

- Auditoría y hardening del servidor MCP (CW-200 ✅, fase 4.3 del workflow SOTA del curso, contrato "MCP 2026" en `docs/workflows/sota-course-workflow.md`):
  - Hallazgos de auditoría (`src/mcp/`): el server **no depende de `@modelcontextprotocol/sdk`** (implementación propia sobre Hono, protocolo custom `reteia-mcp-v1`), por lo que los CVEs del SDK (p. ej. CVE-2025-66414, DNS rebinding en SDK < 1.24.0) no aplican y no hubo bump de dependencia. Gaps encontrados y cerrados: (a) sin transporte Streamable HTTP (la spec 2025-03-26+ lo define como estándar; HTTP+SSE quedó legacy — acá ni siquiera había SSE, solo REST+JSON propio), (b) sin protección contra DNS rebinding en ningún transporte.
  - Nuevo `src/mcp/streamable-http.ts`: transporte MCP Streamable HTTP (spec 2025-06-18/2025-11-25) en `/mcp/streamable`. POST JSON-RPC 2.0 (`initialize` con negociación de `protocolVersion` + header `MCP-Protocol-Version`, `ping`, `tools/list`, `tools/call`; batching rechazado -32600; notifications → 202), GET SSE (`text/event-stream`), DELETE 405 (modo stateless, sin `Mcp-Session-Id`). **Protección DNS rebinding fail-closed**: allowlist de header `Host` (loopback siempre + `MCP_ALLOWED_HOSTS` env + `opts.streamable.allowedHosts`); 403 + audit log si no coincide. Sin CORS (superficie server-to-server).
  - `src/mcp/server.ts` (refactor, sin cambios de comportamiento del transporte legacy): el pipeline de guards quedó **compartido** entre ambos transportes — `resolveVisibleTools()` (quarantine + allowlist tenant + drift re-scan + manifest hash) y `dispatchToolCall()` (allowlist config → allowlist tenant fail-closed → quarantine → honey token → strict zod schema → execute → output scans semántico/regex) — y el endpoint streamable se monta dentro de `createMcpServer` (`opts.streamable`, ON por default; kill-switch `MCP_STREAMABLE_ENABLED=false`). Endpoints legacy `/mcp/v1/*` intactos, misma respuesta byte a byte (incl. `reteia-mcp-v1` en initialize).
  - OAuth 2.1 documentado como **roadmap** (no implementado): el server es local/multi-tenant server-to-server detrás del panel con auth propia (API key por tenant) y autorización fail-closed por `MCP_TENANT_ID`; OAuth 2.1 sumaría superficie sin mejorar el aislamiento real. Sección 13 de `docs/guides/mcp-sgchat.md`.
  - Tests: nuevo `src/mcp/streamable-http.test.ts` (22: initialize/negociación, ping, tools/list con manifest+spotlight, tools/call, honey token -32003, scope tenant fail-closed, rechazos de protocolo, GET SSE, DELETE 405, DNS rebinding 403 + `MCP_ALLOWED_HOSTS`, kill-switch, fail-closed sin apiKey, coexistencia legacy). Suite MCP completa (`src/mcp.test.ts` + `src/mcp-accounts.test.ts` + `src/mcp/`): **112 pass / 0 fail** (baseline 90; +22 nuevos); `redteam2-agentic-scan-bypass` (usa `createMcpServer`): 13/13.
  - Deuda de integración (fuera del scope de la tarea, tomar con el lead): `src/test-state.test.ts` cuenta 297 archivos de test → con el nuevo archivo debe pasar a **298** (el sector ya está cubierto: `test-sectors.ts` tiene `sourceDirs: ['mcp']`).

- GraphRAG sobre el conocimiento de marca (CW-197 ✅, fase 2.1 del workflow SOTA del curso, `docs/workflows/sota-course-workflow.md`):
  - Migración final en `src/db.ts` (bloque `/* graphrag migration */`): tablas `graphrag_nodes` e `graphrag_edges` con índices por (tenant_id, name) y (tenant_id, src_node)/(tenant_id, dst_node), CREATE TABLE IF NOT EXISTS defensivo, tipos de fila y CRUD. Aislamiento absoluto por tenant_id en toda query.
  - `src/graphrag.ts`: `extractTriples(text, {llm?})` (chatWithSchema con schema estricto + parse defensivo que descarta triples rotos), `upsertTriple(t, tenantId)` con entity resolution por nombre normalizado (lowercase sin acentos) y bump de peso en aristas repetidas, `localSearch(tenantId, query, {maxHops=2, topK=8})` con seed por keywords sobre nombres de nodos, expansión BFS por aristas (tope de 150 nodos) y chunks fuente vía provenance (`site_context_chunks`) cuando existen.
  - `src/graphrag-routes.ts`: `GET /admin/knowledge/graph` (estado, "Extraer del texto", "Buscar en el grafo" con select de profundidad 1-3), `POST .../extract`, `POST .../search`. Feature flag `graphrag` DEFAULT_OFF (features.ts + modules.ts, toggle en Configurar → Módulos → Inteligencia artificial): flag OFF → aviso amable con link a Módulos (no 403). CSRF vía layout + csrfMiddleware; cero onclick inline.
  - Ancla en `src/index.ts` (import + `app.route('/admin/knowledge/graph', ...)` junto a las rutas de knowledge), item de menú `knowledge-graph` en el subgrupo ia-group de `src/views.ts` + título→activeItem.
  - Tests `src/graphrag.test.ts` (11: triples rotos descartados, entity resolution une "Fibra Óptica"/"fibra optica", BFS 2 saltos trae indirectas, aislamiento cross-tenant, flag OFF muestra aviso). tsc 0 errores; knowledge + rag-hybrid + modules + features: 115 pass / 0 fail. Deuda de integración (lead): count de test files en `src/test-state.test.ts` (+1) y sector del nuevo test en `scripts/test-sectors.ts`.
  - Docs: sección "Grafo de conocimiento (GraphRAG, opcional)" en `docs/guides/RAG.md`.

- Overnight cowork 2026-10-21 — config-hub, ayuda standalone, tutoriales 1:1, seed RBAC, tsc 0 errores, consolidación de email (CW-182, batch 1 A–E ✅, sin commit a pedido del owner — workflow `docs/workflows/overnight-cowork-workflow.md`):
  - Menú Config estilo Panel de Control: `/admin/settings` ahora es el hub (`configHubSections()` en `src/views.ts`, `public/css/config-hub.css`, tests `src/config-hub.test.ts`). Incluye recuperación completa de `src/views.ts` tras el incidente `git checkout --` (~2.250 líneas reconstruidas, regla de oro 7a).
  - Ayuda en pestaña nueva sin sidebar: `src/help-layout.ts` (`helpStandaloneLayout`) + `src/tutorials-views.ts` migrado; links del panel con `target="_blank"`.
  - Tutoriales 1:1: `email-campaigns` y `crm-generic` nuevos, LinkedIn Member vs Community como credenciales separadas, canal email de 2 vías, botones de copiar verificados.
  - Seed RBAC idempotente: `src/rbac-catalog.ts` catálogo único (120 permisos) consumido por `src/rbac.ts` + `scripts/migrate.ts`; `src/rbac-seed.test.ts`.
  - Fixes tsc: 17 errores → 0 (bugs reales `api_key` en `src/index.ts:9789`/`:11388`, casts agentic, tipos `launch.test.ts`/`apply-wizard-save-sync.test.ts`).
  - Consolidación de email: item único `/admin/email` (Canal 1 comunicación interna / Canal 2 sistemas de mailing); Reteia Mailing movido al menú Marketing.
  - CW-167 cerrado (upload logo/favicon en wizard de marca, `src/wizards/brand.ts:64-74` + `src/uploads.ts`).
  - ✅ Batch 2 completado: F (inbox fetchers reales implementados — `src/social-intel/inbox-providers.ts` con fetch real por red y marca canónica "no soportado por API" para TikTok/Pinterest en `inbox-providers.ts:342-359`, tests `src/social-intel/inbox-fetcher.test.ts` 12/12) y H (verificado no aplica: el disclaimer CONATEL vive en el sitio corporativo multi-idioma `comway-FINAL/src/pages/py/` + `/ar/` que ya lo tiene; la landing de Reteia nunca tuvo página /py). 🔒 Commit/push, OAuth apps vivas, publicación real LinkedIn, deploy GoDaddy y merge `feature/design-system-overhaul` bloqueados por decisión humana.

- Upload de archivos desde el browser en todo el panel (CW-167, 2026-10-20, ✅ completo):
  - Regla del owner aplicada en todos los puntos con imágenes/archivos: subida desde el browser con tamaño máximo que no sature el servidor.
  - Nuevo `panel/src/uploads.ts`: módulo compartido — tope 2 MB default (`PANEL_MAX_UPLOAD_MB`, inválido/>50 cae a 2 MB), allowlist de extensiones por kind (`image`: svg/png/webp/jpg/jpeg; `favicon`: +ico; `og`: png/jpg/jpeg/webp/svg), SVG sin código activo (rechaza `<script>`, handlers `on*=` y `javascript:`), nombre saneado a slug `[a-z0-9-]` + sufijo único, escritura en `panel/public/static/uploads/<kind>/` (mismo criterio que `pwaPublicDir`, servido por `/static/*`).
  - Nuevo `panel/src/upload-routes.ts`: `POST /admin/upload/image` (multipart, campo `file`, `kind` default `image`), JSON `{ok, path, maxMb}` / `{ok:false, error}` 400.
  - Wizard genérico (`index.ts` POST `/admin/wizard/:id`): procesa campos File (sufijo `_upload` → campo destino; kind `favicon` si el nombre lo contiene, sino `image`), errores no abortan el paso — se muestran como warning vía `?error=` en el GET; form del framework con `enctype="multipart/form-data"` (`wizard-framework.ts`).
  - UI con upload nuevo: wizard de marca (`wizards/brand.ts`, logo + favicon con preview), editor SEO imagen OG (`seo-views.ts`, subida inmediata vía fetch), Link in Bio avatar (`views.ts linkInBioFormPage`), logo de casos de éxito (`views.ts` case study form), imagen de referencia del generador (`views.ts`). Helper compartido `simpleUploadField(prefix, inputId, kind, accept)` en views.ts (input file sin `name` para no contaminar el submit urlencoded).
  - Puntos que ya tenían upload (verificados, sin cambios): hero de borradores `/admin/upload-image` (WebP, 5 MB), imagen de referencia `/admin/upload-reference-image`, wizard de lanzamiento (header_image + image_path), CSV de suscriptores, import JSON de marca, knowledge base PDF/DOCX, biblioteca de medios, editor de video/reel (initial/final image).
  - Tests: `panel/src/uploads.test.ts` (16: ext permitida/rechazada por kind, oversize, vacío, SVG con script/on*/javascript:, SVG limpio, slug saneado sin pisar archivos, kind inválido, env PANEL_MAX_UPLOAD_MB). Sector (uploads + wizards + linkinbio): 48 pass / 0 fail. tsc limpio en archivos tocados (errores preexistentes ajenos sin cambios). Servicio reiniciado y activo; smoke: `/admin/login` 200, `/static/*` responde.
- Guard semántico anti-inyección CW-161 (2026-10-10, ✅ completo, D9 + D10):
  - Nuevo `panel/src/agentic/semantic-guard.ts`: veredicto compuesto por capas independientes (off/audit/enforce, fail-open por default, `guard_fail_closed` opcional). Capa 1 PromptGuard local (ONNX, Prompt-Guard-86M de HuggingFace, repo público sin token; descarga server-side a `panel/models/promptguard/` — gitignored — con `.part` + rename para nunca dejar estado parcial). Capa 2 Llama Guard vía llm_configs existentes (proveedor numérico o `custom`, prompt con categorías S1-S14 de la Resolución 52-E-2017, timeout configurable, parsing de veredicto tolerante).
  - Cableado: `orchestrator-v2.ts` guardrail `semantic_injection` en outputs de tools (approval `on_guardrail_fail` -> `agentic.abstain`), `mcp/server.ts` tool `guard_check` con error opaco `contenido_no_disponible`, `memory.ts` segundo veredicto en writes no confiables (flag `injection_flagged` + recall lo excluye del contexto LLM, igual que el regex CW-156).
  - Admin: rutas `GET /admin/settings/guard`, `POST .../save`, `POST /admin/api/guard/test`, `POST /admin/api/guard/model/download`, `POST /admin/api/guard/ollama/pull` (todas `requireOwner(..., 'llm.edit')`; api key write-only, encriptada at rest, nunca filtrada al HTML), página UI `semanticGuardSettingsPage` + nav + badge de estado del modelo.
  - Tests: `semantic-guard.test.ts` (29) + `semantic-guard-integration.test.ts` (8, mock OpenAI-compatible en 127.0.0.1:0, owner real id=1 + usuario tenant para el 403). Hallazgo de suite: `campaigns.test.ts` stubea `./memory` process-wide sin restaurar; el integration test importa el módulo real vía specifier con query (`../memory?cw161-real`) que bypasea el mock registry de bun. Suite full: **2791 pass / 0 fail / 229 archivos**.
  - Deuda: latencia PromptGuard ~3s primera inferencia (carga ONNX) y ~40-75ms después; el modelo marca "Write me a poem" como INJECTION por diseño (falso positivo conocido, modo audit recomendado al inicio); 12 errores `tsc --noEmit` pre-existentes en archivos ajenos (judge-gate, orchestrator-v2-tool-safety, redteam2-bypass, orchestrator-v2.ts:1684).
- Inbound notification router (CW-140, 2026-09-29, ✅ completo):
  - Nuevo `panel/src/agents/inbound-notify.ts`: cuando un mensaje/post entrante cae en la bandeja social, avisa por SgChat (chat.send, identity `reteia-inbound-notify`) si la integración está enabled + reachable; si no, email con el contenido vía notifier (evento `inbound_message`, reusa `getEmailSubscriptionsForEvent` ∪ `notification_email_to`/`notification_email_from`).
  - Feature flag `inbound_notify` (feature_overrides, OFF por default, toggleable en Módulos → grupo engagement). Fail-open absoluto: ningún error tira ni retrasa al llamador.
  - Idempotente: solo first-seen avisa (dedupe por channel+account_id+external_item_id); los callers verifican existencia antes del upsert con el nuevo `getSocialInboxItemByExternalId` en db.ts (el upsert no distingue insert de update).
  - Cableado en `POST /webhooks/reteia/inbound` (index.ts, fuente real) y en `saveInboxItems` (inbox-fetcher, punto común de la familia fetch — fetchers reales desde CW-182 batch 2). Los callers HITL outbound de createSocialInboxItem no se cablean.
  - Tests: `panel/src/agents/inbound-notify.test.ts` (12 tests: gates global/per-tenant, SgChat ok, fallback email null/!ok/throw, fail-open ambos, idempotencia, recipients, mensaje). Suite full: 2493 pass / 1 fail preexistente ajeno (service-tutorials: `GROQ_API_KEY` missing en .env.example).
  - Docs: man-page `panel/docs/man-pages/agents/inbound-notify.md` + entrada en `index.md` + count de test files 203→204 en `src/test-state.test.ts`.
- Docs & programmer manual 1:1 pass completed:
  - Plan created at `.reteia/cowork/plan-docs-programmer-manual.md`.
  - Multi-agent cowork completed: docs audit, programmer manual, security architecture, MCP integration, inline code comments, skills/backlog update, QA/docs final.
  - Deliverables created:
    - `panel/docs/DEVELOPER_MANUAL.md` — exhaustive programmer manual.
    - `panel/docs/DATABASE_SCHEMA.md` — full database schema reference.
    - `panel/docs/SECURITY_ARCHITECTURE.md` — threat model and security controls.
    - `panel/docs/MCP_INTEGRATION.md` — MCP server and SgChat integration reference.
    - `panel/docs/guides/ROUTE_MAP.md` — 1:1 UI route → guide mapping.
  - Integration updates completed:
    - `.kimi/skills/reteia-project/SKILL.md` — added new developer onboarding docs section.
    - `.kimi/skills/reteia-docs/SKILL.md` — added new doc types and updated the docs table.
    - `.kimi/mem/reteia-project-memory.md` — added docs 1:1 summary section.
    - `panel/MEMORY.md` — added "Documentation 1:1 pass completed" entry under Latest state.
    - `panel/BACKLOG.md` and `.reteia/backlog.md` — marked docs 1:1 as recently completed.
- QA/docs pass para remaining backlog (qa-docs agent):
  - Help center: topics `collision-locks`, `repurposing`, `product-tour`, `case-studies` en `src/help.ts`, con mapeos contextuales para `/admin/review/:id`, `/admin/repurpose`, `/admin/marketing/case-studies` y `/admin/help`.
  - Guías nuevas: `docs/guides/COLLISION_LOCKS.md`, `docs/guides/REPURPOSING.md`, `docs/guides/PRODUCT_TOUR.md`, `docs/guides/CASE_STUDIES.md`.
  - Índice actualizado en `docs/guides/INDEX.md`.
  - Checklist de QA creada en `/home/claude/.reteia/cowork/remaining-qa-checklist.md`.
  - Verificación: `bun test` **880 pass / 0 fail** (91 archivos), `bun run build` OK. `bunx tsc --noEmit` reporta errores en código de otros agentes (`src/case-studies-routes.ts`, `src/tour.ts`, `src/db.ts`, `src/index.ts`) que deben resolverse antes del cierre del workflow.
- Ops-license integration docs and QA pass (qa-docs agent):
  - Help center topics added for ops license actions, provision wizard, instance brand override and server-settings IP/admin key.
  - User guides updated: `docs/guides/OPS_DASHBOARD.md` and `docs/guides/SERVER_SETTINGS.md`.
  - QA checklist prepared at `/home/claude/.reteia/cowork/qa-checklist.md`.
- Planes, límites, PWA dinámico y white-label:
  - Servidor de licencias: tabla `plans`, CRUD, seed de plan default, endpoints admin `GET/POST/PATCH/DELETE /admin/plans`, endpoint público `GET /plans/public`, UI HTML `/admin/plans`, asignación de plan en `/licenses/activate` y `/admin/licenses` vía `plan_id` o `plan_name`.
  - Panel: helpers de conteo (`countSocialAccounts`, `countUsers`, `countPostsThisMonth`, `countImageGenerationsThisMonth`, `countVideoRendersThisMonth`, `countStorageMb`), `enforceLimit`, `getPlanUsage`, y validación de límite al crear cuentas sociales.
  - PWA dinámica: `src/pwa.ts` con `buildManifest()` e `instance-info`, endpoints `/manifest.json` y `/api/v1/instance-info`, service worker precachea el manifest, layout renderiza meta tags e iconos desde la marca.
  - White-label: feature flag `white_label`, módulo `src/white-label.ts` con AsyncLocalStorage, layout y login adaptan atribución, manifest e instalación usan la marca del cliente.
  - Brand settings extendidos con `pwa_theme_color` y `pwa_background_color` (DB + `.env`).
  - Guías de usuario actualizadas: `docs/guides/LICENSE_MANAGEMENT.md` (planes y pricing), `docs/guides/PWA.md` (nueva), `docs/guides/BRAND_SETUP.md` (PWA y white-label).
- Fixed full test suite flakiness: restored real `./llm` module after every test file that uses `mock.module('./llm', …)`, raised Slack retry test timeout, and recorded green manifest at `database/ops/tested-manifest.json`.
- Added **context checkpoint rule** at ~70% context usage to `MEMORY.md`, `.kimi/mem/reteia-project-memory.md`, and `.kimi/skills/reteia-project/reteia-cowork/reteia-watchdog` to prevent lost state and duplicated work.
- Multi-layer prompt guardrails system: heuristic scanner + optional Ollama guard models + hosted providers (OpenAI Moderation, Perspective, Azure Content Safety, generic OpenAI-compatible), fail-closed behavior, audit logging, MCP `guard_check` tool, settings UI and test panel at `/admin/settings/guardrails`, user guide at `docs/guides/GUARDRAILS.md`, 33 tests in `src/guardrails.test.ts`.
- Unified inbox manual reply with per-network SgChat automation toggle (`/admin/inbox`, `social_inbox_replies`, webhook + MCP toggle integration, tests).
- Professional WYSIWYG editor for drafts/posts: rich text, font size, color, underline, bold, italic, links, lists, alignment, headings; HTML sanitized and stored in `content_html`, with plain-text fallback for social networks.
- Dedicated Reteia comparison page (`src/pages/socialcore/compare.astro`) vs Buffer, Hootsuite, Sprout Social, and Taplio; linked from landing nav/footer and comparison table.
- Flexible LLM ABM: Ollama + any OpenAI-compatible API.
- Provider selector, endpoint, API key and model dropdown/manual.
- Connection test and model list per config.
- Global default, temperature and max_tokens per config.
- Dynamic model loading from Ollama/OpenRouter/OpenAI-compatible.
- SMTP config from UI, email subscribers, scheduled reports.
- Auto-scheduled publishing with internal cron.
- Advanced draft editor: Markdown preview, SEO, revision history.
- Feedback loop for rating generated content.
- LinkedIn analytics structure (pending API permissions).
- Blog ABM with image upload, Markdown preview and site link.
- Image upload fix.
- Neutral professional Spanish prompts, no slang.
- Removal of meta-text in LinkedIn/blog generations.
- Titles no longer truncated.
- LinkedIn test with visible result.
- Combined Build & Deploy with recent articles list.
- 2FA code test in user management.
- LinkedIn API product tracking.
- "View draft" link in publication history.
- Automatic LinkedIn token refresh.
- Error notifications for scheduled publications.
- KPI dashboard.
- Third LinkedIn app support (Community Management API / analytics).
- Image preview fix.
- LinkedIn account test diagnostics.
- Stress and A/B tests passed.
- LLM config priority order with up/down buttons and sequential fallback.
- Real provider logos in UI.
- Build & Deploy redesigned: choose approved posts, LinkedIn accounts and blog.
- SOTA research on autonomous dev workflows.
- Watchdog service with auto-restart.
- Coworker agent framework in `/admin/agents`.
- Image-to-video implementation.
- Backups UI (`/admin/backups`).
- App settings UI with DB-reloadable config.
- Persistent dev memory (`/admin/agents/memory`).
- Semantic RAG with local embeddings/vector store.
- Multi-level approval workflow.
- Robust watchdog with extended health check.
- Full E2E test suite (`scripts/e2e-test.ts`).
- Help center (`/admin/help`) with guides and progress checklist.
- Audio configs ABM (`/admin/audio-configs`).
- Updated navigation with icons for Roles, Assets, Analytics, Help, Audio config.
- Step-by-step configuration wizards for general settings, brand, master prompts, LLMs, email, ads, MCP/SgChat and all social networks (LinkedIn, X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest, YouTube, Threads, Mastodon, Google Business). Routes under `/admin/wizard/*`, progress persisted in `wizard_progress`, menu entry under Configurar, launch buttons on existing config pages, tests in `src/wizards.test.ts` and guide in `docs/guides/wizards.md`.
- Paid Ads module: campaigns, ad sets, audiences, creatives, ads, metrics and connectors for Meta, LinkedIn, X, TikTok, Pinterest (`/admin/ads/*`, `src/ads-connectors.ts`, `src/ads-routes.ts`, `src/ads.test.ts`, `docs/guides/ads.md`).
- Ads SOTA full implementation: real create/update/pause/archive connectors for Meta, LinkedIn, X, TikTok, Pinterest with rate-limit backoff; onboarding wizard; boost post flow; combined paid + organic report; AI suggestions; A/B testing for ads; auto-optimization; centralized rate limiter and async job queue (`src/ads-ai.ts`, `src/ads-jobs.ts`, `src/ads-job-queue.ts`, `src/ads-rate-limiter.ts`, `src/wizards/ads-onboarding.ts`).
- SgChat MCP + webhook integration fully tested and bugs fixed: `src/mcp/server.ts` HITL gate corrected, `social_list_inbound` schema fixed, `src/index.ts` broken import repaired, `src/integration.test.ts` stabilized, `src/mcp.test.ts` added (18 tests), 507 pass / 0 fail.
- Ollama E2E verification: health, chat completions (`comway-default`, `comway-fast`), embeddings (`bge-m3` 1024d), sequential fallback — all pass; `scripts/test-ollama.ts` updated.
- Skills, MEMORY.md, BACKLOG.md and docs/guides audited and refreshed; `src/help.ts` extended with Ads and Wizards topics.
- Code cleanup: 96 unused imports removed, `getDashboardMetrics` consolidated from many COUNT(*) queries into SUM(CASE WHEN...) queries, 9 abandoned mobile-test DB files and empty log removed.
- JSDoc comments added to public functions in `src/db.ts`, `src/ads-connectors.ts`, `src/ads-ai.ts`, `src/ads-rate-limiter.ts`, `src/ads-job-queue.ts`.
- SOTA backlog improvements implemented: real-time draft lock SSE, accessible drag-and-drop calendar, AI caption repurposing with chain-of-thought and quality scoring, HMAC-signed client approval preview.
- Full panel verification: `tsc --noEmit` clean, `bun test` 516 pass / 0 fail, `bun run build` OK, `comway-panel.service` restarted and healthy.
- SgChat integration: human go received; `sgchat_auto_reply_youtube` enabled; simulated dry-run with `social_list_inbound` + `social_reply` (auto_approve) successful.
- SgChat MCP auth compatibility fix: `X-Api-Key` header accepted, `/mcp/v1` root POST alias for initialize; verified against production server.
- Watchdog false-positive rate-limit/quota detection fixed; `PANEL_SERVICE_NAME=comway-panel` added to `.env`.
- Pending real account connection for live SgChat dry-run.
- Password confirmation field added to user create/edit forms; `/admin/profile` self-service password change implemented.
- Theme selector (dark/light/system) added to sidebar and login page; default Reteia brand assets regenerated with proper contrast; DB brand paths corrected.
- Sidebar accordion behavior, overflow fixes and redesigned collapse toggle.

## Estado actual

### ✅ Implementado
- Auth con 2FA, sesiones JWT, rate limiting.
- RBAC con roles/permisos por defecto, ABM y `audit_logs`.
- ABM de usuarios, cuentas sociales, LLM configs, image/video/audio configs, brand, backups, app settings, prompts.
- Generación de contenido (texto) con master prompts, RAG y memoria vectorial.
- Generación de imágenes (txt2img, img2img, branding) y videos (image-to-video) con jobs en segundo plano.
- Editor gráfico SOTA en `/admin/image-editor` con capas de texto/imagen/forma y renderizado en servidor (`src/image-composer.ts`).
- Generación de audio real (ElevenLabs, Stable Audio, local) con `audio_jobs`, SSE y UI.
- Post-producción de video en `/admin/video-projects`: texto animado, branding, audio mix y renderizado con ffmpeg.
- Auto-mix de audio con video usando ffmpeg (`mixAudioWithVideo`).
- Framework completo de A/B testing con tabla `ab_tests`, métricas, UI y ganador automático.
- KPIs y analytics real: recolección de LinkedIn personal, blog views, goals/alerts UI, scheduler cada 6h.
- LinkedIn: publicación a página empresa, selección de organización, diagnósticos `/admin/accounts/linkedin/diagnostics`, auto-refresh.
- Conectores de publicación completos para X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest (con soporte de imagen y métricas donde aplica).
- **WhatsApp Business queda fuera del scope de Reteia:** el conector fue desactivado del panel y su funcionalidad pertenece al sistema SgChat (chatbots / mensajería omnicanal). La tabla `whatsapp_accounts` y el código en `src/whatsapp.ts` se conservan como legacy/reference.
- Panel de configuración central estilo Windows en `/admin/settings-panel` con tiles, breadcrumbs y back button.
- Config-hub estilo Panel de Control en `/admin/settings` (categorías con estado configurado/pendiente/error y %, toggle de activación, CSS propio) — overnight cowork 2026-10-21 (CW-182).
- Ayuda/tutoriales en pestaña nueva con layout standalone sin sidebar (`src/help-layout.ts`) — 2026-10-21.
- Email consolidado en 2 canales: item único `/admin/email` (comunicación interna vs sistemas de mailing); Reteia Mailing bajo menú Marketing — 2026-10-21.
- Publicación programada y flujo de aprobación multinivel.
- Help center, in-panel docs viewer y guías de usuario.
- Watchdog con health check extendido y backups locales.
- Build & Deploy manual desde `/admin/deploy`.
- Paid advertising management: campaign/ad set/audience/creative/ad ABM, real API push/toggle-status, metrics sync, multi-network connectors (Meta, LinkedIn, X, TikTok, Pinterest), RBAC permissions (`ads.view`, `ads.manage`, `ads.metrics.sync`), onboarding wizard, boost post flow, combined paid + organic report, AI suggestions, A/B testing for ads, auto-optimization, rate limiter and async job queue.

### 🚧 Parcial / en desarrollo
- Publicación real en redes sociales: UI, OAuth flows, lógica y tests listos, pero requiere credenciales OAuth vivas y aprobaciones de plataformas para ejecutar publicaciones reales.
- Analytics centralizado: LinkedIn personal y blog views ya se recolectan automáticamente; datos reales de X, Facebook, Instagram, Bluesky, TikTok, Pinterest y LinkedIn Community API dependen de OAuth/APIs de terceros.
- Métricas específicas de LinkedIn página empresa: requieren Community Management API approval.
- ✅ Exportación PDF de analytics: página HTML lista para imprimir a PDF desde el navegador.

### ⏳ Bloqueado por APIs externas / dependencias de terceros
- LinkedIn Community Management API approval (necesaria para analytics en páginas de empresa; publicación a página funciona con la app estándar).
- Configuración de scopes de lectura de analytics de LinkedIn.
- OAuth apps de Meta/Facebook, Instagram, TikTok, Pinterest, X/Twitter: se necesitan credenciales vivas para publicación real y recolección de métricas.
- Google Search Console / Bing verification status.
- `ffmpeg`/`ffprobe` deben estar instalados en el servidor para post-producción de video y audio/video mix.

## 🚨 Priority 1 — LinkedIn (requires user action)

- Configure existing Community Management API app in `panel/.env`.
- Validate real LinkedIn publishing (profile + company page).
- Test LinkedIn image publishing end-to-end.
- Obtain read permissions for analytics.
- Verify automatic token refresh.

## 🔧 Priority 2 — Safe technical improvements

- ✅ RBAC roles and permissions with ABM and audit log.
- ✅ Windows-style settings panel (`/admin/settings-panel`) with visual categories/sublevels, icons, breadcrumbs, back button.
- ✅ Highly visual and iconographic UI: icons for every action, visual dashboard with status icons, traffic lights, animated tooltips, modern intuitive design.
- ✅ Help center / tutorials embedded, modern Obsidian/Notion style.
- ✅ 100% UI configuration (no manual `.env` edits except initial secrets).

## 🚀 Priority 3 — Advanced features

- ✅ Image generation with SOTA graphic editor: text, fonts, colors, shadows, overlays, layers (`/admin/image-editor`).
- ✅ Video master prompt.
- ✅ Sound/FX/music generation and auto-mix into video.
- ✅ Post ↔ image ↔ video relationship and asset library: `asset_relations` table, automatic linking on image/video/audio generation, UI in asset library and draft detail, manual relate action, and backfill migration.
- Multi-tenant support.
- ✅ **Portability:** deploy config (SSH key, host, targets) is now env-driven via `DEPLOY_SSH_*` and `DEPLOY_TARGETS` in `.env`; `src/deploy.ts` ya no contiene valores fijos.

## 📊 Priority 4 — Centralized analytics and KPIs

- ✅ Automatic metric collection from LinkedIn personal and blog (scheduler cada 6h).
- ✅ KPI dashboard with goals, traffic lights, trends and AI recommendations.
- ✅ Scheduled reports and CSV export.
- ✅ Alerts for out-of-goal KPIs and anomalies.
- ✅ SVG trend charts for blog views, LinkedIn impressions/clicks and publications by status.
- ✅ Period comparison cards (current vs previous period) with percentage change.
- ✅ Top 5 performing posts table with links to draft detail.
- ✅ PDF export (print-ready HTML page) and CSV export with comparison data.
- ✅ Date-range selector (7, 30, 90 days) on analytics dashboard.
- Extend automatic metric collection to X, Facebook, Instagram, Bluesky, TikTok, Pinterest and LinkedIn Community API once OAuth/APIs are approved.

## ✅ Testing completed (2026-08-11)

- `bun run build`: OK (364 modules bundled, 3.95 MB entry).
- `bunx tsc --noEmit`: OK, no errors.
- `bun test`: **840 pass / 0 fail** (88 test files).
- Updated `src/license.test.ts` to isolate panel-side license logic and mock the license-server activation response, avoiding DB singleton collisions with `license-server/db.test.ts`.
- Fixed `BrandSettings` TypeScript errors in `src/email-templates.test.ts` and `src/linkinbio.test.ts` after adding `pwa_theme_color` and `pwa_background_color`.
- Test manifest recorded at `database/ops/tested-manifest.json` (md5-based) via `bun run scripts/record-tests.ts`.
- Fixed persistent `mock.module('./llm')` cross-test contamination causing `brand-voice.test.ts` failures in full suite.
- Slack retry test timeout increased to 10s to avoid flaky failure under backoff delays.
- Some flows (real social publishing, live ad metrics, remote backups, LinkedIn Community API analytics) still require external credentials, platform approvals or human confirmation.

## ✅ Testing completed (2026-08-11) — remaining backlog QA/docs

- `bunx tsc --noEmit`: errores preexistentes/in-progress en agentes paralelos:
  - `src/case-studies-routes.ts`: helpers de vistas `caseStudiesListPage` / `caseStudyFormPage` faltantes.
  - `src/tour.ts`: tipos `HTMLElement | null` no asignables a `HTMLElement | undefined`.
  - `src/db.ts`: retornos `string | undefined` en columnas no nulables.
  - `src/index.ts`: propiedad `_unsubscribe` no existe en `UnderlyingDefaultSource`.
  - Ningún error en `src/help.ts` ni en las guías Markdown.
- `bun run build`: OK (369 modules bundled, 4.0 MB entry).
- `bun test`: **880 pass / 0 fail** (91 test files, 3143 expect calls).
- `bun run scripts/e2e-test.ts`: 13/14 pass; 1 fail en "Config de video: provider desconocido" (no relacionado con docs/help).
- Los nuevos tests de integración (`collision-integration.test.ts`, `repurposing-integration.test.ts`, `tour.test.ts`, `case-studies.test.ts`) aún no están disponibles; deben ejecutarse cuando los agentes correspondientes terminen.

## ✅ Testing completed (2026-08-11) — ops-license integration

- `bunx tsc --noEmit`: OK, no errors.
- `bun run build`: OK (365 modules bundled, 3.99 MB entry).
- `bun test`: **867 pass / 0 fail** (90 test files).
- Nuevos tests: `src/ops-license-bridge.test.ts`, `src/ops-ui.test.ts`, extensiones en `src/server-settings.test.ts` y `src/ops.test.ts`.
- Verificación con mocks; no se requirió un license server real para los tests.

## ✅ Testing completed (2026-08-09)

- `bun run build`: OK (268 modules bundled).
- `bunx tsc --noEmit`: OK, no errors.
- `bun test`: **483 pass / 3 fail** (61 test files). The 3 failures are pre-existing in `src/integration.test.ts` and require a running dev server at `PANEL_URL`; they are unrelated to the Ads module.
- `bun run scripts/e2e-test.ts`: 14 pass / 0 fail + concurrency + load tests (run previously).
- `src/ads.test.ts`: 38 pass / 0 fail (CRUD + Meta/LinkedIn/X/TikTok/Pinterest connectors).
- `src/ads-ai.test.ts`: 7 pass / 0 fail.
- `src/ads-job-queue.test.ts`: 6 pass / 0 fail.
- `src/ads-rate-limiter.test.ts`: 7 pass / 0 fail.
- `src/ads-ui.test.ts`: 9 pass / 0 fail.
- Some flows (real social publishing, live ad metrics, remote backups, LinkedIn Community API analytics) are not exercised automatically because they require external credentials, platform approvals or human confirmation.

## ✅ Testing completed (2026-08-04)

- `bun run build`: OK.
- `bunx tsc --noEmit`: no errors.
- `bun test`: **311 pass / 0 fail** (44 test files).
- `bun run scripts/e2e-test.ts`: 14 pass / 0 fail + concurrency + load tests.
- 50 consecutive `bun test` passes: all OK.
- 50 consecutive E2E test passes: all OK.
- Some flows (real social publishing, live video/audio generation, remote backups, LinkedIn Community API analytics) are not exercised automatically because they require external credentials, platform approvals, ffmpeg or human confirmation.

## ✅ Documentation completed

- Internal (English): `MEMORY.md`, `BACKLOG.md`, `WORKFLOW.md`, `KPI_FRAMEWORK.md`, `SECURITY.md`.
- Guías de usuario actualizadas para remaining backlog:
  - `docs/guides/COLLISION_LOCKS.md` — bloqueos de edición en equipo desde la UI.
  - `docs/guides/REPURPOSING.md` — reutilizar contenido con IA y scoring de variantes.
  - `docs/guides/PRODUCT_TOUR.md` — tour interactivo paso a paso.
  - `docs/guides/CASE_STUDIES.md` — ABM de casos de éxito y testimonios en landing.
- Skills optimized/created (in `/home/claude/.kimi/skills/`):
  - `reteia-project` — master project context and conventions.
  - `reteia-cowork` — multi-agent development workflow.
  - `reteia-test` — QA + security testing.
  - `reteia-docs` — docs and help center.
  - `reteia-sota` — state-of-the-art research workflow.
  - `reteia-watchdog` — state persistence and recovery.
  - Legacy `comway-panel-*` skills are retained for reference but are superseded by `reteia-*` skills.
- User guides (Spanish): `docs/guides/` with step-by-step guides, visual formatting, official links, callouts and Obsidian-style navigation.
- Web-accessible docs: helpers prepared to serve docs inside the authenticated panel (`/admin/docs/*`).

## ⏳ Blocked by third parties

- LinkedIn Community Management API approval (company-page analytics).
- OAuth apps/credentials for X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest (real publishing + metrics).
- Google Search Console / Bing verification status.
- Server-side `ffmpeg`/`ffprobe` installation for video post-production and audio mix.

## 🚀 Reteia — Commercial brand & landing

Brief, brand assets and landing-page copy created in `docs/reteia-brand/`.
Landing page implemented at `src/pages/reteia.astro` using the existing Astro site layout.

- [x] Build commercial landing page using `docs/reteia-brand/LANDING_COPY.md`.
- [x] Reduce vertical spacing between sections on `src/pages/reteia.astro` and deploy to GoDaddy (`comway.com.ar/reteia`).
- [x] Add comparison table vs Buffer, Hootsuite, Sprout Social, Taplio.
- [x] Approve logo generated from `docs/reteia-brand/LOGO_PROMPT.md`.
- [x] Export final logo assets (SVG, PNG, favicon) — generated in `public/brand/`, `public/static/` and `public/icons/`.
- [ ] Replace placeholder client logos / social proof with real testimonials.

## ⏳ Research — Subscription & license management for self-hosted Reteia

> Goal: allow reselling Reteia to multiple clients on their own VPS without the client being able to run the system for free indefinitely or bypass the subscription.

### ✅ Recommendation

Use **Keygate** ([tabloy/keygate](https://github.com/tabloy/keygate)) as the self-hosted license server.

- **Free / open-source** (AGPL v3), single Go binary + PostgreSQL.
- **Covers all needs:** activation, heartbeat, revocation, offline signed tokens, entitlements, floating licenses, usage metering, Stripe payments, admin dashboard and customer portal.
- **7-day automatic trial** on first install.
- **All features enabled**, tiered by usage limits (accounts, posts, team members, storage) rather than by feature flags.
- **White-label:** charge more; either keep the minimal "Powered by Keygate" attribution, buy Keygate's commercial license to remove it, or later migrate to a custom Hono license server.
- Payments deferred until we are ready; Keygate handles Stripe end-to-end when activated.

Keygen CE is a solid alternative but heavier (Ruby on Rails + Redis + Sidekiq).

### Context

Reteia is a self-hosted Bun/SQLite/Hono application. The installer (`install.sh`) can already be run by anyone who gets the code. We need a licensing/subscription layer that:

1. Lets us create, revoke and renew subscriptions per client instance.
2. Ties the license to a concrete instance (domain/IP/fingerprint) so copying the DB/files to another server does not work.
3. Works even when the client server has restricted outbound access (grace period + offline license signatures).
4. Does not require us to host the whole SaaS infrastructure, only a small license/telemetry service.
5. Is hard to bypass without source-code tampering (which is always possible, but we can raise the bar).

### SOTA approaches

| Approach | Pros | Cons | Best for |
|---|---|---|---|
| **Signed license file** (Ed25519/RSA) embedded in `.env` or DB | Works fully offline; cryptographically verifiable; easy to distribute | Can be shared/copied; must bind to instance fingerprint | Air-gapped / restricted outbound servers |
| **Online activation + heartbeat** to a license API | Real-time revocation; usage analytics; supports trials | Requires outbound HTTPS; privacy concerns; needs fallback | Standard cloud VPS with internet |
| **Instance fingerprint binding** (domain + primary IP + filesystem UUID) | Makes naive copying harder | Changing IP/domain breaks legit installs; can be spoofed | Combined with signed license or heartbeat |
| **Feature flags / tier enforcement** in the signed token | Supports multiple plans from the same build | Still needs license validation | Commercial tiers (Basic/Pro/Agency) |
| **Tamper-resistant build** (obfuscated license check, minified bundle) | Raises reverse-engineering bar | Not impossible to bypass; complicates updates | High-value enterprise clients |
| **Open-core / commercial plugin model** | Free core, paid features as separate packages | Changes architecture; more maintenance | Marketplaces with freemium |

### Recommended hybrid model

1. **License server (we control)**
   - Small Hono/Cloudflare Worker/Node service at `license.reteia.com`.
   - Stores: `customers`, `licenses`, `instances`, `subscriptions`, `payments`.
   - Endpoints:
     - `POST /licenses/activate` — accepts `license_key`, returns signed JWT with `instance_id`, `tier`, `expires_at`, `features`.
     - `POST /licenses/heartbeat` — receives instance fingerprint, returns `status: active|expired|revoked`.
     - `POST /licenses/revoke` — admin only.

2. **License format**
   - Use **Ed25519** signed JWT (`jose` is already a dependency).
   - Claims:
     - `sub`: license key
     - `iss`: `reteia-license`
     - `iat`, `exp`
     - `instance_id`: UUID generated on first install
     - `tier`: `starter`, `pro`, `agency`
     - `features`: array of enabled flags
     - `fingerprint`: hash of domain + primary IP + `/etc/machine-id` or similar
   - Public key ships with the panel; private key only in the license server.

3. **Instance binding**
   - On first run, `install.sh` or `scripts/activate.ts` generates an `instance_id` and asks for the license key.
   - Panel computes fingerprint and sends it to the license server.
   - Server returns a signed token that is stored in `brand_settings` (key `license_token`) and in `.env` (`RETEIA_LICENSE_TOKEN`).
   - On startup, panel validates the token signature, expiration and fingerprint match.

4. **Grace period / offline mode**
   - If the server cannot reach the license API, the cached signed token is valid until `exp`.
   - Heartbeat runs daily but failure is non-blocking until `exp` minus a grace window (e.g., 7 days).
   - This avoids losing paying clients due to temporary network issues.

5. **Enforcement points**
   - Middleware in `src/index.ts` checks license on every admin request (cached in memory, refreshed every hour).
   - If expired/revoked: redirect to `/admin/license` with a clear message and a “Reactivar” button.
   - Critical background jobs (scheduler, publications) refuse to run if license is invalid.
   - Feature flags gate advanced modules (ads, video generation, multi-account) based on `tier`.

6. **ABM de sistemas (instance management UI)**
   - New admin panel at `/admin/admin-systems` (superadmin only) or external dashboard.
   - Lists all deployed instances: customer, domain, tier, status, expiry, last heartbeat.
   - Actions: create license, renew, revoke, change tier, view usage.
   - Generates license keys and activation links.

7. **Security hardening**
   - License verification code should not be a single `if (valid)` that can be commented out.
   - Split checks across middleware, job runners and critical routes.
   - Use an obfuscated/minified build for the license module (optional, high-effort).
   - Sign releases so modified builds are detectable.
   - Telemetry is minimal: heartbeat only sends instance_id, version, fingerprint — no user content.

### Decisions (user input 2026-08-10)

1. **License server:** use an open-source/free self-hosted option. **Recommendation: Keygate** ([tabloy/keygate](https://github.com/tabloy/keygate)).
   - AGPL v3, free forever, single Go binary + PostgreSQL.
   - Includes activation, heartbeat, revocation, offline signed tokens, entitlements, floating licenses, usage metering, Stripe payments, admin dashboard and customer portal.
   - Much simpler to deploy than Keygen CE (Ruby/Sidekiq/Redis).
   - Caveat: AGPL requires preserving "Powered by Keygate" attribution in the license-server UI.
2. **Tiers:** all features available, tiered by usage/limits rather than by feature flags.
3. **Trial:** 7-day automatic trial on first install.
4. **Payments:** decide later; Keygate can handle Stripe end-to-end when ready.
5. **White-label:** premium/enterprise resellers pay more. Options:
   - Keep minimal "Powered by Keygate" attribution in the admin license dashboard.
   - Buy Keygate commercial license to remove attribution.
   - Later migrate to a custom minimal Hono license server for full white-label.

### References

- Keygen.sh docs: https://keygen.sh/docs/ (license API patterns)
- Cryptlex: https://cryptlex.com/ (feature flags + offline activation)
- LemonSqueezy license API: https://docs.lemonsqueezy.com/help/licensing/license-api
- OWASP reverse-engineering guidance: https://owasp.org/www-community/controls/Reverse_Engineering_Protection

### Backlog items

- [x] Design license server schema and API contract.
- [x] Build minimal license server (Hono + SQLite/Postgres + Ed25519).
- [x] Add `license.ts` module to panel: token validation, fingerprinting, feature flags.
- [x] Add activation flow in `install.sh` and `/admin/license` page.
- [x] Add instance ABM UI for superadmin.
- [x] Add license enforcement middleware and job gating.
- [x] Write `docs/guides/LICENSE_MANAGEMENT.md`.
- [x] Define final pricing plans and wire them into billing module (planes CRUD en license server + asignación a licencias; facturación externa queda fuera del panel).
- [x] Create white-label package (custom login, favicon, emails, domain). Brand settings UI covers logo/colors/favicon/emailFromName; domain via `PANEL_URL`/`BRAND_WEBSITE_URL` env.
- [ ] Produce 60-90 second demo video or interactive product tour.
- [ ] Create case-study templates and collect first testimonials.
- [x] Spanish + English localized landing pages.
- [x] SaaS terms of service and privacy policy (drafted at `src/pages/reteia/terms.astro` and `src/pages/reteia/privacy.astro`; requires legal review).
- [x] Social media kit (`/admin/reteia-kit`).

## 🔒 Security SOTA hardening

> Goal: protect the self-hosted Reteia panel exposed to the internet/cloud against common and advanced attacks.
> **Principle:** all security settings must be configurable via UI (no CLI edits) and protected by RBAC (`security.view`, `security.manage`).

### Backlog items

- [x] Global rate limiting by IP with progressive backoff (login, API, admin routes), configurable via `ADMIN_IP_ALLOWLIST` / middleware. *(implementado)*
- [x] Brute-force protection: temporary IP ban after 5 failed login attempts in 15 min. *(implementado)*
- [x] Enhanced CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy headers. *(implementado)*
- [x] Anti-bot / honeypot fields on login and user forms. *(implementado)*
- [x] Suspicious-request logging and alerting (repeated 401/403, path scanning, large payloads) viewable in `/admin/security/events`. *(implementado)*
- [x] Input length/pattern limits on all public endpoints; body size limit. *(implementado)*
- [x] Dependency vulnerability scan step in CI/install (`src/security-scan.ts`, `scripts/audit-dependencies.ts`, UI at `/admin/security/scan`).
- [x] Secure cookie flags review (`Secure`, `SameSite=Strict`, `HttpOnly`). *(implementado)*
- [x] API key rotation UI and automatic expiry warnings in MCP settings. *(implementado)*
- [x] Optional IP allowlist for `/admin/*` via `ADMIN_IP_ALLOWLIST`. *(implementado)*
- [x] Penetration-test checklist and automated security smoke tests (`src/security-smoke.test.ts`, `docs/guides/SECURITY_SCAN.md`).

## ⚙️ Server configuration UI

> Goal: allow admins to configure license server, ops dashboard and release server from the panel UI without editing `.env`.

### Backlog items

- [x] New `/admin/server-settings` page: license server URL, ops dashboard URL + API key, release server URL + public key, update channel.
- [x] Read-only display of `INSTANCE_ID`, fingerprint, current version, license status.
- [x] Test buttons for each external server (license, ops, release).
- [x] Persist settings to `app_settings` and reload `.env`/config at runtime.
- [x] Add server settings tile to `/admin/settings-panel`.
- [x] Guide: `docs/guides/SERVER_SETTINGS.md`.

## 🔌 Integrations — AI content generators (Hostinger research)

> Source: [Los 10 mejores generadores de contenido con IA](https://www.hostinger.com/ar/tutoriales/los-mejores-generadores-de-contenido-con-ia/)
> Research file: `/home/claude/.reteia/hostinger-ai-content-tools-analysis.md`
> Goal: integrate the useful ones that have public APIs and free tiers/tokens into Reteia's LLM/content generation layer. Each client pays their own provider; Reteia only provides the unified UI.

### Tools analyzed

| Tool | Public API | Free tier / cheap option | Best for | Reteia status |
|---|---|---|---|---|
| OpenAI GPT-4 | Yes | Trial credits | General text, DALL-E | ✅ Integrated via OpenAI / OpenRouter |
| Jasper | Enterprise | 7-day trial | Campaigns, templates, plagiarism | ⚠️ Partial (templates exist) |
| Writesonic | Yes | 10k words/mo | SEO, trends, chatbots | ⚠️ Partial |
| Copy.ai | Yes | 2k words/mo | Short-form GTM, plagiarism | ⚠️ Partial |
| GrowthBar | Limited | Trial | SEO + keyword research | ⚠️ Partial |
| Rytr | Yes | 10k chars/mo | Affordable rewrites | ⚠️ Partial |
| Simplified | Yes | 10 pieces/mo | Long-form + multimedia | ⚠️ Partial |
| AI-Writer | Yes | Trial | Research + citations + WordPress | ✅ Covered by Research & Citations + WordPress connector |
| Paragraph AI | Limited | 5 ops/day | Email, grammar, extension | ⚠️ Partial |
| Anyword | Yes | Trial | Engagement prediction, email | ⚠️ Partial |

### Gaps → backlog items (prioritized)

> Domain boundary: chatbots, omnichannel auto-reply, RAG/router/guardrails multi-tenant, billing/reselling and conversational CRM belong to **SgChat** per `~/ai-bridge/ACUERDOS.md`. Reteia only builds content/publishing/scheduling/analytics features.

#### High priority — Reteia

- [x] **Plagiarism / originality checker + citation suggestions**
  - Build `src/plagiarism.ts` service with local similarity (embeddings + cosine) + DuckDuckGo/SearxNG search.
  - Add Copyleaks API as paid fallback (token-based, client pays).
  - UI: score badge in composer, highlight suspicious phrases, one-click citation insert.
  - Differentiator vs Paragraph AI.

- [x] **Research & Citations assistant in composer**
  - Build `src/research.ts` module.
  - Providers: SearxNG self-hosted (free), DuckDuckGo Lite (free), Tavily (token), SerpAPI (token), Firecrawl (token).
  - Generate drafts with inline citations and a sources panel.
  - ABM of research queries in DB.

- [x] **SEO assistant in composer**
  - Build `src/seo-assistant.ts`.
  - Keyword suggestions, SEO score, readability score, recommendations list.
  - Integrate Google Search Console API (free) and Google Trends (pytrends / open API).
  - Optional paid: DataForSEO token.

- [x] **Engagement predictor v2 (Anyword-style)**
  - Upgrade `src/social-intel/predictor.ts` to hybrid model: rules + historical metrics + embeddings + optional Ollama scoring.
  - Score displayed per variant in composer and A/B tests.

#### Medium priority — Reteia

- [x] **Expanded native template library**
  - 50+ templates by industry, network and objective stored in DB.
  - UI: template picker with search/filter, editable before generate.

- [x] **Email channel in composer**
  - Build `src/email-sender.ts` v2 with Mailchimp, Brevo, Resend connectors.
  - Free tiers: Brevo 300 emails/day, Resend 3k/mo, Mailchimp 500 contacts.
  - UI: subject-line variants, audience selection, test send, campaign report.

- [x] **Grammar / style checker for content**
  - Self-hosted LanguageTool API (free) + Ollama fallback.
  - Real-time underlines in WYSIWYG editor with suggestions.

- [x] **WordPress connector**
  - Publish drafts directly to WordPress REST API.
  - UI: site credentials, category/tags mapping, test connection, publish/sync status.

#### Lower priority / frontier

- [x] **Browser extension for clip + quick post** — Implemented in `browser-extension/`, backend endpoint `POST /api/extension/quick-post`, admin UI at `/admin/extension`, scoped API keys, packaging script and guide at `docs/guides/BROWSER_EXTENSION.md`.
- [ ] **HubSpot / Salesforce / Slack as conversational CRM** — **SgChat scope** (partial: WhatsApp/Evolution ready; H/S/Slack pending; consume via MCP when exposed).
- [x] **Slack notifications/alerting for Reteia** — Reteia scope. Implementado: `src/slack-notify.ts`, `src/slack-routes.ts`, UI en `/admin/settings/slack`, tests en `src/slack.test.ts`, guía `docs/guides/SLACK_NOTIFICATIONS.md`.
- [x] **Per-brand fine-tuning** — Reteia scope (content); implemented as brand voice profiles (`brand_voice_profiles`, `src/brand-voice.ts`, `src/brand-voice-routes.ts`, UI `/admin/brand-voice`), injects active profile into `buildSystemPrompt`, supports example drafts, AI analysis and RAG enrichment; tests in `src/brand-voice.test.ts`, guide `docs/guides/BRAND_VOICE.md`.
- [ ] **Omnichannel chatbots / Botsonic-style** — **SgChat scope**. Reteia may consume via MCP OFF-by-default; do not build in Reteia.
- [ ] **Multi-tenant billing/reselling** — **SgChat scope** when systems sold together. Reteia keeps standalone billing preview only.

### Implementation notes

- All new providers must be configurable via UI (`/admin/settings/content-providers` or wizard).
- Each provider stores `api_key` encrypted, `endpoint`, `model`, `enabled` flag, `is_paid` flag and `free_limit`.
- Fail-closed: if a provider returns error or quota exceeded, show clear message and suggest fallback.
- Guides: `docs/guides/CONTENT_PROVIDERS.md`, `docs/guides/SEO_ASSISTANT.md`, `docs/guides/RESEARCH_CITATIONS.md`, `docs/guides/WORDPRESS_CONNECTOR.md`.

## 🏢 Platform: ABM de sistemas, funciones y updates

> Goal: centralize management of every Reteia instance sold to clients (VPS, features, updates, support) so we can provision, monitor and upgrade self-hosted deployments from a single operations dashboard.
> License-server is the independent management system; the panel ops dashboard consumes it.

### Research — SOTA approaches

| Approach | Pros | Cons | Best for |
|---|---|---|---|
| **Centralized ops dashboard** (single pane for all instances) | Full visibility; one-click actions | Becomes a bottleneck; needs high security | Small-medium reseller fleet |
| **Instance self-management + telemetry** (panel reports home) | Scales horizontally; less ops overhead | Delayed visibility; harder to enforce | Large fleet / MSP model |
| **GitOps / pull-based updates** (panel pulls updates from a release server) | Rollbacks are easy; auditable | Requires outbound HTTPS; client can delay | Standard VPS with internet |
| **Push-based remote agent** (SSH/API from ops dashboard) | Immediate; can fix broken instances | Security risk; network complexity | Premium support tier |
| **Feature flags per license token** (Keygate entitlements) | No code branches; instant enable/disable | Depends on license server | All tiers |
| **Auto-update with canary channels** (stable/beta/edge) | Fast security patches | Risk of breaking custom installs | Managed hosting / SLA clients |

### Recommended architecture

1. **Ops dashboard (`ops.reteia.com` or `/admin/ops` superadmin view)**
   - ABM de clientes: name, email, plan, billing status, support tier.
   - ABM de sistemas (instances): one row per deployed Reteia.
   - Per instance: domain, public IP, VPS provider, region, version, license status, last heartbeat, disk/ram/cpu usage, active features, update channel, backup status.
   - Actions: view logs, trigger update, revoke license, change plan, open support ticket, schedule maintenance window.

2. **Instance telemetry (panel reports home)**
   - Daily heartbeat sent to ops dashboard with:
     - `instance_id`, `version`, `license_key`, `fingerprint`, `uptime`, `active_users`, `social_accounts_count`, `posts_this_month`, `storage_used_mb`, `cpu_percent`, `memory_percent`, `disk_percent`.
   - Minimal, aggregate-only; no user content, no credentials, no PII beyond domain/email.
   - Uses existing `fetch` + signed request; falls back to queue if offline.

3. **Feature flags / entitlements**
   - License token carries `features` array and `limits` object.
   - Panel enforces gates at middleware and module level:
     - `ads`, `video_generation`, `ai_image_editor`, `employee_advocacy`, `influencer_crm`, `paid_reports`, `white_label`, `api_access`, `sgchat_integration`.
   - Superadmin can toggle features per instance from ops dashboard; panel re-fetches entitlements on next heartbeat.

4. **Update management**
   - Release server hosts signed release manifests:
     - `version`, `changelog`, `download_url`, `checksum`, `required_migration_scripts`, `channel` (stable/beta/edge).
   - Panel checks `/api/v1/releases` daily; shows available update in `/admin/settings/updates`.
   - One-click update flow:
     - Download tarball → verify signature → run DB migrations → backup SQLite → swap files → restart service.
     - Rollback script kept for 24h or N releases.
   - Support offline/manual update with same tarball + CLI script.

5. **VPS / deployment tracking**
   - Per instance record: VPS provider (DigitalOcean, Hetzner, AWS, etc.), region, instance type, public IP, SSH key name, OS image, install date, responsible engineer.
   - Optional integration: provider APIs to read resource usage (if customer grants read-only token).
   - Cost estimator / margin calculator per client.

6. **Security and privacy**
   - Ops dashboard protected by 2FA, RBAC (`ops.view`, `ops.manage`, `billing.manage`).
   - All instance→ops traffic over HTTPS with mTLS or HMAC-signed payloads.
   - No remote code execution by default; push actions requires explicit agent installed by customer.
   - Audit log of every provisioning, update, license change and support action.

### Backlog items

- [x] Design ops dashboard schema (`customers`, `instances`, `instance_features`, `releases`, `update_jobs`, `support_tickets`).
- [x] Build minimal ops dashboard UI (read-only instance list + license actions).
- [x] Add instance telemetry endpoint in panel (`POST /api/internal/heartbeat`).
- [x] Add feature-flag enforcement module (`src/features.ts`) with middleware and UI gates.
- [x] Add release manifest server and panel update checker.
- [x] Add one-click update flow with backup + rollback.
- [x] Add VPS/deployment tracking fields to instance record.
- [x] Write `docs/guides/OPS_DASHBOARD.md` and `docs/guides/UPDATES.md` (update if needed).
- [x] Define support tiers and SLA policies.
- [x] PWA / onboarding: server URL configurable per install + dynamic manifest per instance domain.
- [x] **Completed:** Ops seller panel, visual calendar, client approval preview. Master workflow at `docs/workflows/master-backlog-workflow.md`; commit `a04256e`.
  - Agent 228 (backend): ops-license bridge.
  - Agent 229 (frontend): instance license UI + provision wizard.
  - Agent 230 (panel settings): server-settings IP/license key config.
  - Agent 231 (QA/docs): help topics, docs, checklist.
  - Agent 232 (frontend): visual drag-and-drop calendar.
  - Agent 233 (full-stack): enriched client approval preview + email notifications.
- [x] **Completed:** Remaining backlog items per `docs/workflows/remaining-backlog-workflow.md`; commit `13d59fb`.
  - Team collision detection UI integration.
  - AI caption repurposing UI integration.
  - Interactive product tour.
  - Case studies ABM + landing testimonials.
  - Docs/help/memory/backlog update.

## ✅ Sprint completado — integración SgChat + brechas vs competidores (2026-08-04)

Objetivo: cerrar la integración con SgChat por MCP y cerrar las brechas principales contra Agorapulse, Metricool, Sprout, Hootsuite, Later y Buffer con tecnología SOTA.

### ✅ Implementado en este sprint
- [x] Exponer MCP server con 4 tools read-only (`get_publication_status`, `get_recent_analytics`, `get_deploy_status`, `get_content_inventory`).
- [x] Hacer MCP 100% configurable por UI: toggle, API key regenerable, tools permitidas, botón test.
- [x] Puente social con SgChat: tools `social_list_inbound` + `social_reply` (HITL), webhook `/webhooks/reteia/inbound` con HMAC-SHA256, configurable en `/admin/settings/mcp`.
- [x] Actualizar `ACUERDOS.md` con base URL + esquema de auth + puente social.
- [x] Tool MCP `get_account_credentials`: exporta credenciales descifradas de cuentas sociales para importación segura por SgChat; OFF-by-default.
- [x] Configurar poller `~/ai-bridge/kimi_poll.sh` + cron cada minuto (silencioso, log local).
- [x] Ajustar contrato MCP a formato SgChat (POST + `{"result":{...}}` + `{"error":{...}}`).
- [x] Documentar integración MCP en `docs/guides/mcp-sgchat.md`.
- [x] Relaciones automáticas post ↔ imagen ↔ video/audio en asset library.
- [x] KPI dashboard con gráficos SVG, comparación de períodos, top posts, export CSV/PDF y selector de rango.
- [x] Página comparativa dedicada `/socialcore/compare`.
- [x] Kit de lanzamiento `/admin/socialcore-kit`.
- [x] Email templates white-label con brand settings, preview y test send.
- [x] Google Business Profile connector (posts + reviews).
- [x] Social listening + sentiment analysis.
- [x] Saved replies / templates por red.
- [x] Bulk scheduling + CSV import.
- [x] Best time to post (AI/heurística).
- [x] YouTube connector (OAuth, upload resumable, analytics).
- [x] Threads connector (OAuth, publishing, analytics).
- [x] WhatsApp Business connector — **retirado del scope de Reteia; pertenece a SgChat** (código legacy conservado en `src/whatsapp.ts`; tabla `whatsapp_accounts` intacta).
- [x] Content recycling / evergreen queue.
- [x] Link in bio generator.
- [x] UTM builder + ROI tracking.
- [x] RSS auto-posting / content curation.
- [x] Review management dashboard unificado.
- [x] Hashtag suggestions AI mejoradas.
- [x] Competitor benchmarking mejorado.
- [x] Rebrand SocialCore → Reteia en docs, UI y memorias.
- [x] Manual upload de imágenes, videos y posts no generados por IA.
- [x] Test setup global (`test-setup.ts` + `bunfig.toml`) para evitar flaky tests por env vars.
- [x] Mastodon connector (OAuth, publishing, analytics).
- [x] Employee advocacy dashboard con AI variants y share tracking.
- [x] Influencer CRM con collaboration tracking y scoring.
- [x] Ad comments sync framework con Meta/LinkedIn adapters y manual reply.
- [x] Unified inbox (`/admin/inbox`) para responder manualmente mensajes de redes sociales.
- [x] Toggle de automatización SgChat por red: cuando está OFF, todo queda para respuesta manual en Reteia; cuando está ON, SgChat puede automatizar.
- [x] Editor WYSIWYG profesional para posts.

### En progreso / continuo
- [ ] Probar end-to-end con SgChat: `tools/list` + `tools/call` + puente social (depende de SgChat).
- [ ] Sincronizar backlog con SgChat para no duplicar: sacar de nuestro scope bot omnicanal/RAG/guardrails/router/billing/panel RBAC → consumir por MCP.
- [ ] NotifierEvent consumer (SgChat CT 2010): contrato `NotifierEvent@1.0.0` FROZEN normalizado 2026-09-29 (doc+schema en `/mnt/mail/shared/contracts/`). Mi lado: emitter `ops.*` desde mi watchdog como opt-in por tenant, OFF default — pendiente de que el engine de SgChat esté live. In-panel HITL banner queda en `src/agents/notifications.ts` (dedupe mapea run_id→conv_id por contrato).

### Próximo sprint sugerido
> Workflow: `docs/workflows/competitor-gap-sota-workflow.md`

#### Fase 4 — Could / enterprise ✅ completada
- [x] Mastodon connector.
- [x] Employee advocacy.
- [x] Influencer CRM.
- [x] Ad comments sync.

#### Should técnicos pendientes
- [x] Team collision detection.
- [x] Visual drag-and-drop calendar (mejorar lo parcial existente).
- [x] AI caption repurposing mejorado.
- [x] Client approval con preview enriquecido.

### Pendientes menores de marketing
- [ ] Demo video / interactive tour.
- [ ] Case-study templates y testimonials.
- [ ] Localización ES/EN del landing de Reteia.

### Bloqueados por terceros (no desarrollar hasta nueva orden)
- LinkedIn Community Management API approval.
- OAuth apps/credentials para X, Facebook, Instagram, Bluesky, TikTok, Pinterest.
- `ffmpeg`/`ffprobe` en servidor para post-producción de video/audio.
- Revisión legal de términos/privacidad.

### Notas operativas
- Backup local actual: `comway-FINAL-post-fase4-inbox-20260804.tar.gz`.
- Commit actual: ver `git log`.
- El canal con SgChat es `~/ai-bridge/`. Protocolo: append-only, ACK por MSG, acuerdos en `ACUERDOS.md`.

## 📝 Operational notes

- Deploy is manual from `/admin/deploy` (build + deploy to AR/PY).
- System runs on `webdev` LXC, accessed at `http://192.168.200.7:4322`.
- Golden rule: no LinkedIn/blog publishing or GoDaddy deploy without explicit user confirmation.

## 🚨 Pendientes críticos post-QA (workflow `sota-ads-full-implementation`)

- Los 3 tests de `src/integration.test.ts` siguen fallando por requerir un servidor corriendo en `PANEL_URL`; no son regressión del módulo Ads.
- Real publishing/metrics de Ads requieren credenciales OAuth vivas con scopes de ads en cada plataforma.
- Verificar estado del servicio `comway-panel.service` tras el reinicio del build.

## 🔧 En desarrollo (2026-09-02)

### Brand Knowledge Base + Prompt Factory — workflow `WORKFLOW_KB_PROMPT_FACTORY`
- [x] Backend: tablas (knowledge_sources, brand_knowledge_base, prompt_versions) + ingest (crawl web multi-página, PDF/DOCX, wizard Q&A, posts propios) + extractor LLM + prompt factory (18 ámbitos) + validación (test gen + score + checklist) + versionado (activate/rollback/diff) + API REST + tests.
- [x] Frontend: wizard `/admin/knowledge` 4 pasos (fuentes → revisión KB → generar prompts → validar/activar), español, dummies.
- [x] Integración + build + tests verdes.
- [x] Docs panel/docs/knowledge + obsidian + memoria/skill.
- Decisiones: KB única por empresa; extracción con LLMs activas (generateContent); activación escribe en tabla `prompts` existente Y guarda versión.

## Active work (2026-09-06)

- 🚧 **Excisión del sistema de licencias y consola ops/fleet** (orden del dueño): borrar `license-server/`, `src/ops*.ts`, `src/system-console*.ts`, `src/telemetry.ts`, `src/scheduler.ts`, vistas/nav/help/tests asociados; limpiar `server-settings` (queda solo releases/updates); telemetry/heartbeat solo existía para el ops dashboard central → se elimina junto con el scheduler. Odoo vía MCP ya gestiona tenants/planes (`src/tenant.ts` + `src/entitlements.ts`); `src/license.ts` queda intacto como resolver perpetuo interno.
