---
id: CW-108
title: 'Gestión de tenants por agentes: tenant-tools con guardrails y HITL + deuda docs:validate + e2e chatbot'
status: Done
assignee: []
created_date: '2026-09-17 10:20'
updated_date: '2026-09-17 10:20'
labels:
  - agents
  - tenants
  - hitl
milestone: in-progress
dependencies:
  - CW-106
ordinal: 108000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Los goals autónomos pueden gestionar empresas (tenants) con 6 tools, espejo de CW-106: creación, suspensión y reactivación siempre frenan en la bandeja de aprobaciones; la instalación propia (`default`) es intocable; aislamiento fail-closed entre tenants. Cierre además de la deuda de `docs:validate` (Fase 1) y del e2e del chatbot de documentación.

**Código nuevo `panel/src/agents/tenant-tools.ts` (~345 líneas):**
- `TENANT_TOOL_NAMES`: `list_tenants`, `tenant_get`, `create_tenant`, `update_tenant`, `suspend_tenant`, `reactivate_tenant`.
- `tenantRisk`: create/suspend/reactivate = protected; list/get/update = standard.
- `runTenantTool(tool, args, opts?: {tenantId?, approvedBy?})`: operan sobre `src/tenants.ts` (mismo mecanismo que el ABM manual, sin sistema paralelo). Protected sin `approvedBy` = propuesta `{__kind:'tenant_proposal', action, args, risk:'protected', requires:'human_approval', applied:false}` con guardrail `tenant_change_requires_human_approval`, SIN efecto. Con `approvedBy` aplica vía `createTenant`/`setTenantStatus`/`updateTenant` + `logger.info`.
- Reglas: suspend de `default` = deny dura inmediata (sin propuesta); `update_tenant` solo metadata (name/partner_id) y rechaza con error que remite a suspend/entitlements si vienen `status`/`plan`/`limits`; aislamiento fail-closed (corrida no-owner solo ve/toca su propio tenant; cross-tenant = error "Aislamiento"); baseline mínimo al crear: NO toca `feature_overrides` (toggles globales por instancia), la activación progresiva sigue en Configurar → Módulos / wizard.
- `applyTenantProposal(runId, nodeId, tenantId, approvedBy)` con try/catch sobre `getBlackboardEntry`.

**Integración:**
- `panel/src/agents/goal-runner.ts`: case `tool_mcp` — bloque análogo al de service tools pasando `{ tenantId: ctx.tenantId }`; docstring actualizado.
- `panel/src/agentic-routes.ts`: resolve route — tras `applyServiceProposal`, bloque `tenantApplied` (mismo patrón: si !ok → redirect error sin resolver; si aplicó → `audit(c,'approve_tenant_change','agent_run',runId, ...)`).

**Tests:** `panel/src/agents/tenant-tools.test.ts` nuevo — 16 pass / 0 fail: dispatch por nombre, clasificación de riesgo, aislamiento, propuesta-sin-efecto vs aplicación con approvedBy, validación de slug, default intocable, update solo metadata, y flujo e2e completo (plan tool_mcp con `approval:'always'` → run awaiting_human → bandeja expone propuesta → applyTenantProposal crea → resumeGoal → goal done). `test-state.test.ts`: conteo 160→161 (regla CW-102).
- `panel/src/docs-chat.test.ts`: describe e2e HTTP nuevo — POST `/admin/docs/chat` con sesión real (cookie session + doble submit CSRF `csrf_token`/`x-csrf-token` + TOTP resuelto, mismo patrón que tenant.test.ts): "¿qué es la bandeja de aprobaciones?" cita AGENTIC_RUNTIME; "¿pueden los agentes crear tenants?" cita TENANT_AGENTS; "¿cómo activo funciones?" cita MODULOS/SERVICIOS_MINIMOS. Usuario de prueba creado y borrado en el describe (re-ejecutable).

**Docs 1:1:**
- Guía nueva `panel/docs/guides/TENANT_AGENTS.md` (audience user, tuteo): qué hacen las 6 tools, reglas de seguridad (propuestas → bandeja, default intocable, aislamiento), baseline mínimo con link single-source a SERVICIOS_MINIMOS. Indexada en `INDEX.md` (94) y `ROUTE_MAP.md` (fila `/admin/tenants*`, help topic `tenants`).
- `panel/src/help.ts`: topic `tenants` (categoría Plataforma) + `CONTEXTUAL_HELP` para `/admin/tenants` y `/admin/tenants/new`.
- Wizard `panel/src/wizards/modules.ts`: ayuda llana en `main_goal` (activación progresiva, sin reiniciar nada).
- `panel/src/views.ts` `tenantFormPage`: tarjeta de ayuda en el alta (baseline mínimo + link al wizard y a la guía).
- Deuda: `last_verified` agregado al front-matter de `docs/project/BRAINSTORM-agentic-product.md` (Fase 1) → `bun run docs:validate` en 0 errores (386 con front-matter, 626 links, 34 mermaid).

**No tocado (contratos FROZEN):** goals.ts, orchestrator-v2.ts, triggers.ts. No commiteados (working tree): `panel/docs/chat-feedback.json`, `panel/src/ads.ts`.

**Verificación:** suite completa 1811 pass / 0 fail (+19 vs 1792 baseline), 161 archivos; `bunx tsc --noEmit` 0 errores; `bun run docs:validate` OK. Commits: 81b72ba (código), 628c41a (docs), 20d805f (deuda docs:validate). Push origin/main hecho. Sin deploy (lo hace el owner).
<!-- SECTION:DESCRIPTION:END -->
