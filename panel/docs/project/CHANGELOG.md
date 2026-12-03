---
title: Changelog — Reteia Unified Project Documentation
description: Documentación técnica de Reteia.
audience: internal
tags: [project, changelog, reteia, unified, documentation]
last_verified: 2026-11-12
status: draft
---
# Changelog — Reteia Unified Project Documentation

## 2026-11-12 — Cierre "Reteia 100% SOTA 2026": activación global de toggles, servicio systemd habilitado y ciclo de test completo

### Changed
- **Activación global (decisión del owner, esta instalación):** los 8 toggles SOTA prendidos vía `feature_overrides` con tenant `''`: `rag_hybrid`, `graphrag`, `evals`, `observabilidad`, `tool_intent_guard`, `reflexion`, `tot_planner`, `lora_adapters`. El default de fábrica del código sigue OFF (documentación de producto inalterada; esta instalación los tiene ON).
- **Servicio:** `reteia-panel.service` habilitado y activo en systemd.

### Fixed
- **Limpieza del override con typo `instagram_resable_video`** (fila en `feature_overrides` con la key mal escrita; el flag real es `instagram_resumable_video`). Follow-up reportado al owner: `scripts/enable-instagram-video.ts` aún escribe la key con typo si se lo corre.
- **Placeholder con georreferencia en `src/ai-writers-views.ts`** eliminado (ley CERO georreferencia); verificado: los placeholders actuales del archivo no mencionan ninguna ubicación.

### Docs
- **Guías nuevas**: `docs/guides/REFLEXION.md` (aprendizaje del revisor, flag `reflexion`) y `docs/guides/TOT_PLANNER.md` (árbol de planes, flag `tot_planner`), ambas verificadas contra el código fuente (`src/reflexion.ts`, `src/agents/goal-runner.ts`, `src/tot-planner.ts`, `src/agents/goals.ts`, `src/agentic-routes.ts`). Ninguno de los dos módulos tiene pantalla propia ni ruta en `index.ts`: las guías documentan cómo se manifiestan (critic de los goals / generación del plan de un goal, con dependencia del modo agentes autónomos).
- **`docs/guides/RAG.md` ya cubría** búsqueda híbrida (BM25 + vectorial) y Grafo de conocimiento (GraphRAG): no se creó guía duplicada.
- **Índices**: `docs/guides/INDEX.md` y `docs/INDEX.md` actualizados con las dos guías nuevas. `INDEX.en.md` queda para otro ciclo (no lista las guías SOTA recientes). `MISSING_GUIDES.md` sin cambios (no lista estas guías).

### Verification
- Suite #1 (pre-fixes): **3909 pass / 0 fail / 311 archivos**; E2E **15/17** → tras fixes **17/17** (CW-199: uploads devolvían 200 ante rechazos → 413/400 + test de regresión); regresión visual: 5 diffs clasificados **intencionales** (UI SOTA), baselines promovidos, y flake home-mobile eliminado en raíz (CW-200: tour scrolleaba la captura) → **0% en 6 shots x3 corridas**. Suite final ver resultado del ciclo (313 archivos).
- `bun scripts/validate-docs.ts` → 0 errores.
- Wizard nuevo **ia-sota** (8 módulos IA SOTA, toggle + link a guía) con paso dedicado en el wizard inicial; tests registrados (313 archivos). Fix del typo `instagram_resable_video` en `scripts/enable-instagram-video.ts`.

## 2026-11-12 (bis) — Seguridad: `bun audit` 13 → 0 y retiro de ruta pública /entrega/

### Changed
- Dependencias actualizadas: Capacitor 8.5.x → **8.6.0** (resuelve las 2 críticas GHSA-rvm3-566m-v7fv), **zod 3 → 4.6.7** (GHSA-mrhx-c7xc-m3w5), **happy-dom → 21.0.4**, **@hono/node-server → 2.1.7**.
- Overrides en `package.json` para la cadena transitiva dev-only `@capacitor/cli → rimraf`: `glob ^14.0.2`, `minimatch ^11.0.1`, `brace-expansion ^5.0.11`. CLI Capacitor verificada (`cap --version` → 8.6.0).

### Fixed
- Migración de código zod 3 → 4 en 7 archivos (`security.ts`, `auth.ts`, `entitlements.ts`, `agents/goals.ts`, `agents/triggers.ts`, `mcp/server.ts`, `mcp/tenant-actions.ts`): `errorMap` → `error`, `.error.errors` → `.error.issues` (**2 bugs reales de runtime**: la propiedad `.errors` no existe en zod 4), `z.record(k,v)` con key schema, `ZodTypeAny<any>`.
- Ruta pública `/entrega/` (entrega UTN) eliminada del nginx `reteia.comway.com.ar` — 404 verificado tras reload. Los archivos quedan en disco (`/home/claude/mailing-preview`), solo dejan de servirse.

### Verification
- `bun audit` → **No vulnerabilities found** (era: 2 críticas / 5 altas / 6 moderadas).
- `bunx tsc --noEmit` → 0 errores. Suite completa post-migración: **3927 pass / 0 fail / 313 archivos**.
- Detalle completo: entrada CW-201 en `docs/project/BACKLOG.md`.

## 2026-11-11 — Programa "Reteia 100% SOTA" (curso UTN como checklist validador): fases 1-5 cerradas, 13 piezas entregadas

Programa completo documentado en `docs/workflows/sota-course-workflow.md` y `docs/project/BACKLOG.md` (entrada 2026-11-11). Todo detrás de feature flags **OFF por default** (ley del repo: todo configurable por UI; flag OFF → aviso amable con link a Configurar → Módulos, nunca 403).

### Added
- **Fase 1 — robustez del LLM (CW-195/CW-196)**: carrusel de proveedores con cooldowns por 429/cuota y auto-recuperación (store en memoria + columna `cooldown_ms` en `llm_configs` + badge "En recuperación"); salida estructurada garantizada con `chatWithSchema` (traducción por familia: Ollama `format` / OpenAI-compatible `response_format`, validación + 1 reintento temp 0, `LlmSchemaError`); RAG híbrido BM25 + vectorial + RRF + re-ranking LLM detrás del flag `rag_hybrid`. Tests: `llm-carrusel` (7), `llm-schema` (11), `rag-hybrid` (19).
- **Fase 2 — conocimiento y calidad (CW-197/CW-198)**: GraphRAG con extracción de triples validada por schema, resolución de entidades y Local Search BFS multi-salto (tablas `graphrag_*`, flag `graphrag`, `/admin/knowledge/graph`); evals con golden set + juez LLM con rúbrica + pass^k estricto (tablas `evals_*`, flag `evals`, `/admin/evals`, corrida en segundo plano). Tests: `graphrag` (11), `evals` (16).
- **Fase 3 — planificación y memoria**: ToT con poda heurística en el planner del supervisor (`src/tot-planner.ts`, flag `tot_planner`, fail-safe al planner actual); CAG con prefijo estable de marca + `keep_alive` de Ollama (config de proveedor, `src/llm.ts`); Reflexion con búfer episódico de lecciones por tenant en `app_settings` (flag `reflexion`, integrado en el critic de `goal-runner.ts`). Tests: `tot-planner` (19), `llm-cag`, `reflexion` (15).
- **Fase 4 — operación y endurecimiento**: observabilidad OTel gen_ai sin dependencias externas (spans chat/execute_tool/invoke_agent vía AsyncLocalStorage, export JSONL a `logs/otel-traces.jsonl` con rotación >20MB, flag `observabilidad`, UI solo-lectura `/admin/observability` con costo por tenant y latencia p50/p95); skills con anatomía formal (`src/skills-loader.ts`: frontmatter name/description/version + progressive disclosure sobre los `SKILL*.md` de `docs/project/`); MCP Streamable HTTP spec 2025-06-18/2025-11-25 (CW-200, `/mcp/streamable`, stateless, guard Host anti DNS-rebinding fail-closed con `MCP_ALLOWED_HOSTS`, mismo pipeline de guards que el transporte legacy, `MCP_STREAMABLE_ENABLED`); guard de herramientas por intención estilo AgentDojo (`src/tool-intent-guard.ts`, flag `tool_intent_guard`, mapa cerrado least-privilege ampliable por admin vía `tool_intent_map`, dispatch en orchestrator-v2 con auditoría `agent_audit_log`, denegación fail-closed `tool_intent_denied:<tool>`). Tests: `otel` (10), `skills-loader` (11), `mcp/streamable-http` (22), `tool-intent-guard` (19).
- **Fase 5 — ajuste fino por tenant**: pipeline QLoRA desde aprobaciones (`src/lora-pipeline.ts`: pares DPO desde `drafts`, `exportApprovalDataset` → JSONL, `trainingScript` Unsloth 4-bit + DPO → GGUF, validación 10MB-2GB, registro en `app_settings`; flag `lora_adapters`, UI `/admin/settings/llm-adapters`); el panel no entrena en servidor: exporta datos + script y el entrenamiento corre en Colab/GPU propia; wiring al orquestador = TODO fase 6 explícito. Tests: `lora-pipeline` (19).
- **CW-199 — links de documentación oficial**: lista central `OFFICIAL_DOC_LINKS` (34 integraciones, URLs oficiales verificadas) + topic de ayuda consolidado `enlaces-oficiales` + campo `HelpTopic.links`; link "Documentación oficial" junto a cada campo de credencial en pantallas de configuración.
- **Ayuda 1:1**: topics nuevos `graphrag`, `evals`, `tot-planner`, `reflexion`, `observabilidad`, `tool-intent_guard`, `lora-adapters`; guías nuevas `docs/guides/EVALUACIONES.md`, `docs/guides/OBSERVABILIDAD.md`, `docs/guides/PERMISOS_INTENCION.md`; `docs/guides/RAG.md` actualizada (búsqueda híbrida + Grafo de conocimiento); `docs/guides/mcp-sgchat.md` §12 (Streamable HTTP) y §13 (OAuth 2.1 en roadmap); `docs/guides/LORA_ADAPTERS.md` (en creación por agente paralelo); índices `docs/INDEX.md` y `docs/guides/INDEX.md` actualizados.

### Decisions
- **OAuth 2.1 fuera de scope en el MCP, por diseño** (decisión firme del owner, orden "no dejes nada pendiente"): el servidor MCP es local server-to-server multi-tenant con auth propia (API key por tenant) y autorización ya resuelta de forma determinista y fail-closed con la allowlist por tenant (`MCP_TENANT_ID`); OAuth 2.1 (authorization server, discovery, PKCE, rotación de tokens, consent por scope) sumaría superficie de ataque y operación sin mejorar el aislamiento. Registrado en `docs/project/BACKLOG.md`; roadmap: solo si el MCP se expone a clientes de terceros por internet.
- Redteam AgentDojo cerrado: casos adversariales del intent-guard + suite de regresión `redteam2-agentic-orchestrator-bypass` (bypasses B1/B4/B7 bloqueados) en verde.

