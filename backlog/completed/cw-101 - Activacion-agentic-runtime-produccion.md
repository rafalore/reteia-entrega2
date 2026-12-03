---
id: CW-101
title: 'Activación de agentic_runtime en producción (con smoke test HITL)'
status: Done
assignee: []
created_date: '2026-09-16 22:52'
updated_date: '2026-09-16 23:10'
labels:
  - operations
  - agents
  - production
milestone: in-progress
dependencies:
  - CW-100
ordinal: 100000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Tercera ronda aprobada por el owner: activar el módulo premium `agentic_runtime` (modo agentes autónomos) en producción, con configuración conservadora (solo el runtime general; ningún trigger; sin subir niveles de autonomía) y validación del pipeline de punta a punta sin efectos externos.
<!-- SECTION:DESCRIPTION:END -->

## Resultado

**Mecanismo de activación (verificado en código):**
- `agentic_runtime` es el único módulo con default-OFF real (`src/agents/runtime-feature.ts:31`: solo prende con `getFeatureOverride('agentic_runtime') === true`). Los 4 triggers (`agentic_trigger_webhook/schedule/inbox/rss`) tienen la misma semántica default-OFF.
- El toggle de Configuración → Módulos (`PUT /admin/api/modules/:feature`, `src/modules-routes.ts:72`) persiste una fila en `feature_overrides` (tabla global, sin tenant_id; misma semántica para toda la instalación). Para default-OFF, activar escribe override ON explícito.
- La activación se hizo con el INSERT equivalente a `setFeatureOverride('agentic_runtime', true)` (upsert por feature), efecto idéntico al toggle de la UI.

**Pasos ejecutados (2026-09-16 ~22:56 local):**
1. Backup fresco: `~/backups/panel-db-pre-agentic-runtime-20260916-2256.db` (copia binaria de `panel/database/panel.db`).
2. `feature_overrides`: INSERT `agentic_runtime=1` (única fila de la tabla).
3. `systemctl --user restart comway-panel.service` (reinicio que también aplica el código CW-100 del hashtag bank; el código viejo ya no puede escribir en la tabla nueva del banco).
4. Verificaciones post-restart:
   - `systemctl --user is-active` → active.
   - `GET /health` → 200, `GET /admin/login` → 200.
   - `GET /admin/agentic` sin sesión → 302 a login (con el flag OFF hubiera dado 403 de módulo deshabilitado; el 302 confirma el gate habilitado).
   - `GET /admin/api/modules` (con sesión owner): `agentic_runtime state=on hasOverride=true`; los 4 triggers `state=off hasOverride=false` (default conservador intacto).

**Smoke test seguro (sin publicar nada externo):**
- Sesión owner minteada vía `createSession` (script efímero; JWT de 8h, no se persistió nada más).
- Goal creado desde el wizard (`Smoke test T2 runtime (sin publicar)`, preset conservador, tenant `default`).
- Plan guardado a mano con un único paso `report` (sin `publish`): el plan es JSON validado y el humano manda sobre él.
- Ejecución disparada (`POST /admin/agentic/goals/:id/execute`): corrida `7779bdf2-6f23-4014-902e-45277df3c6cb` **completed** en ~7s; goal `94f6cbc6-d8e8-44ad-98ef-5610bbd7203b` en `done`. Eventos `workflow_events`: plan → node_started(llm) → node_completed con `result_ref` al blackboard. El artefacto en `blackboard_entries` es un reporte real generado por el LLM.
- Bandeja `GET /admin/agentic/approvals` → 200 (vacía, correcto: ningún paso frenó).

**Estado final de la activación:**
- Activo: solo `agentic_runtime` (decisión explícita persistida).
- Apagados (sin override, default-OFF): `agentic_trigger_webhook`, `agentic_trigger_schedule`, `agentic_trigger_inbox`, `agentic_trigger_rss`.
- Autonomía: goals creados con preset **conservador**; ningún trigger creado; `publish` y `approval_gate` siempre frenan en humano (contrato §9, independiente del nivel). Nada se auto-publica.

**Salvedades:**
- Los overrides de módulos son globales (no por tenant): la activación aplica a toda la instalación, coherente con el diseño actual (`feature_overrides` sin `tenant_id`).
- El goal de smoke queda en la base como evidencia (`done`, tenant `default`); no se borró para no tocar datos de prod.
- `panel/docs/chat-feedback.json` sigue modificado en el working tree y sin commitear (regla de la casa).
