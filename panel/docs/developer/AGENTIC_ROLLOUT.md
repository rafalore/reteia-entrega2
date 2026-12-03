---
title: Agentic Runtime Rollout Plan (CW-94)
description: Feature-flag rollout order, monitoring and rollback for the agentic runtime (goals, triggers, autonomy levels). No deploy is part of this plan; it starts from a fully green gauntlet and ships behind flags, one surface at a time.
audience: private
tags: [developer, agentic, rollout, feature-flags, cw-94]
last_verified: 2026-09-16
status: draft
---

# Agentic Runtime Rollout Plan (CW-94)

Scope: the agentic runtime surface built in CW-89 → CW-94 (epic CW-89):
declarative run graph (orchestrator v2), goals with plan wizard (CW-92),
triggers (CW-93) and the CW-94 hardening (queue drain, critic wiring,
cross-tenant isolation, gauntlet + metrics).

**This plan does not include a deploy.** Everything below ships behind
feature flags that are OFF by default; rolling out means enabling surfaces
deliberately, per tenant, in the order below.

## Exit criteria from CW-94 (all verified)

- Full suite green: `bun test` (gauntlet included, ~150 ms for
  `bun test src/gauntlet/`), `bunx tsc --noEmit` clean.
- Gauntlet: happy path E2E passes, **pass^4 = 4/4** consecutive runs
  (`runPassK` over the full scenario, `src/gauntlet/agentic-gauntlet.test.ts`).
- Stress: FIFO drain order, budget pause + resume replay, in-flight abort,
  cross-tenant isolation (`src/gauntlet/agentic-stress.test.ts`).
- Auto-approval metric sanity-checked against real runs
  (`src/agents/agentic-metrics.test.ts`).

## Rollout order (one surface at a time)

1. **`agentic_runtime`** (the module toggle, default OFF — no preset turns it
   on). Enable for one pilot tenant. Exercise: create a goal, generate the
   plan, execute a plan whose last step is `report` (no `publish`). Expected:
   run completes, goal closes, notifications only on pause reasons.
2. **Human-in-the-loop closure** (prerequisite before any `publish` plan is
   used for real): **resolved in CW-96.** The approval screen exists: the
   bandeja at `GET /admin/agentic/approvals` (menu **Agentes → Aprobaciones**)
   lists every paused gate tenant-scoped, with approve/reject (reason
   required on reject), manual artifact edit and resume
   (`POST /admin/agentic/goals/:id/resume`). Cross-tenant access is fail-closed
   (404). Step 2 of the rollout order is unblocked.
3. **Triggers, one type at a time** (each has its own flag, all default OFF):
   `agentic_trigger_webhook` → `agentic_trigger_schedule` →
   `agentic_trigger_inbox` → `agentic_trigger_rss`. Start each type at
   **autonomy level 0** (event parked until manually confirmed in the trigger
   detail page), then raise to level 1 after the event history looks right.
4. **Autonomy level 2 (opt-in, per trigger).** Demotes internal tool approvals
   (`tool_mcp`, `fetch_rss`, `wait_until`) to `on_guardrail_fail`. `publish`
   and `approval_gate` stay human-always at every level. Enable only with a
   deny-list configured and after the auto-approval metric stabilizes.

## Monitoring

- **Tables:** `agent_runs` (status per run: `completed | paused |
  awaiting_human | aborted`), `workflow_events` (append-only audit log:
  `agentic.node_started/completed/fail/abstain/reflect` with per-run `seq`),
  `trigger_events` (fired/awaiting_confirmation/confirmed/denied/blocked_budget/
  error), `approval_memory` (human decisions), `tenant_budgets` (period
  consumption).
- **Metrics from code:** `autoApprovalRate(tenantId)`
  (`src/agents/agentic-metrics.ts`) — fraction of approval-gated node
  completions without human intervention. Interpretation: 0.0 during pilot
  (everything gated is human-closed), trending up only via level-2 triggers;
  a sudden jump without a level change means gates are being skipped —
  investigate. `runPassK` is the release gate for changes to this surface:
  any modification must keep pass^4 at k.
- **Notifications:** every pause/escalation already writes a deduped
  notification (what happened + how to resume). Watch the bell on the pilot
  tenant: a growing queue of `awaiting_human` runs with no closures means the
  human loop is the bottleneck.

## Rollback

Every surface is independently switchable: turn the module or trigger-type
flag back OFF and new runs stop being created/enqueued immediately. In-flight
runs are unaffected (they finish or pause under their own guardrails); queued
goals simply wait for the flag again — no data migration, no schema change.
For a full stop, `clearFeatureOverrides` + module OFF returns the panel to
the pre-agentic state.

## Known debts (explicit, in priority order)

1. ~~**Approval UI for HITL gates.**~~ **Resolved in CW-96:** the bandeja
   (`GET /admin/agentic/approvals` + resolve/edit/resume routes,
   `src/agents/approvals.ts` + `src/agentic-routes.ts`) covers listing,
   approve/reject with reason, manual artifact edit and resume, all
   tenant-scoped and fail-closed. The user guide documents it
   (`docs/guides/AGENTIC_RUNTIME.md`, "La bandeja de aprobaciones").
2. **Per-flow gate configuration UI.** Choosing *which* steps gate
   (`approval: always | on_guardrail_fail`), escalation thresholds and critic
   checklists still requires editing the goal plan JSON; the bandeja only
   covers acting on gates once they fire. The approval HTTP surface is
   internal (panel routes), not a public API for external operators.
3. **Run/attempts view in the goal detail page.** The goal page shows
   dialogue + plan + execute, not the run log; today the audit trail is read
   from `workflow_events`.