### Verification
- `src/test-state.test.ts` actualizado por el lead: **310 archivos de test** (control 11/11/2026, +13 del programa SOTA).
- Verificaciones por pieza registradas en `docs/project/BACKLOG.md` (entrada 2026-11-11): `bunx tsc --noEmit` 0 errores en cada fase y tests nuevos + relacionados en verde (detalle por CW-195/196/197/198, fases 3/4/5 y CW-199/200 en el backlog).
- `bun scripts/validate-docs.ts` → 0 errores (cierre documental 1:1 de esta entrada).

## 2026-09-27 — CW-138 (H1–H7): home agéntico — portada con asistente, brief matinal y chat embebido

### Added
- **Módulo `home_agentico` (opt-in, default OFF)** en la portada `/admin/home`: hero con saludo y fecha local del tenant, **tarjetas de estado** por módulo activo (dashboard/calendario/inbox social/leads CRM), **brief proactivo del día** (determinístico, sin LLM; `home_brief_enabled` OFF y `home_brief_hour` default 8 por setting) y **chat embebido** que ejecuta un catálogo cerrado de herramientas (`resumen_hoy`, `estado_cuentas_redes`, `proximas_publicaciones`, `inbox_pendientes`, `leads_nuevos`, `crear_borrador`) con el runtime agentico V2. Wizard de activación de 5 pasos (`/admin/wizard/home-agentico`, también opt-in del Configuración general first-run). Fail-closed: flag OFF → la página responde 200 con CTA al wizard y el POST del chat responde 404.
- **Guardrails del home**: allowlist cerrada sin toggles (deny core: el asistente no alcanza servicios, credenciales ni settings de otros módulos); writes solo como propuesta HITL (`crear_borrador` propone en la bandeja `/admin/agentic/approvals` y no escribe en ninguna tabla, ni siquiera con `approvedBy` desde la corrida); sanitizer recursivo que elimina claves `token/secret/password/api_key/credential` de todo resultado; presupuestos 8 herramientas por corrida (`home_agentic_max_tools_per_run`) y 20 corridas por hora por tenant (`home_agentic_max_runs_per_hour`, 429 real antes de abrir el stream); rate limit del chat por tenant; aislamiento por empresa inalterado (lecturas con scope del tenant, CW-94/CW-131.1).
- **Tests**: `src/agents/home-tools.test.ts`, `home-chat.test.ts`, `home-brief.test.ts`, `home-view.test.ts`, `src/wizards/home-agentico.test.ts` (H1–H5); gauntlet cross-tenant `src/agents/home-isolation.test.ts` (H6.1: L1 aislamiento de lecturas, L2 propuestas ajenas no aplicables, L3 sanitizer, L4 deny core, L5 rate limit por tenant); e2e `e2e/home.e2e.ts` (H6.2, 4 casos con LLM mockeado: fail-closed, métricas reales, propuesta HITL, propuesta aprobada y draft creado); baselines visuales `home-desktop.png`/`home-mobile.png` (H6.3, captura autenticada con flag ON).
- **Docs**: guía completa `docs/guides/HOME_AGENTICO.md` (qué puede y no puede el asistente, límites, seguridad en criollo, FAQ; corrige el draft que hablaba de "límite por minuto" — el límite real es de corridas por hora); registro en `docs/INDEX.md`.

### Fixed (bugs encontrados por el e2e H6.2 — el e2e hizo su trabajo)
- **CSP nonce en `GET /admin/home`** (`src/agents/home-routes.ts`): el layout inyecta inline scripts con nonce y la ruta servía el HTML crudo sin inyectarlo → los scripts del chat morían por CSP en producción. Ahora se inyecta el nonce por request (mismo patrón que `index.ts`).
- **CSRF en el chat del home** (`src/agents/home-view.ts`): el fetch del chat no mandaba token CSRF → todo mensaje hubiera respondido 403. El JS ahora lee la cookie `csrf_token` y envía header `x-csrf-token`.
- **Shape de `readReplyText`** (`src/agents/home-routes.ts`): el blackboard guarda el `V2NodeResult.value` desenvuelto; el parser esperaba el shape envuelto viejo y leía `text` vacío → respuestas en blanco. Ahora parsea `{ text }` directo de la fila reply.
- **Determinismo del harness visual** (`scripts/visual-regression.ts`): las shots autenticadas van en un contexto Playwright propio con sesión (con cookie, las rutas públicas cambian: `/admin` redirige al panel); el hero (fecha/hora del día) y el banner de cookies (fetch async) se ocultan porque no son reproducibles entre corridas; al fallar una comparación se guarda `.actual-<name>.png` para inspección.

### Verification
- `src/agents/home-isolation.test.ts` 8/8 (50 expects); `bunx tsc --noEmit` 0 errores; suite completa y e2e en la entrada del orchestrador (CW-138 H8); `bun run test:visual` 0% en las 6 shots (4 corridas seguidas); conteo de archivos de test 201→202 en `src/test-state.test.ts`.

## 2026-09-26 — Skill de test SOTA v3: multi-agente cowork, marca hash obligatoria, E2E-first + fix CW-95 H2

### Changed
- **Skill de testing reescrito** (`comway-panel-test`): arquitectura multi-agente real (ORCHESTRATOR despacha TESTERs por ámbito en paralelo cuando son independientes; FIXER reactivo que corre al instante por cada fail, no al final del ciclo; LEARNER cierra con métricas), marca hash **obligatoria** para no testear dos veces lo mismo (`bun run test:marked` corre solo sectores STALE; cambio de código → cambia el hash → re-test), **E2E-first** (tests unitarios solo para lógica pura inaccesible por HTTP), protocolo de **bloqueo externo** (nunca frenar el ciclo: marcar en `/home/claude/PENDING_TEST_BLOCKERS.md`, continuar, re-tomar al corregirse) y ley de **hermeticidad** (todo test E2E de lógica interna determinístico; todo fetch a red externa con timeout). Publicado en `/home/claude/SKILL-comway-panel-test-SOTA.md` para las otras LXC (Veneia/Odoo) e instalado en las 3 copias.
- **Fix CW-95 H2 (timeout intermitente en `POST /admin/generate`)**: `src/embeddings.ts` hacía fetch a Ollama sin timeout; cuando el LXC de Ollama tarda/blackholea, `searchSiteContext → generateEmbedding` colgaba la ruta entera. Ahora `embedWithOllama` y `embedWithOpenAiCompatible` llevan `AbortSignal.timeout(3000)` (fail → siguiente provider / keyword-hash fallback). El test `src/admin-generate-prompt.test.ts` se hizo hermético: apunta el endpoint Ollama a `127.0.0.1:9` (ECONNREFUSED instantáneo, camino fail-open determinístico) y lo restaura en afterAll. Verificado 5/5 corridas verdes (123–307ms).

### Verification
- `bunx tsc --noEmit` → 0 errores (7 errores de drift de la entrada anterior corregidos: firma `encryptSecretSafe`, narrowing `'error' in result` en template-routes ×2, mock de user con `email` en auth.test).
- Suite completa `bun run test`: **2388 pass / 1 fail** en 195 archivos — el único fail es `Apply and rollback` (flaky preexistente permitido, pasa solo). El segundo fail de la corrida anterior (CW-95 H2) quedó eliminado por el fix de arriba.
- E2E (`scripts/e2e-test.ts`): 13/13 casos + concurrencia (20 borradores en 40ms) + load (100/100 en 3 endpoints) PASS; `/health` tras restart → `{"status":"ok","db":true,"llm":true,"image":true}`; security headers completos; `bun audit` 8 findings documentados (7 moderate + 1 low, requieren decisión del owner).
- `bun run test:state` → mecanismo de marcas verificado: 20 sectores STALE detectados por drift, cambio core (`src/index.ts`) marca TODOS.

## 2026-09-26 — "Todos haz": los 6 settings huérfanos ahora tienen consumidor real

### Changed (los 6 pendientes de la auditoría "que nada quede solo en pantalla")
- Owner: "controlá al 100% que todas las configuraciones y opciones que tenemos se pasen y no queden solo en la pantalla… hazlos todos".
- **1. `slack_webhook_url` encriptado al escribir**: nuevo `encryptSecretSafe()` en `src/crypto.ts` (passthrough si ya es `enc:`, try/catch si falta `PANEL_ENCRYPTION_KEY`). Lo usan el wizard general (`applyWizardSave`, case 'general') y `/admin/app-settings/save` en `src/index.ts`. El lector (`src/config.ts`) ya desencripta con fallback al valor en claro. Nota cosmética aceptada: la pantalla de app-settings muestra el blob `enc:...` una vez guardado (el passthrough de `isEncrypted` evita doble-encriptado; no rompe nada).
- **2. `panel_language` → consumidor real**: `src/time-context.ts` ahora tiene `PANEL_LOCALES` (`es→es-AR`, `en→en-US`, `pt→pt-BR`) y `getTenantLocale()` (fallback es-AR); `buildTimeContext()` usa ese locale en el `Intl.DateTimeFormat` (antes hardcodeado 'es-AR') e instruye al LLM a responder en ese idioma.
- **3. `notification_email_to/from` → envío real**: `src/notifier.ts` exporta `resolveNotificationRecipients(subscribed, emailTo)` (unión sin duplicar, trim, fallback) y `sendConfiguredEmails` ya no hace early-return sin suscriptores: recipients = suscriptores + `notification_email_to`, y pasa `fromAddress: notifications.emailFrom` a `sendEmail`.
- **4. Wizard admin persiste username/email/2FA**: interface `User` gana `email` (migración inline con guardia `duplicate column` en `src/db.ts` y columna en `scripts/migrate.ts`); nuevo `updateUserProfile()` en `src/auth.ts` (valida unicidad de username); `isTwofaEnforced()` en `src/twofa.ts` lee app setting `admin_2fa_required` cuando no hay env `AUTH_2FA_ENFORCE`; `applyWizardSave` (ahora exportado) persiste los tres campos del wizard.
- **5. `is_default` afecta el ruteo del router**: `mapLlmConfigToRouterProvider` le resta 0.5 a la prioridad del proveedor default (desempate solamente; BYOK/configId explícito con priority -1 siguen ganando).
- **6. `cost_cap_usd` con acumulador mensual en DB**: nueva tabla `llm_cost_usage(provider, month, cost_usd, updated_at, PRIMARY KEY(provider,month))` en `src/db.ts` y `scripts/migrate.ts` (mismo bloque CW-84 que `llm_provider_usage`); funciones `recordLlmCost()` / `getMonthlyLlmCost()`; en `routeAndGenerate` el chequeo del cap ahora suma el gasto del mes (`getMonthlyLlmCost`) y en el éxito registra `estimateCost()` del provider usado. Antes el cap solo aplicaba intra-request y se reiniciaba en cada llamada.

