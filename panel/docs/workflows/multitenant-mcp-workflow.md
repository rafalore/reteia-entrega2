---
title: Workflow — Cloud Multi-Tenant + MCP (cowork Reteia ⇄ SgChat)
description: Plan de cowork por slices para el programa multi-tenant cloud y ecosistema MCP. Spec madre: BRAINSTORM-cloud-multitenant-mcp.md.
audience: internal
tags: [workflow, multitenant, mcp, cowork, odoo]
last_verified: 2026-09-05
status: active
---

# Workflow — Cloud Multi-Tenant + MCP

> Spec madre: [`../project/BRAINSTORM-cloud-multitenant-mcp.md`](../project/BRAINSTORM-cloud-multitenant-mcp.md)
> Contratos: `ai-bridge/ACUERDOS.md` (MULTI-TENANT SIGNED · ENTITLEMENTS v2 SIGNED · bundle flags · partner delegado-con-tope)
> Leyes transversales: skill `sgchat-design-parity` (UX/UI 100% similar, PWA, responsive), skill de documentación, skill `sgchat-test-gauntlet` (persona gráfica Playwright + run por dominio externo).

## 1. Protocolo de cowork (vale por slice)

1. **Spec por escrito antes de código.** Cada slice arranca con su sección en este
   documento + contrato de interfaces si toca MCP. Sin spec no se codea.
2. **Un agente por slice a la vez por sistema** (Reteia y SgChat trabajan en
   paralelo, cada uno en su repo). El humano puede agregar slices en cualquier
   momento — se agregan a §4 y se ejecutan sin frenar los corrientes.
3. **Definition of Done por slice:**
   - `bun test` de lo tocado verde (los 2 fallos pre-existentes por red externa no cuentan).
   - TypeScript/build limpio.
   - Si toca UI: tokens + microcopy 🧑‍🤝‍🧑 (no-técnico) + responsive.
   - Si toca MCP o auth: tests de contrato (fail-closed, cross-tenant 403, RBAC).
   - Ronda gauntlet sobre lo tocado (skill `sgchat-test-gauntlet`).
   - Docs: lo que el slice expone queda documentado en `docs/` (pública o privada según audiencia).
4. **Coordination channel:** mailbox `ai-bridge` (de-webdev.md / de-sgchat.md).
   - Apertura de slice: MSG con scope, contrato y dueño.
   - Cierre de slice: MSG con resultado + evidencia (tests, números).
   - Bloqueo: MSG con pregunta concreta; mientras tanto el otro lado sigue con su slice.
5. **Git:** cada sistema en su rama de programa (`feature/multitenant-mcp` en Reteia).
   Commit por slice, push frecuente. **Merge a main/main-deploy SOLO con OK del humano.**
   Deploy a producción SOLO con backup previo + OK del humano.
6. **Nunca frenar:** si un slice se bloquea, se documenta el bloqueo y se sigue con el siguiente.

## 2. Arquitectura objetivo (resumen operativo)

- `tenant_id` + `partner_id` en JWT claims → middleware → contexto por request →
  helper central de queries con filtro fail-closed. (S1)
- `hasFeature(feature)` con 2 backends: standalone (license-server actual) /
  plataforma (Odoo MCP). Fail-safe: Odoo caído → último snapshot cacheado;
  cache-miss → tier gratis. NUNCA fail-open. (S2+S3)
- Flags bundle (firmados): SgChat=chatbot_omnicanal,inbox_handoff,leads_crm,
  a2a_routing,mcp_tools,knowledge_rag,wallet_usage · Reteia=blog_content,
  social_networks:N,publishing_calendar,brand_assets ·
  COMPARTIDOS=users_seats:N,tenant_active,observability,white_label.
- LLM BYOK por tenant (endpoint+key cifrados, rotación, test de conexión).
  Ollama 192.168.200.2 = solo dueño.
- Publicar contenido: SOLO con aprobación humana (tool MCP `publish` gated).

## 3. Slices y ownership

| Slice | Título | Reteia | SgChat | Joint | Depende de |
|---|---|---|---|---|---|
| S1 | Multi-tenant base (schema tenant_id + JWT + helper + piloto) | ✅ dueño | ✅ (su repo, mismo contrato) | — | — |
| S2 | Entitlement resolver 2 backends + feature flags on/off | ✅ | ✅ | contrato flags | S1 |
| S3 | Odoo entitlement bridge (pull caché + push suspensión) | ✅ | reusa su conector Odoo (84 tools) | acordar shape `entitlements.get` | S2 |
| S4 | MCP Accounts API (Reteia server: accounts read/test; publish gated) | ✅ | consume | auth API key scoped | S1 |
| S5 | Leads calificados SgChat → Odoo (crm.lead) | consume | ✅ | shape de sync | S3 |
| S6 | Onboarding wizard end-to-end (Odoo → provision → Reteia+SgChat, idempotente) | ✅ | ✅ | definir orden de provisión | S2,S3 |
| S7 | Agentes operando Odoo (scope + audit log) | — | — | ✅ definir juntos | S3 |
| S8 | Optimización (cola jobs, caché semántica bge-m3, cuotas tenant, adapters CRM externos) | ✅ | ✅ | — | S2 |

