---
id: CW-106
title: 'Agentes proponen activar/desactivar funciones: service-tools con guardrails y HITL'
status: Done
assignee: []
created_date: '2026-09-17 07:20'
updated_date: '2026-09-17 07:20'
labels:
  - agents
  - modules
  - hitl
milestone: in-progress
dependencies:
  - CW-105
ordinal: 106000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Los goals autónomos pueden proponer cambios de funciones del panel vía 4 service tools, con guardrails por riesgo y aplicación solo tras aprobación humana (HITL) para lo protegido.

**Código nuevo `panel/src/agents/service-tools.ts` (~310 líneas):**
- `SERVICE_TOOL_NAMES`: `list_services`, `service_status`, `enable_service`, `disable_service`.
- Clasificación de riesgo (`serviceRisk`): core (los 8 del núcleo) → intocable; desconocido → null; protegido (premium o DEFAULT_OFF: agentic_runtime, 4 triggers, video_generation, ai_image_editor, employee_advocacy, influencer_crm, sgchat_integration, api_access, paid_reports, ads, white_label) → requiere humano; resto → estándar.
- `runServiceTool`: core = error sin efecto; protegido sin `approvedBy` = `{ok:true, value:{proposal, applied:false}, guardrail:'service_change_requires_human_approval'}` SIN efecto (el nodo frena con `approval:'always'` en el plan); estándar o protegido-con-aprobación = aplica con misma semántica que modules-routes (disable=`setFeatureOverride(f,false)`, enable=DEFAULT_OFF?`setFeatureOverride(f,true)`:`deleteFeatureOverride(f)`) + logger.info.
- `applyServiceProposal(runId,nodeId,tenantId,approvedBy)`: lee la propuesta del blackboard y la aplica. try/catch alrededor de `getBlackboardEntry` (necesario: `runBelongsToTenant` tira TypeError con runId inexistente).

**Integración:**
- `panel/src/agents/goal-runner.ts`: case `tool_mcp` — si `ctx.config.tool` es service tool → `runServiceTool(tool, ctx.config.arguments ?? ctx.config.inputs)` con try/catch, resultado mapeado a V2NodeResult propagando `guardrail`/`error`; si no, stub exacto `{ok:true, value:{tool, result:null}}`. Docstring actualizado.
- `panel/src/agentic-routes.ts`: en la resolve route, si decision==='approve' → `applyServiceProposal(...)`; si aplica con error → redirect con error y NO resuelve; si aplica → `audit(c,'approve_service_change','agent_run',runId, ...)`. Actor: `user.username`.

**Tests:** `panel/src/agents/service-tools.test.ts` nuevo — 19 pass / 0 fail, incluye flujo completo de integración (plan tool_mcp con approval 'always' enable_service sobre `agentic_trigger_schedule` → run awaiting_human → `listPendingApprovals` expone la propuesta en artifact → applyServiceProposal aplica → override true → resolveNodeApproval + resumeGoal → completed). `test-state.test.ts`: conteo de test files 159→160 (regla CW-102: todo test file debe pertenecer a un sector; `src/agents/*` ya resuelve a sector agents).

**No tocado (contratos FROZEN):** goals.ts, orchestrator-v2.ts, triggers.ts.

**Verificación:** suite completa verde (ver CW-107/backlog de cierre para número final); `bunx tsc --noEmit` 0 errores.
<!-- SECTION:DESCRIPTION:END -->