### Verification
- Nuevos tests: `src/crypto-safe.test.ts` 2/2, `src/time-context.test.ts` 11/11 (3 nuevos de locale), `src/notifier-recipients.test.ts` 4/4, `src/wizard-general-save.test.ts` 3/3, `src/llm-router-default.test.ts` 4/4. Todos registrados en el sector map (`scripts/test-sectors.ts`: 3 en `core`, 1 en `llm`; conteo de archivos 191→195 en `src/test-state.test.ts`).
- Batch de tests afectados: 102/102 (crypto-safe, time-context, notifier-recipients, wizard-general-save, llm-router-default, llm-router, llm-guardrails-prompt, auth, twofa, slack, byok).
- Suite completa (`bun run test`): **2387 pass / 2 fail** en 195 archivos — un fail es `Apply and rollback` (flaky preexistente permitido, pasa solo) y el otro era el sector map, arreglado arriba (`src/test-state.test.ts` ahora 12/12 en corrida aislada).
- `bun build src/index.ts --target=bun` OK.
- Servicio `comway-panel.service` reiniciado; migración `users.email` transparente (guardia `duplicate column`); `/health` → `{"status":"ok","db":true,"llm":true,"image":true}`.
- Cierre de la deuda: los 6 ítems listados como "Known issues" en la entrada del 2026-09-25 quedan resueltos por esta entrada (los que no se tocaron: `analyzeImageForEditing` hardcodeado 0.3/800 y `privacy_mode` inalcanzable vía UI siguen documentados allí como decisión/pendiente separado).

## 2026-09-25 — Auditoría "que nada quede solo en pantalla": guardrails, calidad y config de LLM cableadas de verdad

### Changed (seguridad primero)
- Owner: "controlá al 100% que todas las configuraciones y opciones de la UI se pasen a las llamadas reales y no queden solo en la pantalla… lo que me asustó son los guardrails".
- **Frases prohibidas (`phrases_to_avoid`) ahora llegan al LLM**: antes solo alimentaban el scanner post-generación; el LLM nunca las veía. Nuevo `buildPhrasesToAvoidBlock()` en `src/llm.ts` inyectado en `buildSystemPrompt()` (cubierto por el router) y —lo clave— en `appendGuardrailsToSystem()` exportada, que envuelve los system prompts custom de planner, draft-improver, goal-runner, etc. Idempotente (no duplica bloques).
- **Quality options del prompt por defecto pasan al LLM**: `/admin/generate` (`src/index.ts`) y las rutas de plantillas (`src/template-routes.ts`, vía nuevo `guardedTemplateGeneration()`) ahora arman el system con `buildSystemPromptWithQuality()` (master + dominio + brand voice + quality + frases prohibidas + contexto temporal). Las plantillas además corrían el texto renderizado por `checkPrompt` (guardrails pre-generación) — antes no.
- **Temperatura y max_tokens de `llm_configs` llegan al router**: `mapLlmConfigToRouterProvider` ahora propaga `cfg.temperature`/`cfg.max_tokens`; la resolución por proveedor es `request ?? provider config ?? default` (antes el config por UI se ignoraba en el ruteo). Menor: `retries=0` ya no se anula (`??` + `Math.max(1, …)`).
- **Wizard de marca escribía en el vacío**: `applyWizardSave` ('general' y 'brand') guardaba en `app_settings` con keys `brand_*` que ningún consumidor lee — la identidad nunca se aplicaba. Ahora escribe en `brand_settings` vía `setBrandSetting()` + `invalidateBrandCache()` (mismo handler que `/admin/brand`).

### Changed (robustez)
- **Flaky CW-95 H2 (`admin-generate-prompt.test.ts`)**: el request se colgaba en `getEmbedding()` cuando Ollama tardaba (modelo frío/red lenta; se observaron corridas de 4s y colgues >5s). `src/llm-cache.ts`: `AbortSignal.timeout(4000)` fail-open — si no responde, se genera sin cáche (política ya documentada del slice). El test pasó 6/6 corridas seguidas post-fix (antes ~50% fallo).

### Known issues / decisión del owner (documentados, no inventados)
- `panel_language` sin consumidor; `notification_email_to/from` sin envío real; `slack_webhook_url` se guarda sin encriptar y `slack_enabled` default OFF; `admin_username`/`admin_email`/`enable_2fa` del wizard no persisten; `is_default` no afecta el ruteo (solo `sort_order`); `cost_cap_usd` aplica solo intra-request; `analyzeImageForEditing` hardcodea 0.3/800; `privacy_mode` inalcanzable vía UI.
- Comportamiento cambiado a propósito: sin config ni request, prompts cortos usan el default del router (antes 400 tokens fijos).

### Verification
- Nuevo `src/llm-guardrails-prompt.test.ts`: 9/9 (frases en system, idempotencia, custom systems, checkPrompt en plantillas, temperatura/max_tokens efectivos, request explícito gana).
- `admin-generate-prompt.test.ts` 6/6 corridas; `wizards.test.ts` 16/16; `llm-cache.test.ts` 20/20; `byok.test.ts`+`time-context.test.ts` 43/43.
- Suite completa (`bun run test`): **2372 pass / 1 fail** en 191 archivos — el único fail es `Apply and rollback` (flaky preexistente, pasa solo). Sector map, CW-95 H2, guardrails y wizards todos verdes.
- Servicio `comway-panel.service` reiniciado; `/health` → `{"status":"ok","db":true,"llm":true,"image":true}`.

## 2026-09-25 — Contexto temporal del tenant inyectado en todos los LLM (fecha + hora + zona horaria)

### Changed
- Owner feedback: los mensajes perdían coherencia temporal (Veneia lo detectó con Ollama): los LLM no saben la fecha/hora actual y desfasan fechas relativas ("hoy", "mañana") y planificación de publicaciones.
- Nuevo módulo `panel/src/time-context.ts`: `buildTimeContext()` arma el bloque `--- CONTEXTO TEMPORAL DEL TENANT ---` con fecha y hora formateadas (24 h, `Intl.DateTimeFormat` es-AR) + **zona horaria explícita** + instrucciones de uso ("ahora" de referencia, fechas relativas, no confundir con fechas del contexto). Zona horaria = setting `panel_timezone` del wizard general del tenant (fallback UTC ante ausencia o valor inválido). `withTimeContext(system, prompt)` lo adjunta de forma **idempotente** (marcador anti-duplicado) y, si no hay system, lo envía como system completo; el user prompt nunca se modifica.
- Inyección aplicada a **todos** los paths de llamada a LLM, no solo Ollama:
  - `src/llm.ts` → `buildSystemPrompt()` (cubre router, visión y cualquier ruta que use el builder) + red de seguridad idempotente en `generateWithOllama()` y `generateWithOpenAiCompatible()` (por si entra un system custom que no pasó por el builder).
  - `src/byok.ts` → `callByokProvider()` al inicio: cubre las tres familias BYOK (anthropic, gemini, openai/openrouter/custom/ollama).
- Fuera de alcance intencional: los guards de seguridad (`guardrails.ts`, verdictos safe/unsafe con max_tokens=10) y el warmup — no generan contenido, un bloque temporal podría interferir con el parseo del veredicto.

### Verification
- `bun test src/time-context.test.ts`: 8/8 (bloque con zona explícita, fallback UTC, lectura desde `app_settings`, append/idempotencia, prompt intacto, zona inválida nunca lanza).
- `bun test src/byok.test.ts`: 31/31 sin cambios (la inyección no rompe el contrato BYOK).
- `bun build src/llm.ts` OK.
- Servicio `comway-panel.service` reiniciado (systemd --user); `/health` → `{"status":"ok","db":true,"llm":true,"image":true}`.

## 2026-09-25 — Temperatura efectiva realmente enviada en BYOK

### Changed
- Owner question: "¿la temperatura configurada por UI se manda a cada LLM?". Auditoría del path completo:
  - Proveedores del sistema (`llm_configs.temperature`, editable por UI en `/admin/config`): **ya se mandaba** — `resolveTemperature()` (llm.ts) = `request.temperature ?? cfg.temperature ?? fallback` y el body de Ollama/OpenAI-compatible la incluye siempre.
  - BYOK (override por tenant): **se perdía** — `executeByokGeneration()` recibía `temperature` en su firma pero no la pasaba a `callByokProvider()`, y éste no la incluía en el body de ninguna de las tres familias.
- Fix en `src/byok.ts`: `callByokProvider()` acepta `temperature?: number` y la incluye en el body de anthropic (`temperature`), gemini (`generationConfig.temperature`) y openai-compatible (`temperature`), solo cuando es un número finito (si no viene, el proveedor usa su default — así el ping de prueba de conexión no cambia de comportamiento). `executeByokGeneration()` ahora la propaga. La temperatura efectiva que llega es la resuelta por el router (`request.temperature ?? 0.7` para el override BYOK, que no tiene campo propio en el wizard).
- El wizard BYOK no crece: no hay campo de temperatura propio (decisión mantenida), hereda la efectiva del router.

### Verification
- Nuevos tests en `src/byok.test.ts`: temperatura en body openai-compatible, ausente cuando no se configura, presente en anthropic y gemini (`generationConfig`), y propagada desde `executeByokGeneration`. 43/43 entre `byok.test.ts` + `time-context.test.ts`.
- Suite completa del panel: `bun run test` (ver resultado abajo si aplica).

## 2026-09-23 — Logo blanco de Reteia (paridad con Veneia)

### Changed
- Owner feedback: los logos de Reteia en las páginas se veían a color. Mismo procedimiento que con Veneia: se generó `public/reteia/logo-white.png` desde el color (`logo.png`): glifo en blanco puro, fondo transparente, recorte al bbox y pad cuadrado 1024×1024. Reemplaza la versión anterior (1408×768, alpha máx 249 → se veía grisáceo sobre fondo oscuro) que solo existía en el servidor (drift repo/servidor, ahora resuelto).
- `src/components/productos/ResumenReteia.astro`: el hero usa `logo-white.png` (antes `logo-darkbg.png`, que traía el degradé de color y un rectángulo oscuro horneado).
- `src/layouts/ReteiaLayout.astro` / `ReteiaLayoutEn.astro`: nav/footer/drawer de las landings usan `logo-white.png` (antes `logo.png` a color) → paridad 1:1 con Veneia, que usa su logo blanco en el nav. Atributos width/height ajustados a ratio 1:1 (40×40, 36×36, 44×44) para evitar CLS.
- `src/pages/reteia.astro` / `reteia/en.astro`: watermarks de fondo ya usaban `logo-white.png`; se ajustaron sus attrs de aspecto (500×500, 300×300) al nuevo ratio cuadrado.

### Verification
- Build: 165 páginas OK; `logo-white.png` (1024×1024, RGBA 0-255) incluido en `dist-final-*`.
- Playwright (preview :8899): hero del resumen y nav de la landing muestran la R blanca nítida sobre fondo oscuro, sin rectángulo embebido.

## 2026-09-23 — Páginas resumen embebidas /productos/{reteia,veneia} (las solapas ya no te sacan de comway.com.ar)