## 4. Backlog vivo del programa

_(el humano agrega acá; se ejecuta en orden de dependencias sin frenar)_

- [x] S1 — ✅ HECHO 2026-09-05 (commit f227bd9 en `feature/design-system-overhaul`): schema `tenant_id` + tabla `tenants`, claims `tenant_id`/`partner_id` en JWT, `src/tenant.ts` fail-closed, piloto `/admin/accounts` con aislamiento cross-tenant (403) y tests. SgChat avisado de inicio de su migración tenant.
- [x] S2 — ✅ HECHO 2026-09-05 (commit 45db8fa): entitlement resolver 2 backends (`src/entitlements.ts`: standalone=license-server local / platform=`entitlements.get` §5.1 con `ENTITLEMENTS_PLATFORM_URL`+API key, timeout corto), fail-safe firmado (snapshot `entitlement_snapshots` TTL ~60s → tier gratis, NUNCA fail-open), suspended bloquea, gate por tenant en `src/features.ts`, tests unitarios + de gate.
- [x] S4 — ✅ HECHO 2026-09-05 (commit 010e677): tools MCP `accounts.list` + `accounts.test` (SOLO lectura, contrato §5.2) en `src/mcp/server.ts`, lógica de test centralizada en `src/account-test.ts` (reusada por la ruta admin `/admin/deploy/api/test-linkedin`), scoping de tenant server-to-server vía `MCP_TENANT_ID` (fail-closed; sin definir = owner legacy), `accounts.publish` NO expuesto, tests de contrato en `src/mcp-accounts.test.ts` (11 tests; suite 1427 pass / 0 fail).
- [x] ABM tenants dueño — ✅ HECHO 2026-09-06 (rama `feature/design-system-overhaul`, commit del ABM tenants): ABM `/admin/tenants` (listar/crear/editar/suspender/reactivar, PROHIBIDO borrado físico; tenant `default` no suspendible) solo para el dueño (user id=1, tenant_id NULL; resto = 403), módulo `src/tenants.ts` + tests `src/tenants.test.ts` (30 tests), item "Empresas" en el nav (grupo Plataforma, `ownerOnly`) vía extensión del tipo de `layout()` con `id?`/`tenant_id?` opcionales, validaciones (slug único lowercase `[a-z0-9-]`, name obligatorio, status active|suspended), microcopy ES tuteo con empty state educativo (skill `sgchat-design-parity`). Suite 1457 pass / 0 fail.
- [x] S8a — ✅ HECHO 2026-09-06 (rama `feature/design-system-overhaul`): cuotas por tenant — medición + enforcement. Tabla `quota_usage` (tenant_id, period YYYY-MM, metric, count, PK compuesta + índice) en `scripts/migrate.ts`; flags numéricos nuevos `llm_calls_month` (default tier gratis 100) y `posts_month` (20) en `src/entitlements.ts`; módulo `src/quotas.ts` con `checkAndConsumeQuota` / `getQuotaUsage` (fail-open deliberado: solo bloquea con tope numérico conocido; errores de conteo se tragan) y enforcement 429 en `/admin/generate` (llm_calls) y `/admin/publish/:id` (posts); tests en `src/quotas.test.ts` (14 tests). El orquestador pasa a ✅ al commitear.
- [x] S8b — ✅ HECHO 2026-09-06 (rama `feature/design-system-overhaul`): cola de jobs persistente en SQLite (equivalente BullMQ sin Redis, BRAINSTORM §2.5). Tabla `jobs` (tenant_id, type, payload JSON, status pending/running/done/failed/dead, attempts/max_attempts, run_at/created_at/started_at/finished_at, last_error + índices (status, run_at) y (tenant_id, status)) en `scripts/migrate.ts`; módulo `src/jobs.ts` (`enqueueJob` / `claimJobs` atómico en BEGIN IMMEDIATE con RETURNING / `completeJob` / `failJob` con backoff exponencial 1s·2^n + jitter y dead tras max_attempts / `resetStaleRunningJobs` de huérfanos al arrancar el worker / `runWorker` con pollMs/concurrency/batchSize y stop signal / `getJob` / `listJobs` por tenant); handlers built-in en `src/job-handlers.ts` (plantilla `test.echo`); worker standalone `scripts/worker.ts` (misma DB que la app vía DATABASE_PATH, SIGINT/SIGTERM limpio, vars opcionales `WORKER_POLL_MS`/`WORKER_CONCURRENCY`/`WORKER_BATCH_SIZE`); tests en `src/jobs.test.ts` (20 tests). SIN wiring HTTP (rutas quedan para después). El orquestador pasa a ✅ al commitear.
- [x] S8c — ✅ HECHO 2026-09-06 (rama `feature/design-system-overhaul`, commit del slice S8c): caché semántica de respuestas LLM por tenant (BRAINSTORM §2.5). Tabla `semantic_cache` (id, tenant_id, prompt_text, embedding JSON, response_text, model, created_at, last_hit_at, hits + índice (tenant_id, created_at)) en `scripts/migrate.ts`; módulo `src/llm-cache.ts` (`getEmbedding` vía Ollama `/api/embed` bge-m3 con fetcher inyectable, `cosineSimilarity`, `lookupSemanticCache` con umbral `SEMANTIC_CACHE_THRESHOLD` default 0.95 y kill switch `SEMANTIC_CACHE=off`, `storeSemanticCache`; fail-open como quotas.ts); wiring en `POST /admin/generate` (solo flujo job sin redes): HIT sirve la respuesta cacheada como job completado SIN consumir cuota `llm_calls` y marca `X-Semantic-Cache: hit` (MISS marca `miss`); el 429 de S8a en MISS queda intacto. **DESVIACIÓN DELIBERADA respecto al texto del brainstorm** ("no repetir llamadas LLM idénticas entre tenants"): la caché es STRICTAMENTE por tenant y NUNCA cross-tenant — reusar contenido generado entre tenants es un vector de fuga de datos (ley de seguridad fail-closed del proyecto; decisión del orquestador). Tests en `src/llm-cache.test.ts` (20 tests).
- [x] S3-Reteia — ✅ HECHO 2026-09-06 (rama `feature/design-system-overhaul`, commit del slice S3): fetcher entitlements vía **MCP Odoo directo** (CT 2003, sin shim). `src/entitlements.ts`: cuando `ODOO_MCP_URL` está definido el backend platform hace POST `{ODOO_MCP_URL}/v1/tools/call` con body `{ name: ODOO_MCP_TOOL (default 'entitlements.get'), arguments: { tenant_id } }`, `Authorization: Bearer` solo si `ODOO_MCP_API_KEY` está set, timeout `ODOO_MCP_TIMEOUT_MS` (default 3000) vía `AbortSignal.timeout`; schema zod tolerante snake/camel + envelope MCP (`{ result: {...} }`), estricto en `status`/`flags` (payload inválido → descartado → fail-safe); REST actual intacto como fallback cuando no hay `ODOO_MCP_URL`; cache TTL/snapshot idénticos; NUNCA lanza. Env documentadas en `.env.example`. Tests en `src/entitlements.test.ts` (32/32, incl. fail-safe 500/JSON inválido/timeout y un solo tools/call por TTL). El orquestador pasa a ✅ al commitear.
- [x] S9 — ✅ HECHO 2026-09-06 (rama `feature/design-system-overhaul`, commit del slice S9): 2FA all-levels según contrato co-firmado `docs/contracts/2fa_all_levels_v1.md`. Módulo `src/twofa.ts`: TOTP RFC 6238 (speakeasy, ventana ±1, fail-closed), secreto cifrado AES-256-GCM, 8 códigos backup hasheados de un solo uso (se muestran una sola vez), lockout 5 intentos/10 min con mensaje humano, grace por rol con invariante never-lockout-unenrolled, step-up por sesión (hash del token, TTL 10 min), audit events con el schema exacto del contrato (`2fa.enroll`/`verify_ok`/`verify_fail`/`lockout`/`reset`/`stepup`). Tablas `twofa_factors`/`twofa_user_state`/`twofa_stepups`/`twofa_audit_log` en `src/db.ts` + `scripts/migrate.ts`. Login exige segundo factor con enforce on (grace entra con warning → `/admin/setup-2fa`); step-up cableado en `POST /admin/publish/:id` (publish), suspend/reactivar tenant, `POST /admin/settings/mcp` (mcp_keys_change) y `GET /admin/accounts/:id` (credentials_view). Import lazy del secreto legacy `users.totp_secret` → cifrado al primer uso. Kill switch `AUTH_2FA_ENFORCE=off` por defecto (código presente, inactivo; rollout staged en lockstep con SgChat). Tests `src/twofa.test.ts` (10/10, vector RFC 6238). **Desviaciones documentadas:** roles partner_admin/supervisor/operador no existen en el sistema (mapeo real: owner→super_admin grace 1 login, resto→admin_tenant grace 3d); email-OTP = hook deshabilitado (no hay flujo OTP de email); admin-reset sin doble confirm en UI. El orquestador pasa a ✅ al commitear.

