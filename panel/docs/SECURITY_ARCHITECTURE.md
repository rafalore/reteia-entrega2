---
title: Security Architecture Manual
description: Stub — la copia canónica y mantenida vive en docs/developer/SECURITY_ARCHITECTURE.md.
audience: internal
tags: [security, stub]
last_verified: 2026-09-04
status: deprecated
---
> ⚠️ **Documento movido.** La versión canónica y mantenida es [developer/SECURITY_ARCHITECTURE.md](/admin/docs/developer/SECURITY_ARCHITECTURE.md). Esta página es un stub que conserva el link para no romper referencias existentes.

## Aislamiento por tenant en la capa de datos (GNORM N35, 2026-11-28)

Hallazgo medido: un usuario del tenant A abría `/admin/twitter/:id` de una cuenta del tenant B (200 con datos).
Las funciones `getXById(id)` de `src/db.ts` no filtraban por tenant y ~115 rutas las usaban sin control.

Corrección central (equivalente SQLite de Row Level Security de Postgres), en `src/db.ts` + `src/tenant-scope.ts`:

| Fase | Qué hace |
|---|---|
| 1. Lecturas por id | 98 getters: `WHERE id = ? AND (? IS NULL OR tenant_id = ?)` con el tenant del request (AsyncLocalStorage que arma `requireAuth`). Fila de otro tenant = no encontrada (404). |
| 2. Inserciones | Un `INSERT` en una tabla con `tenant_id` que no lo incluye se estampa con el tenant del request en la misma llamada (como `DEFAULT current_setting('app.tenant_id')`). |
| 3. Cambios por id | `UPDATE t SET ... WHERE id = ?` y `DELETE FROM t WHERE id = ?` (parámetros posicionales) sólo afectan filas del tenant del request. |
| 4. Cualquier SQL por id (N36) | Todo `SELECT`/`UPDATE`/`DELETE ... WHERE id = ? [AND ...] [ORDER BY/LIMIT ...]` preparado en cualquier módulo, sobre una tabla con `tenant_id`, recibe el filtro (`get/all/run/values/iterate`). Se excluyen `OR` en el WHERE, `JOIN` y subconsultas. Con parámetros con nombre y un tenant activo, falla cerrado (error). `belongsToOtherTenant` lee sin alcance a propósito para responder 403. |
| 5. Listados y cambios masivos (N39) | Todo `SELECT`/`UPDATE`/`DELETE` de una sola tabla con `tenant_id`, con o sin `WHERE`, se reescribe a `WHERE tenant_id = ? AND (<where>)` con el tenant del request. Las decisiones se toman sobre una copia enmascarada del SQL (`maskSql`: literales y comentarios en blanco), con chequeo de paridad de parámetros (fail-closed). Formas no soportadas (JOIN, subconsulta, UNION, CTE, `UPDATE ... FROM`, parámetros con nombre) quedan registradas en `unscopedTenantStatements`. Desde N42 los JOIN se filtran por el alias de la tabla principal y las subconsultas por la consulta de afuera; `bun run test:tenant-scope` (`scripts/tenant-scope-audit.ts`) falla si su cantidad supera la línea base (41, 2026-11-28). Prueba de caja negra A268: 2 tenants sintéticos, 362 rutas GET, 0 fugas. |
| 6. Prueba en CI (A280, N47) | `src/tenant-bola-probe.test.ts` siembra filas marcadas de dos tenants en todas las tablas con `tenant_id` (ids fijos) y, con la sesión del tenant A, pide cada ruta GET de `/admin` por los ids de B y cada listado; un 200 con el marcador de B rompe el build. Con `PANEL_TENANT_STRICT_READS=0` detecta 107 rutas (control de sensibilidad). |
| 7. 404 en escrituras ajenas (N54) | Un `UPDATE`/`DELETE` por id que no cambió filas y cuyo id no existe en el tenant del request (fila de otro tenant o inexistente: misma respuesta, sin oráculo de existencia) marca el request (`markCrossTenantDenied`, `src/tenant-scope.ts`); `requireAuth` responde 404 en vez del redirect del handler. Una fila propia que no cumplió otra condición conserva la respuesta normal. |

- El dueño (tenant `NULL`) y el código fuera de un request (jobs, CLI, webhooks) no se filtran, igual que antes.
- Encendido por defecto. Apagado de emergencia `PANEL_TENANT_STRICT_READS=0` solo fuera de producción: con `NODE_ENV=production` se ignora y el filtro sigue activo.
- Sentencias que el reescritor no puede limitar (UNION, `UPDATE ... FROM`, JOIN no limpio, etc.) quedan registradas en `unscopedTenantStatements` y, dentro de un request de tenant, **fallan cerradas** (lanzan error en `get/all/run/values/iterate`); la única excepción es la allowlist exacta `TENANT_SAFE_UNSCOPED` (`src/db.ts`).
- No hace falta migrar datos: el censo de las 163 tablas con `tenant_id` (2026-11-28) mostró que sólo hay usuarios en `default` más el dueño; los `NULL`/`''` existentes son por diseño (`users` del dueño, `feature_overrides` globales, `twofa_audit_log`).
- Tests: `src/db-tenant-scope.test.ts`. Revisión adversarial: kimi, APPROVE en la ronda 3.
- Pendiente: consultas con `JOIN`, subconsultas u `OR`, y SQL ejecutado con `db.exec`/`db.run`, no pasan por la capa; se auditan aparte.

## Co-Work / Zero Blind Buttons (GNORM CW1-CW10, 2026-12-02)

- **Kill-switch** (`src/agent-killswitch.ts`): with `AGENT_ENABLED=false` (alias `MCP_ENABLED`, or app setting `agent_enabled=false`) every request other than GET outside the login/2FA/owner-switch allowlist answers `503 agent_disabled`, and every generation entry point (LLM, image, audio, video) throws before calling a provider.
- **HITL** (`src/cowork/engine.ts`): sensitive changes are typed actions. `propose` stores the exact diff (`AWAITING_HUMAN_APPROVAL`) and writes nothing; `confirm` needs `{approved:true}` from a human session, re-reads current values (compare-before-write, `409 stale_diff`), claims the proposal atomically (no double apply) and applies in one transaction. MCP can only propose.
- **Least agency**: a skill may only call the tools in its `tools:` list (`403 tool_not_allowed`, traced).
- **Audit** (`cowork_trace`): selection -> skill -> proposal -> approval -> applied -> db_commit (`db_commit_hash` = sha256 of the committed state), per-tenant sha256 hash chain, append-only triggers; `GET /admin/cowork/trace/:id` returns the events and the chain check.
- **Migrated buttons** refuse direct writes (`409 use_cowork`); `scripts/cowork-ratchet.ts` keeps the number of blind mutating routes from growing.
- Bootstrap for agents: `AGENT_BOOTSTRAP.md`.