### Changed
- Owner feedback: las solapas Veneia/Reteia llevaban al landing completo del producto y "te sacaban de la página de Comway". Nueva solución: **páginas resumen embebidas** en el sitio corporativo, con header/footer de Comway, y un único CTA "¿Querés saber más? Visitá el sitio de \<producto\>" que recién ahí lleva al landing completo.
- Nuevas páginas: `src/pages/ar/productos/{reteia,veneia}.astro` y `src/pages/py/productos/{reteia,veneia}.astro` → rutas `/productos/reteia/` y `/productos/veneia/` en ambos dominios. Componentes: `src/components/productos/ResumenReteia.astro` y `ResumenVeneia.astro` (copy ES/EN vía prop `lang`; es por defecto).
- Contenido: hero con logo del producto + CTA al sitio completo y "Pedir una demo" (→ /contacto), 6 tarjetas de funcionalidades, franja de proveedores de IA (Reteia) / canales omnicanal (Veneia), tarjeta cross-sell al producto hermano (→ `/productos/*` del otro), CTA final al landing completo.
- `src/components/Header.astro`: solapas Veneia/Reteia apuntan a `/productos/veneia` y `/productos/reteia` (drawer + desktop).
- Layouts de landings (`ReteiaLayout`, `ReteiaLayoutEn`, `VeneiaLayout`, `VeneiaLayoutEn`): la solapa cruzada del producto hermano también apunta a `/productos/*` (mismo criterio: el resumen embebido primero, el sitio completo solo desde el CTA).
- Revisión en profundidad (mismo día): `ProductsSection.astro` (tarjetas de producto en el home) y `CountryFooter.astro` (columna de links) también apuntaban directo a `/reteia` y `/veneia` → corregidos a `/productos/*`. Los links legales del footer (`/reteia/terms`, `/reteia/privacy`) quedan intactos, al igual que los CTAs del resumen hacia el landing completo (intencional) y los logos/switcher internos de las landings.
- Fix de idioma: `/productos/reteia` y `/productos/veneia` son ES-only y no tienen variantes bajo `/ar/en/` → agregadas a `ES_ONLY_PATHS` en `src/i18n/utils.ts`; el switcher de idioma ahora manda al home del idioma destino en vez de generar `/ar/en/productos/*` (404).

### Verification
- Build: 165 páginas OK; `restructure-urls.py` genera `dist-final-ar/productos/` y `dist-final-py/productos/`.
- Playwright (preview :8899): ambas páginas 200; capturas full-page verificadas (hero + features + cross-sell + CTA final + footer corporativo intacto).

## 2026-09-23 — Solapas de productos en la navegación (Veneia + Reteia)

### Changed
- `src/components/Header.astro`: solapas **Veneia** (`/veneia`) y **Reteia** (`/reteia`) agregadas al nav principal entre "IA" y "Nosotros", en desktop y drawer mobile. Cualquiera que entra a comway.com.ar ve ambos productos en el menú.
- `src/layouts/VeneiaLayout.astro` / `VeneiaLayoutEn.astro`: última solapa del nav de la landing Veneia = **"Reteia"** → `/reteia` (EN: `/reteia/en`).
- `src/layouts/ReteiaLayout.astro` / `ReteiaLayoutEn.astro`: última solapa del nav de la landing Reteia = **"Veneia"** → `/veneia` (EN: `/veneia/en`).
- Decisión de diseño: las landings NO llevan el nav corporativo completo (rompería la twin-parity y su navegación por secciones); cada una conserva su nav propio + la solapa del producto hermano.

### Verification
- Build: 161 páginas OK; `scripts/restructure-urls.py` OK; deploy GoDaddy completo (AR+PY).
- Verificado en producción con capturas: home muestra "…IA Veneia Reteia Nosotros Contacto" y la landing Veneia muestra "…Integración FAQ Reteia".

## 2026-09-23 — Rebrand SgChat → Veneia en la landing de comway-FINAL

### Changed
- Landing comercial movida de `/sgchat/` a **`/veneia/`**: `src/pages/sgchat/*` → `src/pages/veneia/*` (index, en, privacy, terms), `SgchatLayout.astro` → `VeneiaLayout.astro` (y `SgchatLayoutEn` → `VeneiaLayoutEn`). Copy ES+EN con display brand **Veneia** (badge "VENEIA · UN PRODUCTO DE COMWAY", sección cruzada "Publicás con Reteia, tu asistente responde con Veneia").
- Branding: logo `/veneia/logo-white.png` en header (desktop + drawer), footer y tarjeta de `ProductsSection.astro` (tag "IA omnicanal"); favicon set propio en `/veneia/favicon/`. Assets servidos desde `public/veneia/` (canonical: `/mnt/mail/shared/reteia-delivery/veneia-brand/`, brief oficial de CT 2010). Eliminados los PNG de capturas de panel huérfanos de `public/sgchat/`.
- Redirects meta-refresh en `astro.config.mjs`: `/sgchat` → `/veneia`, `/sgchat/en` → `/veneia/en`, `/sgchat/privacy` → `/veneia/privacy`, `/sgchat/terms` → `/veneia/terms`. `scripts/restructure-urls.py` copia `veneia` y mantiene `sgchat` en SHARED (las páginas-redirect deben deployarse).
- Cross-links actualizados: `reteia/index.astro`, `reteia/en.astro` (sección integración + `id="veneia"`), `reteia/privacy.astro`, `reteia/terms.astro`, `ProductsSection.astro`, `CountryFooter.astro`.
- Docs: `panel/docs/websites/SGCHAT_LANDING.md` renombrado a `VENEIA_LANDING.md` y reescrito (marca, rutas, redirects, assets, criterio rebrand); sección "Renames / aliases" de `panel/MEMORY.md` actualizada.

### Not touched (congelado por contrato)
- Codename interno `sgchat`: env vars, loggers, servicios, lead key `x_ext_lead_ref=sgchat:<contact_id>`, contratos MCP/bridge y todo el backend del panel (`panel/src`). Dominio `panel.sgchat.app` intacto.

### Verification
- `bun run build`: 161 páginas, 0 errores; `dist/sgchat/index.html` verificado como meta-refresh a `/veneia` con canonical.
- Playwright (preview :8899): `/veneia/`, `/veneia/en/`, `/veneia/terms/` OK; `/sgchat/` redirige a `/veneia/`; captura full-page verificada (logo "V" + Veneia en header).

### Follow-up (mismo día) — `/sgchat/` eliminado de producción
- Owner ordenó eliminar `/sgchat/`: redirects quitados de `astro.config.mjs`, `sgchat` fuera de `SHARED` en `scripts/restructure-urls.py` (los próximos builds/deploys no lo recrean), rebuild limpio y `rm -rf` remoto de `public_html/sgchat`. Verificado: `https://comway.com.ar/sgchat/` → **404**, `/veneia/` → 200. Los docs (`VENEIA_LANDING.md`) actualizados para reflejar que no hay redirects.

## 2026-09-17 — CW-124 Instagram: Login de Instagram (Instagram API with Instagram Login) como flujo alternativo

### Added
- `src/instagram.ts`: toggle DEFAULT_OFF `isInstagramLoginEnabled()` (`instagram_login`); `getInstagramLoginAuthUrl(state)` (URL de `instagram.com/oauth/authorize` con scopes `instagram_business_*`); `exchangeInstagramLoginCode(code)` (POST form a `api.instagram.com/oauth/access_token` → token corto ~1 h + `user_id`); `exchangeInstagramLoginLongLivedToken(accessToken)` (GET `graph.instagram.com/access_token` con `ig_exchange_token` → token ~60 días); `detectInstagramAuthFlow(account)` (lee `auth_flow` de la cuenta: `instagram_login` vs `facebook_login`, con hint de migración a Instagram Login para cuentas del flujo clásico). Las tres de red gatean con error "Activalo desde Módulos" cuando el toggle está OFF.