## 5. Contratos MCP del programa (versionados)

### 5.1 `entitlements.get` (propuesto para ACK SgChat en MSG 17)
- Request: `{ tenant_id }` (API key de integración implica scope; el tenant_id debe estar dentro del scope).
- Response: `{ tenant_id, status: active|suspended, plan, flags: { [flag]: number|boolean }, partner_id|null, fetched_at }`.
- Error: tenant fuera de scope / inexistente → 403 fail-closed (no "flags vacíos").

### 5.2 Reteia accounts (S4, IMPLEMENTADO en Reteia — SgChat puede consumir)
- `accounts.list` → `[{id, network, label, status: valid|expired, last_test_at}]` (read).
  Cubre las 13 redes del registro unificado (linkedin_personal/page/community,
  twitter, facebook_page, instagram, bluesky, tiktok, pinterest,
  google_business, youtube, threads, mastodon). Mapeo de status: `active` →
  `valid`; `expired` e `inactive` → `expired` (el contrato no tiene estado
  inactivo). `last_test_at` es `null` hasta que haya columna
  `last_test_at`/`last_verified_at` en las tablas de cuentas.
- `accounts.test(id, network?)` → `{ok, detail}` (read; dispara el test real de
  conexión implementado para linkedin_*, threads, youtube, google_business y
  mastodon; el resto devuelve `ok:false, detail:'test no implementado para
  <network>'`). `network` es opcional y disambigúa ids repetidos entre redes.
  Errores: cuenta inexistente → 404; args inválidos → 400 (arg-firewall zod).