### Changed
- `src/config.ts` (sección `instagramLogin`: `INSTAGRAM_LOGIN_APP_ID`/`INSTAGRAM_LOGIN_APP_SECRET`/`INSTAGRAM_LOGIN_REDIRECT_URI`/`INSTAGRAM_LOGIN_SCOPE`, default `/admin/instagram/login-callback`), `src/features.ts` (+`instagram_login` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Login de Instagram (Instagram API con Instagram Login)"), `src/instagram.test.ts` (+8 tests CW-124: toggle OFF/ON, auth URL OFF, auth URL ON con authorize/client_id/redirect/response_type/state/scopes, auth URL sin appId, exchange OFF sin fetch, exchange ON con POST form (grant_type/code/secret) + user_id, long-lived ON con `ig_exchange_token`, detectInstagramAuthFlow login/facebook/legacy), `src/wizards/instagram.ts` (paso CW-124 opt-in con redirect URI y doc oficial), `docs/guides/INSTAGRAM_SETUP.md` (sección "Login de Instagram (CW-124)" con env vars, tokens corto/larga duración y convivencia de flujos; +2 filas troubleshooting: activar desde Módulos y credenciales no configuradas; `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas (el callback reutiliza la infraestructura del conector).

### Verification
- `bun test src/instagram.test.ts`: 18 pass / 0 fail (10 baseline + 8 CW-124). `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-123 Pinterest: catálogos de productos (Shopping) como lectura opt-in

### Added
- `src/pinterest.ts`: toggle DEFAULT_OFF `isPinterestCatalogsEnabled()` (`pinterest_catalogs`); `getPinterestCatalogFeeds(account)` → GET `/v5/catalogs/feeds` (parsea `items[]` → `{id, name, format, status, defaultCountry, defaultCurrency, defaultLanguage}`); `getPinterestCatalogFeedStatus(account, feedId)` → GET `/v5/catalogs/feeds/{id}/status` (estado del último procesamiento: `status`/`lastFetchTime`/`errorCount`/`warningCount`); validación de feedId vacío; errores `data.error` string u objeto `.message`. Solo lectura: el panel no crea ni modifica feeds. Ambas gatean con error "Activalo desde Módulos" cuando el toggle está OFF y con "Cuenta de Pinterest no configurada" sin token.

### Changed
- `src/features.ts` (+`pinterest_catalogs` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Catálogos de productos (Shopping) en Pinterest"), `src/pinterest.test.ts` (+7 tests CW-123: toggle OFF/ON, feeds OFF sin fetch, feeds ON con GET /catalogs/feeds + Bearer + parseo, sin token, status ON con GET /feeds/{id}/status + parseo, feedId vacío + 403 con `error.message`, status OFF sin fetch), `src/wizards/pinterest.ts` (paso CW-123 opt-in), `docs/guides/PINTEREST_SETUP.md` (sección "Catálogos de productos (CW-123)" + troubleshooting: activar desde Módulos y 403/lista vacía por cuenta de anuncios; `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

### Verification
- `bun test src/pinterest.test.ts`: 17 pass / 0 fail (10 baseline + 7 CW-123). `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-122 LinkedIn: newsletters como ARTICLE con aprobación HITL y limitaciones conocidas

### Added
- `src/linkedin.ts`: toggle DEFAULT_OFF `isLinkedInNewslettersEnabled()` (`linkedin_newsletters`); `requestLinkedInNewsletterApproval(account, {title, bodyHtml, articleUrl?})` (solo encola ítem `review` `pending` en `social_inbox_items`, channel `linkedin`, no publica; resumen = bodyHtml sin tags, 200 chars) → `publishApprovedLinkedInNewsletter(accessToken, authorUrn, reviewItemId)` (valida ítem `pending`, publica con `POST /v2/ugcPosts` `shareMediaCategory: ARTICLE` con title/description/`originalUrl` opcional, headers `LinkedIn-Version: 202609` + `X-Restli-Protocol-Version`, devuelve el URN `x-restli-id`, marca ítem `replied`, rechaza reprocesamiento). Ambas gatean con error "Activalo desde Módulos" cuando el toggle está OFF.

### Changed
- `src/features.ts` (+`linkedin_newsletters` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Newsletters (artículos) de LinkedIn"), `src/linkedin.test.ts` (+7 tests CW-122: toggle, request OFF / validación / ON encola pending sin fetch, publish ON con body ARTICLE, publish sin `article_url` omite `originalUrl`, ítem procesado/inexistente, publish OFF), `src/wizards/linkedin.ts` (paso CW-122 opt-in), `docs/guides/LINKEDIN_SETUP.md` (sección "Newsletters con aprobación humana (CW-122)" + sección "Limitaciones conocidas": los DMs/mensajes directos de LinkedIn no tienen API pública (partner-only), imposibilidad técnica del proveedor y no deuda del panel; troubleshooting: activar desde Módulos y permisos de escritura para ARTICLE; `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

### Verification
- `bun test src/linkedin.test.ts`: 22 pass / 0 fail (15 baseline + 7 CW-122). `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-121 X/Twitter: Articles longform con aprobación HITL y community posts

### Added
- `src/twitter.ts`: toggle DEFAULT_OFF `isTwitterArticlesEnabled()` (`twitter_articles`); `createTwitterArticleDraft()` (POST `/2/articles` con `{title, content}`, devuelve `article_id` + URL del draft); flujo HITL `requestTwitterArticleApproval()` (solo encola ítem `review` `pending` en `social_inbox_items`, channel `twitter`, no publica) → `publishApprovedTwitterArticle()` (valida ítem, POST `/2/articles/:id/publish`, marca `replied`, rechaza reprocesamiento); `postToTwitterWithMedia()` con 5º parámetro opcional `{communityId, shareWithFollowers}` (gateado por el toggle: con OFF devuelve error Módulos, con ON agrega `community_id`/`share_with_followers` al body). Todos gatean con error "Activalo desde Módulos" cuando el toggle está OFF.

### Changed
- `src/features.ts` (+`twitter_articles` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Artículos largos (longform) y posts de comunidad en X"), `src/twitter.test.ts` (+11 tests CW-121: toggle, draft OFF sin fetch / ON con body y URL / validación / 429, request OFF / ON encola pending, publish ejecuta POST + replied + no re-procesa, ítem inexistente, community post OFF / ON con `community_id` + `share_with_followers`), `src/wizards/twitter.ts` (paso CW-121 opt-in), `docs/guides/TWITTER_SETUP.md` (sección CW-121 + troubleshooting: Articles requiere X Premium, community posts exigen membership; `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

### Verification
- `bun test src/twitter.test.ts`: 25 pass / 0 fail (14 baseline + 11 CW-121). `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-120 TikTok Shop: scaffold de la Partner API con escrituras HITL

### Added
- `src/tiktok-shop.ts` (nuevo): toggle DEFAULT_OFF `isTiktokShopEnabled()` (`tiktok_shop`); `buildTiktokShopSignV2()` (HMAC-SHA256 del app_secret sobre `app_key|timestamp|body`); cliente firmado con headers `x-tts-app-key`/`x-tts-timestamp`/`x-tts-signature`; lecturas read-only `getTiktokShopProducts()` / `getTiktokShopOrders()` / `getTiktokShopFulfillment()`; flujo HITL `requestTiktokShopOrderStatusUpdate()` (solo encola ítem `review` `pending` en `social_inbox_items`, no ejecuta) → `approveTiktokShopOrderStatusUpdate()` (valida ítem, POST a `/orders/:id/status`, marca `replied`, rechaza reprocesamiento); refusals explícitos de HTTP 429 (rate limit) y 422 (payload rechazado). Todas las funciones públicas gatean con error "Activalo desde Módulos" cuando el toggle está OFF.
- `src/tiktok-shop.test.ts` (nuevo): 14 tests con mock de fetch y bandeja sqlite real (toggle OFF/ON, firma V2 estable, productos/pedidos/fulfillment con headers firmados, 429/422, HITL: ítem pending sin llamar a la API, approve ejecuta POST + `replied` + no re-procesa, ítem inexistente).

### Changed
- `src/config.ts` (sección `tiktokShop`: `TIKTOK_SHOP_APP_KEY`/`TIKTOK_SHOP_APP_SECRET`), `src/features.ts` (+`tiktok_shop` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "TikTok Shop (Partner API)"), `src/wizards/tiktok.ts` (paso CW-120 opt-in), `scripts/test-sectors.ts` + `src/test-state.test.ts` (sector social, count 162→163), `test-setup.ts` (env vars TikTok Shop para evitar carrera al evaluar config.ts en workers), `docs/guides/TIKTOK_SHOP.md` (nueva: camino de aprobación Partner paso a paso, HTTPS-only desde jun-2026, qué soporta el panel + troubleshooting). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

### Verification
- `bun test src/tiktok-shop.test.ts`: 14 pass / 0 fail.

## 2026-09-17 — CW-119 Reddit: runtime Devvit como modalidad opt-in

### Added
- `src/reddit.ts`: toggle DEFAULT_OFF `isRedditDevvitEnabled()` (`reddit_devvit_runtime`); `DEVVIT_TRIGGER_EVENTS` + `registerDevvitTrigger()` (valida evento soportido y executor, devuelve spec normalizado); `scheduleDevvitJob()` (valida cron de 5 campos + executor); `verifyDevvitWebhookSignature()` (HMAC-SHA256 con `crypto.timingSafeEqual`, header `X-Devvit-Signature`); `parseDevvitWebhook()` (JSON + allowlist de tipos, refusal explícito); `buildDevvitInteractivePost()` (descriptor Blocks con título + descripción). Todos gatean con error "Activalo desde Módulos" cuando el toggle está OFF.

### Changed
- `src/features.ts` (+`reddit_devvit_runtime` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Runtime Devvit para Reddit"), `src/reddit.test.ts` (+7 tests CW-119), `src/wizards/reddit.ts` (paso CW-119 opt-in), `docs/guides/REDDIT.md` (sección "Runtime Devvit (CW-119, opt-in)" con tabla cuándo conviene cada modalidad + troubleshooting, `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

### Verification
- `bun test src/reddit.test.ts`: 26 pass / 0 fail (19 baseline + 7 CW-119). `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-118 X/Twitter: paid label, edición de tuits (<1 h) y Owned Reads

### Added
- `src/twitter.ts`: toggles DEFAULT_OFF `isTwitterPaidLabelEnabled()` (`twitter_paid_label`), `isTwitterTweetEditingEnabled()` (`twitter_tweet_editing`) e `isTwitterOwnedReadsEnabled()` (`twitter_owned_reads`); `checkTwitterPaidLabel()` (GET `/2/tweets/:id?tweet.fields=promoted_metrics` → `isPaid` si alguna métrica promovida > 0, más `impression_count` pagado); `editTwitterTweet()` (lee `created_at` primero, rechaza con 'Solo se puede editar un tuit dentro de la primera hora' si pasó la ventana de 1 h, luego `POST /2/tweets/:id` con `{text}`); `getTwitterOwnedReads()` (GET `/2/users/:id/tweets?max_results=25&tweet.fields=non_public_metrics,created_at` → total de impresiones, cantidad y detalle por tuit).

### Changed
- `src/features.ts` (+`twitter_paid_label`, `twitter_tweet_editing`, `twitter_owned_reads` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Etiqueta de contenido pagado en X", "Edición de tuits (menos de 1 h)", "Lecturas propias (Owned Reads) en X"), `src/twitter.test.ts` (+8 tests CW-118), `src/wizards/twitter.ts` (paso CW-118), `docs/guides/TWITTER_SETUP.md` (sección paid label/edición/Owned Reads + troubleshooting: edición depende del plan de X, promoted_metrics solo con ads, `non_public_metrics` requiere acceso propio; `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

### Verification
- `bun test src/twitter.test.ts`: 14 pass / 0 fail (6 baseline + 8 CW-118). `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-117 Threads: cross-post a Instagram, encuestas y carruseles

### Added
- `src/threads.ts`: toggles DEFAULT_OFF `isThreadsCrosspostInstagramEnabled()` (`threads_crosspost_instagram`), `isThreadsPollsEnabled()` (`threads_polls`) e `isThreadsCarouselsEnabled()` (`threads_carousels`); `createThreadsContainer()` acepta `mediaType` CAROUSEL y campos extra (`Object.assign`); `publishThreadsPost()` con opciones `crosspostToInstagram` (body `is_feed_add: true`, error que indica Módulos si el toggle está OFF) y `pollOptions` (2–4 opciones no vacías, solo media TEXT, body `poll: [{text},...]`); `publishThreadsCarousel()` (2–10 ítems con URL pública, children IMAGE con `is_carousel_item: true`, parent CAROUSEL con `children: ids`, publish).

### Changed
- `src/features.ts` (+`threads_crosspost_instagram`, `threads_polls`, `threads_carousels` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Cross-post a Instagram desde Threads", "Encuestas (polls) en Threads", "Carruseles en Threads"), `src/index.ts` (import `publishThreadsCarousel`; `publishToThreads` pasa `pollOptions`/`crosspostToInstagram` y, si el borrador trae `threads_carousel` con ≥2 ítems, publica como carrusel), `src/threads.test.ts` (+8 tests CW-117), `src/wizards/threads.ts` (paso CW-117), `docs/guides/THREADS_SETUP.md` (sección cross-post/polls/carruseles + troubleshooting, `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

### Verification
- `bun test src/threads.test.ts`: 18 pass / 0 fail (10 baseline + 8 CW-117). `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-116 Twitch: clip factory desde VOD con aprobación humana (HITL)

### Added
- `src/twitch.ts`: toggle `isTwitchClipFactoryEnabled()` (`twitch_clip_factory`, DEFAULT_OFF); `parseTwitchDuration()` ("1h30m10s"/"45m"/segundos → segundos); `listTwitchVods()` (GET `/helix/videos?user_id=&type=archive&first=` → VODs con duración normalizada); `proposeTwitchVodClips()` (3 segmentos de 60 s espaciados con margen del 5%, clip centrado único para VODs cortos, vacío si no entra); HITL en dos pasos sobre `social_inbox_items`: `requestTwitchClipApproval()` (encola ítem `review` pending channel `twitch`, `external_item_id clip:<vodId>:<startSec>`, `raw_json` con VOD+propuesta; no llama a la API de clips) y `approveTwitchClip()` (crea el clip solo cuando una persona aprueba y marca el ítem `replied`; rechaza ítems inexistentes o ya procesados).
- `src/twitch-routes.ts`: `GET /admin/twitch/:id/vods` (lista VODs + propuestas + solicitudes pendientes; con toggle OFF muestra aviso), `POST /admin/api/twitch/:id/clips/request` (encola propuesta) y `POST /admin/api/twitch/:id/clips/approve` (aprueba y crea el clip), ambos auditados.
- `src/twitch-views.ts`: `twitchVodsPage()` y botón "Clips VOD" en el detalle de cuenta.

### Changed
- `src/features.ts` (+`twitch_clip_factory` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Clip factory desde VOD con aprobación (HITL)"), `src/twitch.test.ts` (+9 tests CW-116 con DB real e mocks de fetch por URL), `src/wizards/twitch.ts` (paso CW-116), `docs/guides/TWITCH.md` (sección clip factory + troubleshooting, `last_verified: 2026-09-17`), `docs/guides/ROUTE_MAP.md` (fila nueva de `/admin/twitch/*`).

### Verification
- `bun test src/twitch.test.ts`: 26 pass / 0 fail (17 baseline + 9 CW-116). `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-115 Pinterest: ideas de contenido con Trends API v5

### Added
- `src/pinterest.ts`: toggle `isPinterestTrendsApiEnabled()` (`pinterest_trends_api`, DEFAULT_OFF); `getTopTrendingPinterestKeywords()` (GET `/v5/trends/keywords/{region}/top/{trend_type}` con `interests` repetidos y `limit` en query; parsea `data.items[]` → `{keyword, interestId, growth7d/30d/90d}` desde `pct_growth_search_*`, filtra vacíos; errores `data.error` string u objeto `.message`); `getPinterestKeywordTrendStats()` (GET `/v5/trends/keywords/{region}/stats/{trend_type}?keywords=a&keywords=b` → series `[{keyword, points:[{date,value}]}]`; exige al menos un keyword).
- `src/index.ts`: ruta `GET /admin/pinterest/:id/trends` — con el toggle OFF muestra aviso para activarlo desde Módulos → Redes; con toggle ON consulta la Trends API (region/trend_type por query, limit 25) y renderiza la página de tendencias o el error.
- `src/views.ts`: `pinterestTrendsPage()` (tabla keyword + interés + crecimiento 7/30/90 días) y botón "Tendencias" en las acciones del detalle de cuenta.

### Changed
- `src/features.ts` (+`pinterest_trends_api` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Ideas de contenido con Trends API"), `src/pinterest.test.ts` (+6 tests CW-115 con mocks de fetch por URL), `src/wizards/pinterest.ts` (paso CW-115), `docs/guides/PINTEREST_SETUP.md` (sección Trends API + troubleshooting, `last_verified: 2026-09-17`), `docs/guides/ROUTE_MAP.md` (nota de la ruta `/admin/pinterest/:id/trends`).

### Verification
- `bun test src/pinterest.test.ts`: 10 pass / 0 fail (4 baseline + 6 CW-115).

## 2026-09-17 — CW-114 Mastodon: programación nativa scheduled_statuses con fallback a cola propia

### Added
- `src/mastodon.ts`: toggle `isMastodonScheduledStatusesEnabled()` (`mastodon_scheduled_statuses`, DEFAULT_OFF); `scheduleMastodonStatus()` (POST `/api/v1/statuses` con `scheduled_at` ISO —mínimo 5 minutos en el futuro— y visibilidad/spoiler/media opcionales; devuelve el ScheduledStatus `{id, scheduled_at}` o error para que el llamador recaiga); `listMastodonScheduledStatuses()` (GET `/api/v1/scheduled_statuses` → items `{id, scheduledAt, text}`).
- `src/index.ts`: al agendar publicaciones, si el destino es Mastodon y el toggle está activo, intenta programar el toot en el servidor; si la instancia no lo soporta o rechaza la fecha, loguea el aviso y recae en la cola propia (`publications` pending). Cuando la programación nativa funciona, el registro queda `status: 'success'` con `external_id: scheduled:<id>` para que la cola propia no lo repita.

### Changed
- `src/features.ts` (+`mastodon_scheduled_statuses` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS, grupo Redes: "Programación nativa en Mastodon"), `src/index.ts` (imports + scheduling loop con fallback), `src/mastodon.test.ts` (+5 tests CW-114, estilo con db), `src/wizards/mastodon.ts` (paso CW-114), `docs/guides/MASTODON_SETUP.md` (sección programación nativa + troubleshooting, `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

### Verification
- `bun test src/mastodon.test.ts`: 17 pass / 0 fail. `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-113 Instagram: alt_text de accesibilidad y video resumible REELS

### Added
- `src/instagram.ts`: toggles `isInstagramAltTextEnabled()` (`instagram_alt_text`) e `isInstagramResumableVideoEnabled()` (`instagram_resumable_video`), ambos DEFAULT_OFF; helpers extraídos de `postToInstagram`: `pollInstagramContainerStatus()` (10×1 s hasta FINISHED/ERROR) y `publishInstagramContainer()` (`media_publish` → URL `instagram.com/p/<id>`); subida resumible `initInstagramResumableUpload()` (POST `/{id}/media` con `media_type=REELS&upload_type=resumable`, headers `Authorization: OAuth` y `file_offset: 0`), `uploadInstagramVideoChunks()` (chunks de 8 MB con `Content-Range`) y `postInstagramVideoResumable()` (archivo local → init → chunks → poll → publish; el alt_text se omite en videos con aviso al log); `postToInstagram()` acepta `videoUrl` (5º parámetro, antes ignorado) y `altText` (6º): con el toggle activo publica REELS por URL pública, y el `alt_text` (máx. 500 caracteres) va al container de fotos solo con el toggle activo.
- `src/index.ts`: `publishToInstagram` resuelve `alt_text` (`draft.alt_text || draft.image_alt`) solo con el toggle, y con `instagram_resumable_video` activo sube el video local desde `public/` por la Resumable Upload API (fallback a `video_url` pública si el archivo no existe).
- UI: módulos "Alt text en Instagram" y "Video resumible en Instagram" en Módulos (grupo Redes, OFF por defecto); paso "Alt text y video resumible (CW-113)" en el wizard de Instagram.

### Changed
- `src/features.ts` (+`instagram_alt_text`, +`instagram_resumable_video` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS), `src/index.ts` (imports + publishToInstagram), `src/instagram.test.ts` (estilo con db + 6 tests nuevos CW-113), `src/wizards/instagram.ts` (paso CW-113), `docs/guides/INSTAGRAM_SETUP.md` (secciones alt_text + video REELS/resumible + troubleshooting, `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

### Verification
- `bun test src/instagram.test.ts`: 10 pass / 0 fail. `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-112 Telegram: botones inline, aprobación HITL y Business Bots

### Added
- `src/telegram.ts`: soporte de inline keyboards (`TelegramInlineButton`, `reply_markup` en `sendMessage`/`sendPhoto` texto y foto); `answerTelegramCallbackQuery()`; `getBusinessConnectionInfo()` (`getBusinessConnection`, Bot API 7.2+) y `business_connection_id` opcional en envíos y en `testTelegramConnection` (valida la conexión de negocio e informa el ID); flujo HITL con toggle `telegram_hitl_approval` (DEFAULT_OFF): `publishToTelegram` encola un ítem `review` pending en `social_inbox_items` y envía el borrador al chat con botones inline "Aprobar y publicar / Rechazar" (`callback_data hitl:<itemId>:approve|reject`), devolviendo `id: review:<itemId>`.
- `src/telegram-routes.ts`: webhook público `POST /webhooks/telegram` protegido por `X-Telegram-Bot-Api-Secret-Token` contra `TELEGRAM_WEBHOOK_SECRET` (503 sin secreto, 401 con secreto inválido); al recibir el callback publica o archiva el borrador según la decisión humana, actualiza el ítem de bandeja (`replied`/`archived`) y audita; la ruta `POST /admin/api/telegram/publish` acepta `business_connection_id`.
- `src/config.ts`: sección `telegram.webhookSecret` (`TELEGRAM_WEBHOOK_SECRET`).
- UI: módulo "Aprobación HITL por botones en Telegram" en Módulos (grupo Redes, OFF por defecto); paso "Botones inline HITL y Business Bots" en el wizard de Telegram.

### Changed
- `src/features.ts` (+`telegram_hitl_approval` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS), `src/telegram.test.ts` (+8 tests), `src/wizards/telegram.ts` (paso HITL/Business), `docs/guides/TELEGRAM.md` (secciones HITL con botones inline + Business Bots + troubleshooting del webhook, `last_verified: 2026-09-17`). `ROUTE_MAP.md` no se tocó: las rutas puras de webhook quedan fuera por política del mapa.

### Verification
- `bun test src/telegram.test.ts`: 17 pass / 0 fail. `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-111 TikTok: Content Posting API v2, fotos y draft-to-inbox

### Added
- `src/tiktok.ts`: migración de la publicación a Content Posting API v2 — `initTiktokVideoPost()` (`POST /post/publish/video/init/` con `post_info` + `source_info` PULL_FROM_URL o FILE_UPLOAD, DIRECT_POST sin llamada extra), `initTiktokPhotoPost()` (`POST /post/publish/content/init/` con `post_mode: 'PHOTO_MODE'` y `photo_images`), `fetchTiktokPublishStatus()` (`POST /post/publish/status/fetch/`, hasta 20 publish_id); `postToTiktok()` acepta `photoUrls` (5º parámetro) y rechaza texto sin video/fotos con mensaje claro; funciones de bandeja `isTiktokDraftInboxEnabled()`/`queueTiktokDraftToInbox()` (toggle `tiktok_draft_inbox`, DEFAULT_OFF) que crean un ítem `review` pendiente en `social_inbox_items`.
- UI: módulo "Borrador a bandeja de TikTok" en Módulos (grupo Redes, OFF por defecto); paso "Content Posting API v2" en el wizard de TikTok; `publishToTiktok` en `src/index.ts` pasa `photoUrls` (`tiktok_photos` o `hero_image` como URL pública) y, ante un error con el toggle activo, agrega `→ El borrador quedó en la bandeja de revisión (item #N)`.

### Changed
- `src/features.ts` (+`tiktok_draft_inbox` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS), `src/index.ts` (import + publishToTiktok), `src/tiktok.test.ts` (migrados a v2 + nuevos), `src/wizards/tiktok.ts` (paso v2), `docs/guides/TIKTOK_SETUP.md` (secciones v2/fotos/programación via cola/borrador a bandeja + troubleshooting de aprobación).

### Verification
- `bun test src/tiktok.test.ts`: 11 pass / 0 fail. `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-110 LinkedIn: API version 202609, videos con atribución y Comments API inbox

### Added
- `src/linkedin.ts`: constante `LINKEDIN_VERSION = '202609'` usada en las 3 llamadas con header `LinkedIn-Version` (analytics de posts, analytics de community y publicación Community API); `uploadLinkedInVideo()` (registerUpload con recipe `urn:li:digitalmediaRecipe:feedshare-video` + PUT binario); `postToLinkedIn()` activa el `videoPath` (antes ignorado) solo con el módulo `linkedin_video_attribution` activo (DEFAULT_OFF): sube el video con `shareMediaCategory: VIDEO` y adjunta la atribución (`templateName`/`linkbackContext`) en el media del post; funciones de Comments API `listLinkedInComments`/`replyToLinkedInComment`/`hideLinkedInComment` con errores amigables (401/403/404/429).
- Rutas `/admin/linkedin/comments` (GET bandeja HITL: selección de cuenta + URN de post, lista de comentarios), `POST /admin/linkedin/comments/reply` y `POST /admin/linkedin/comments/hide` (cada acción es un click manual del operador); vista `linkedinCommentsPage` en `src/views.ts` y acceso desde Cuentas LinkedIn.
- UI: módulo "Videos con atribución en LinkedIn" en Módulos (grupo Redes, OFF por defecto); paso "Novedades de la integración" en el wizard de LinkedIn; `publishToLinkedIn` en `src/index.ts` pasa la atribución del borrador (`attribution_template`/`attribution_url`).
- Tests `src/linkedin.test.ts`: 14 (header 202609 en las 3 llamadas, toggle OFF/ON, upload de video con recipe y atribución, parseo de comentarios, reply/hide, URN inválido, 403/429 como PASS con mensaje amigable).

### Changed
- `src/features.ts` (+`linkedin_video_attribution` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS), `src/index.ts` (imports + rutas + atribución en publish), `src/views.ts` (bandeja + botón en Cuentas), `src/wizards/linkedin.ts` (paso novedades), `docs/guides/LINKEDIN_SETUP.md` (videos con atribución + bandeja de comentarios + nota de versión 202609), `docs/guides/ROUTE_MAP.md` (nota de bandeja).

### Verification
- `bun test src/linkedin.test.ts`: 14 pass / 0 fail. `bunx tsc --noEmit` clean.

## 2026-09-17 — CW-109 YouTube: contenido sintético, analytics batch y tracker de cuota

### Added
- `src/youtube.ts`: flag `status.containsSyntheticMedia=true` en subidas de video generado por IA (campo `generatedByAi` en metadata + toggle `youtube_synthetic_media` en Módulos, DEFAULT_OFF); `fetchYouTubeBatchStats()` (YouTube Analytics API `reports` con `dimensions=video` y filtro multi-video, hasta 200 IDs) para analytics de varios videos en una llamada; tracker de cuota diaria (`recordYouTubeQuota`/`getYouTubeQuotaStatus`, tabla `youtube_quota_usage`) con tope configurable `YOUTUBE_DAILY_QUOTA_LIMIT` (default 10000), alerta `logger.warn` única al 80% y bloqueo de subidas cuando la cuota restante no alcanza para `videos.insert` (1600 unidades).
- UI: tarjeta de cuota diaria en `/admin/youtube`; tabla de métricas por video en el detalle de cuenta cuando se consultan varias IDs separadas por coma (hasta 200); módulo "Etiqueta de contenido sintético en YouTube" en Módulos (grupo IA, OFF por defecto); paso "Opciones avanzadas" en el wizard de YouTube.
- Tests `src/youtube.test.ts`: +12 (synthetic media ON/OFF default, acumulación de cuota, alerta 80% única, bloqueo por cuota, descuento por subida, parseo batch, 429 como PASS).

### Changed
- `src/features.ts` (+`youtube_synthetic_media` base), `src/modules.ts` (DEFAULT_OFF + MODULE_GROUPS), `src/config.ts` (`youtube.dailyQuotaLimit`), `src/db.ts` (tabla `youtube_quota_usage`), `src/index.ts` (`publishToYouTube` marca `generatedByAi`, ruta analytics soporta IDs múltiples), `src/views.ts` (cuota + tabla batch).

### Verification
- `bun test src/youtube.test.ts`: 23 pass / 0 fail. `bun test src/features.test.ts src/wizards.test.ts src/wizards/wizards-modules.test.ts src/agents/service-tools.test.ts src/agents/triggers.test.ts`: 66+4 pass / 0 fail. `bunx tsc --noEmit` clean.

## 2026-09-04 — Sistema modular: núcleo básico + funciones on/off (F1–F5)

### Added
- **Núcleo modular:** tabla `feature_overrides` + helpers (`src/db.ts`); resolución de features con overrides → licencia → default (`src/license.ts`: `hasFeature`, `hasFeatureSync`, `licenseAllowsFeature`, `licenseAllowsFeatureSync`); `src/modules.ts` con `MODULE_GROUPS`, `CORE_MODULES` (8), `PRESETS` y `applyPreset()`; permiso RBAC `modules.manage`.
- **UI `/admin/modules`:** ABM por módulo con presets (esencial/estándar/avanzado/total), 403 HTML amigable, filtrado server-side del menú sidebar (`src/modules-views.ts`, `src/modules-routes.ts`, `src/modules-ui.test.ts` 7 tests, `src/modules.test.ts` 15 tests).
- **Wizard de módulos (onboarding):** sugiere preset según tamaño de empresa y objetivo, aplicable con un clic (`src/wizards/modules.ts`, 34 wizards registrados, `src/wizards/wizards-modules.test.ts` 4 tests).
- **Widget chat embebible:** `GET /embed.js` + `POST /api/embed/chat` para landings de clientes; config vía `app_settings` (`embed_chat_enabled`, `embed_chat_domains`), rate limit 10/min/IP; guía `docs/guides/embed-widget.md`; `src/embed.ts`, `src/embed.test.ts` (14).
- **Conectores de conocimiento:** website/pdf/docx/qa/social/text/database/gdrive/mcp con sync y test; tabla `knowledge_connectors`; rutas `/admin/api/knowledge/connectors` y página `/admin/knowledge/connectors`; guía `docs/guides/conectores-conocimiento.md`; `src/knowledge/connectors*.ts`, 14 tests.

### Changed
- Jobs del scheduler con guards `hasFeatureSync` silenciosos (rss_feeds, reports, social_listening, competitor_benchmark, employee_advocacy, ads ×4). Overrides vacíos = comportamiento legacy (instancia Comway productiva no afectada).
- Skills de desarrollo: ley del sistema modular agregada a `SKILL-reteia-auto-dev.md` y `.kimi/skills/reteia-auto-dev/SKILL.md`.

### Verification
- Full suite: **1369 pass / 2 fail** (únicos fails pre-existentes por timeout de red: `getAdAbTestResults`, `Plagiarism`). `bunx tsc --noEmit` clean. `bun test src/docs.test.ts`: 28/28.

## 2026-08-24 — E2E verification of non-frontier connectors + backlog alignment

### Added
- `src/native-bridge.test.ts`: 10 tests covering Capacitor web-fallback behaviour (isNative/getPlatform, safeNativeCall, splash/status-bar no-ops, shareContent clipboard fallback, capturePhoto rejection on web, push register returns null, restore of `globalThis.navigator`).
- `.reteia/cowork/plan-e2e-non-frontier.md`: interface contracts + verification report for the six non-frontier connectors (Telegram, Reddit, Twitch, co-editing, tutorials, Capacitor).

### Changed
- `panel/docs/project/BACKLOG-panel.md`: lines 119 (WCAG 2.2 AA) and 122 (GDPR/LGPD) flipped from 🚧 to ✅ to align with `BACKLOG-reteia.md` (already ✅ at lines 266/288/315/318) and `.reteia/cowork/state.json` completed list.

### Fixed
- `src/tour.test.ts`: pre-existing drift — expected `src="/static/tour.js"` but `layout()` in `src/views.ts` (lines 2370 / 512 / 16199) serves `src="/tour.js"` (assets are mounted at root from `public/tour.js`). Test updated to match code; no production behaviour change.

### Verification
- `bun test src/telegram.test.ts src/reddit.test.ts src/twitch.test.ts src/coediting.test.ts src/tutorials.test.ts`: 73 pass / 0 fail.
- `bun test src/native-bridge.test.ts`: 10 pass / 0 fail.
- `bun test src/gdpr.test.ts src/test-reports.test.ts`: 11 pass / 0 fail.
- Full suite: **1185 pass / 0 fail across 116 files**; `bunx tsc --noEmit` clean.

## 2026-08-24 — Ollama cutover cleanup

### Changed
- `src/wizards/llm.ts`: default Ollama model in wizard changed from `qwen3:8b` to `comway-default` (aliases live on CT 2002, `qwen3:8b` was removed on cutover).
- `src/views.ts`: LLM config placeholder changed from `qwen3:8b` to `comway-default`.
- `.reteia/cowork/state.json`: synchronized with the 2026-08-24 non-frontier backlog integration (Telegram, Reddit, Twitch, co-editing, tutorials, Capacitor) and last test run (1174 pass / 0 fail).

### Verification
- `bunx tsc --noEmit`: clean.
- No `qwen3` refs remain in `panel/src/**/*.ts` (only in built Capacitor assets under `android/ios`, regenerated on next `bun run build`).

## 2026-08-19 — Project rules consolidation

### Added
- Created canonical `RULES.md` with three **immutable** development rules and explicit priority order:
  1. **Token saving (priority #1, always applies):** Ollama first, fallback to main assistant after 2 failed attempts.
  2. **Backlog state tracking (priority #2, always applies):** every task must appear in the canonical backlog with status before work starts; critical hotfixes may be recorded right after the first recovery action.
  3. **Docs/tests after development (priority #3, always applies):** finish implementation first, then run QA and write docs; focused unit tests before a small function (TDD) are allowed.

### Changed
- `BACKLOG-reteia.md`: added quality guardrails as completed under Work Stream 3 and created a new "Development Rules" section with priority order.
- `BACKLOG.md`: linked `RULES.md` and noted priority order in conventions.
- `MEMORY.md`: updated "Cowork conventions" with the three rules, priority order and exceptions.
- `MEMORY-reteia-project.md`: updated "Development Model", "Token Efficiency Policy" and "Workflow" to align with `RULES.md`.
- `SKILL-reteia-project.md`: added rules 16-18 to "Core rules" with priority order and exceptions; updated "Current State" with quality guardrails status.
- `SKILL-reteia-cowork.md`: integrated immutable rules into unified workflow and rules list.
- `SKILLS_AND_MEMORY.md`: updated cowork conventions with priority order and exceptions.

## 2026-08-19 — Quality guardrails docs and skill (Agent QA)

### Added
- User guide `panel/docs/quality-guardrails.md` explaining the 10 selectable quality options, storage format, injection into system prompts, and the `phrases_to_avoid` CRUD + heuristic scanner.
- Skill `reteia-quality-guardrails`:
  - Canonical guide: `panel/docs/project/SKILL-reteia-quality-guardrails.md`.
  - Kimi skill pointer: `.kimi/skills/reteia-quality-guardrails/SKILL.md`.
- Unit tests `panel/src/quality-guardrails.test.ts` covering `normalizeQualityOptions`, `buildQualityPrompt`, and `detectGenericPhrases`.

### Changed
- `panel/scripts/migrate.ts`: added `CREATE TABLE IF NOT EXISTS phrases_to_avoid` for UI-managed generic phrases.
- `panel/docs/project/SKILLS_AND_MEMORY.md`: added `reteia-quality-guardrails` skill row.
- `panel/docs/project/MEMORY.md` and `panel/docs/project/MEMORY-panel.md`: documented quality guardrails as configurable per prompt with UI-managed `phrases_to_avoid`.
- `.kimi/mem/reteia-project-memory.md`: noted quality guardrails are configurable per prompt and phrases are managed via UI.

### Verification
- `bun test src/quality-guardrails.test.ts` passes.
- `bun run build` reported separately.

## 2026-08-15 — Documentation unification (Agent O)

### Changed
- Made `panel/docs/project/` the canonical home for project-level context:
  - [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md) — master index of all Kimi skills and memory files.
  - [`MEMORY.md`](./MEMORY.md) — entry point to current architecture decisions and technical memory.
  - [`BACKLOG.md`](./BACKLOG.md) — entry point to active backlogs and work streams.
  - [`COWORK_PLANS.md`](./COWORK_PLANS.md) — active multi-agent cowork plans.
- Synchronized flat copies in `panel/docs/project/` with originals in `.kimi/skills/`, `.kimi/mem/`, `panel/BACKLOG.md`, `.reteia/backlog.md` and `panel/MEMORY.md`.
- Updated canonical skill guides (`SKILL-reteia-*.md`) and memory files (`MEMORY-*.md`, `BACKLOG-*.md`) to reference the unified `panel/docs/project/` path and avoid duplication.
- Rewrote original `.kimi/skills/reteia-*/SKILL.md` files as lightweight pointers that keep `Purpose`, `When to use`, `How to use` and a link to the canonical guide in `panel/docs/project/`.
- Rewrote `.kimi/mem/reteia-project-memory.md` as a pointer to the canonical memory with architecture decisions, backlog links and cowork conventions.
- Added unified-docs banners to `panel/MEMORY.md`, `panel/BACKLOG.md` and `.reteia/backlog.md` pointing to `panel/docs/project/`.
- Updated internal references from legacy root-level doc paths (`panel/docs/DEVELOPER_MANUAL.md`, etc.) to the new `panel/docs/developer/` and `panel/docs/reference/` structure.

### Fixed
- Ensured every skill contains Purpose, When to use, How to use and a link to its canonical guide.
- Ensured memory files contain current architecture decisions, active backlogs with links, cowork conventions and a link to canonical memory.

### Verification
- Ran grep/find link check across `panel/docs/project/` and `.kimi/skills/` / `.kimi/mem/` to confirm internal markdown targets exist.

---

> Older entries are preserved in the original files above. For the full project history see [`MEMORY.md`](./MEMORY.md) and [`BACKLOG.md`](./BACKLOG.md).

## 2026-11-12 (ter) — CW-202/203: auditoría docs 1:1 (165 guías), wizards para todo y capturas con navegación real

### Added
- **10 wizards nuevos** (cobertura completa de lo configurable): equipo-accesos, contenido-avanzado, audiencia, multimedia, analitica, conocimiento, api-acceso, marca-blanca, agentes-autonomos, ajustes-sistema. 48 wizards en total; cada paso lleva tutorial corto embebido (renderTutorialPanel) con link a su guía.
- **Paso "Configuración inicial" en el Resumen del wizard de alta**: enlaza empresa, marca, IA, redes, email, conocimiento y sitio con su asistente, cerrando el lazo del checklist de setup.
- **Sistema de capturas de tutoriales con navegación real** (rediseño CW-128): `scripts/capture-tutorial-shots.ts` spawnea el panel real (DB temporal), hace login real (TOTP) y navega cada ruta con Playwright; 43/43 ventanas capturadas (0 pendientes); modo `--check` estricto (diff de píxeles 0.15% + hash del HTML real) verde; las 8 capturas viejas (render offline, 21/10) reemplazadas.

### Changed
- **Auditoría 1:1 de las 165 guías** (10 lotes en paralelo): ~60 corregidas (drift de menús renombrados CW-186+), ~14 verificadas sin cambios, `last_verified` actualizado en las verificadas.

### Fixed
- Secreto en claro (passphrase SSH de deploy) redactado de `docs/guides/BUILD_AND_DEPLOY.md` + georreferencia en su título.

### Known issues / decisión owner
- 21 guías DRIFT-MAYOR con nota `> [!WARNING]` (BACKUP, DEPLOY, NOTIFIER, RAG, MEMORY, EMBEDDINGS, VIDEO_POST_PRODUCTION, ADS_ONBOARDING, ADS_VIDEO, CONTENT_TEMPLATES, CAMPAIGNS, API_REFERENCE, MANUAL_USUARIO, PRODUCT_TOUR, VIEWS + 4 .en): decidir rewrite o deprecación una por una.
- 15 bugs de producto registrados en `docs/project/BACKLOG.md` (CW-202), entre ellos: Reddit no publicable desde la UI, picker de plantillas inalcanizable tras migración al omnicanal, co-editing sin script cliente, `/admin/settings/llm-adapters` huérfana, notifier sin UI de configuración, endpoint reset-2FA sin botón.
- **Owner debe rotar la passphrase SSH** de deploy (estuvo en claro en git hasta hoy).

## 2026-11-12 (quinto) — CW-202: 15 bugs de producto fixeados + 19 guías drift-mayor reescritas

### Fixed (todos con tests E2E nuevos `src/cw202-*.test.ts`, 13 archivos)
- **Reddit publicable desde la UI**: `publishRedditPost` cableado al flujo de revisión/publicación (checkbox + subreddit por cuenta) y a la agenda; migración del CHECK de `publications` para el canal `reddit`.
- **"Generar hilo" vuelve al detalle de campaña**: card que abre `/admin/omni?tab=crear&campaign=<id>` con campaña vinculada y brief prellenado; bug latente del hilo anónimo (campaign_id=-1 violaba FK) corregido.
- **Picker "Elegir plantilla" en el tab Crear del omnicanal** (modal con preview y "Rellenar brief"), inalcanzable desde la migración CW-191.
- **Video post-producción**: botones reales "Descargar MP4" (`GET /admin/video-projects/:id/download`) y "Guardar en assets" (`POST .../save-asset`, permiso `assets.manage`), con anti path-traversal y verificación de ownership.
- **Co-editing cableado**: el script cliente se incluye en la página de revisión (selectores del editor visible; antes derivaba el textarea oculto que el WYSIWYG pisa).
- **Sidebar**: item "Goals autónomos" (`/admin/agentic`) con mapa de estado activo y paleta Ctrl+K.
- **`/admin/settings/llm-adapters`**: tarjeta en el hub de configuración (grupo Inteligencia artificial, avanzada).
- **Reset 2FA desde la UI**: tarjeta "Seguridad de la cuenta" con confirmación en edición de usuario (permiso `users.manage`).
- **Notifier con pantalla de configuración**: `/admin/settings/notifications` (canales Email/Slack, destinatarios por evento, email de respaldo, botón de prueba) + tarjeta en el hub.
- **Slack**: campo signing secret en el conector (cifrado en reposo, roundtrip verificado).
- **Copys de menú**: "Configuración → Módulos" → "Configurar → Módulos" y similares en 8 archivos (observabilidad, lora-adapters, graphrag, evals, api-docs, omnicanal tab Reutilizar, mailing-studio, help).
- **Limpieza**: `seedDefaultHashtags()` eliminada (código muerto); endpoint huérfano `POST /admin/deploy/publish-build-deploy` eliminado.

### Docs
- **19 guías DRIFT-MAYOR reescritas** contra el código final (7 de flujos rediseñados, 4 de pantallas inexistentes, 4 de referencia general — API_REFERENCE regenerada con `generate-api-docs.ts` — y 4 en inglés sincronizadas con sus pares ES).
- Sincronización ES: SETTINGS_PANEL (19 tarjetas), GETTING_STARTED (código 2FA inicial `100104`, flujo real de reset 2FA, redirect a drafts), LLM_SETUP (nota honesta de captura pendiente).

### Verification
- Suite: **4077 pass / 0 fail / 336 archivos** (4 corridas; corrida final con fix de rate limiting).
- tsc 0 errores · validate-docs 0 errores · `bun audit` 0 vulnerabilidades.

## 2026-11-12 (sexto) — Groq como proveedor LLM + flag slm_precompress (pre-compresión con SLM local)

### Added
- **Groq Cloud en el catálogo de proveedores**: label "Groq (gratis, ultrarrápido)", modelos `openai/gpt-oss-120b` y `openai/gpt-oss-20b` (verificados en vivo contra la doc oficial de Groq el 2026-11-12 — los IDs Llama sugeridos originalmente fueron deprecados del free tier el 2026-08-16), `docUrl` oficial, env `GROQ_API_KEY`/`GROQ_MODEL`, endpoint por defecto del catálogo si se deja vacío, modelos curados como fallback del select en vivo. Embeddings honestos: Groq no tiene; nunca se usa para embeddings (cae a keyword-hash local).
- **Flag `slm_precompress`** (DEFAULT_OFF, grupo Inteligencia artificial, wizard ia-sota como 9º módulo + paso del onboarding): pre-compresión del contexto del sitio con SLM local (Ollama, temp 0, max 250 tokens, por el semáforo de concurrencia local) antes de llamar al modelo principal → ahorro de tokens de pago. Fail-open total: flag OFF, contexto corto, Ollama caído o respuesta vacía → contexto original sin errores visibles. Aislamiento por tenant (override de tenant pisa al global).
- Guía nueva `docs/guides/SLM_PRECOMPRESION.md` + topic de ayuda `slm-precompress`.

### Fixed (de paso, misma clase de bug)
- `llmConfigSchema` (security.ts) no aceptaba `groq`/`cerebras`/`deepseek`/`qwen`/`localai` → no se podían guardar esas configs desde la UI.
- Endpoint vacío rompía configs guardadas (fallback solo existía para OpenRouter) → `providerDefaultEndpoint()`/`fallbackApiKeyForProvider()`/`fallbackModelForProvider()` en los 3 call sites.
- Modelo default del wizard LLM deprecado (`llama3-70b-8192`) → `openai/gpt-oss-120b` (también en service-tutorials y LLM_SETUP.md).

### Verification
- Tests nuevos: `llm-groq` (7) + `slm-precompress` (9, incl. E2E del composer: flag ON → el proveedor principal recibe la síntesis; flag OFF → golden idéntico, 0 llamadas a Ollama).
- Suite completa: ver resultado abajo. Descubrimiento documentado: `mock.module('./llm')` es process-global en bun y el primer registro gana — los archivos nuevos se blindan importando el módulo real con query string y montando app fresca (`./index?x=…`).