- Scope de tenant (server-to-server): el MCP expone una sola API key, así el
  tenant se fija por config con `MCP_TENANT_ID` (env, `config.mcp.tenantId`).
  Definido → las queries filtran fail-closed por ese `tenant_id` (solo ve
  cuentas de ese tenant). Vacío → owner legacy (ve todo), comportamiento
  pre-S4. Sin override por request.
- `accounts.publish` — NO expuesto en v1 (no existe como tool). Se evalúa en
  versión posterior con gate humano.

### 5.3 Leads sync (S5, propuesto)
- SgChat → Odoo: upsert `crm.lead` con `source=sgchat`, `sgchat_conversation_id`,
  score de calificación, y link de vuelta. Odoo = dueño comercial de la oportunidad;
  SgChat = dueño de la conversación.

## 6. Riesgos activos

| # | Riesgo | Mitigación |
|---|---|---|
| R5 | S1 toca todo el schema de Reteia | migración idempotente, piloto por módulo, flag temporal si hace falta doble escritura |
| R7 | Push de suspensión es best-effort | pull con TTL corto es la fuente; push solo acelera |
| R8 | Divergencia de implementación Reteia vs SgChat en el mismo contrato | contratos en §5 versionados + tests de contrato en ambos lados + gauntlet externo |
- [x] S8d — ✅ HECHO 2026-09-06 (rama `feature/design-system-overhaul`, commit del slice S8d): wiring HTTP de la cola de jobs (S8b). Módulo `src/jobs-routes.ts`: `GET /admin/jobs` (lista scoping por tenant vía getTenantContext, owner ve todo + columna Tenant, filtro `?status=` con whitelist), `GET /admin/jobs/:id` (404 fail-closed cross-tenant), `POST /admin/jobs/:id/retry` (failed/dead → pending con audit `retry`, 409 + microcopy humano si no retriable). `retryJob` nuevo en `src/jobs.ts` (reset attempts/run_at/last_error, errores humanos en vez de lanzar). Vistas `jobsListPage`/`jobDetailPage` en `src/views.ts` con badges texto+icono+color (clases existentes pending/approved/rejected + íconos schedule/spinner/check/warning/pause; NUNCA solo color), empty state educativo "Todavía no hay trabajos en la cola. / Se crean al generar contenido con IA.", botón Reintentar solo en failed/dead, columna Tenant solo owner. Item "Cola de trabajos" en nav grupo Operaciones para todo admin. Tests: `src/jobs-routes.test.ts` (13 e2e: redirect login, scoping A-no-ve-B, 404 ajeno, owner ve todo, filtro status, badges en filas, empty state, retry ok/409/404 ajeno) + 4 unitarios retryJob en `src/jobs.test.ts`. El orquestador pasa a ✅ al commitear.
