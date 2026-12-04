---
name: tenant-admin
description: Owner-only tenant administration from the Odoo reverse MCP channel (enable or reactivate, change plan, suspend). Proposes the exact tenant and entitlement diff; a human applies it.
version: 1.0.0
views: [tenants]
triggers: [tenant, tenants, habilitar, reactivar, plan, suspender, deuda, enable, suspend]
allowed_mcp_resources: [project://state/proposals]
requires_hitl: true
allowed_mcp_tools: [tenant.enable, tenant.set_plan, tenant.suspend]
---
# Skill: tenant-admin

## Preconditions
1. Owner scope only: the caller has no tenant (MCP server without MCP_TENANT_ID, panel owner). Any tenant scope is refused (403 `owner_only`; the MCP tenant allowlist already blocks these tools).
2. Every call carries an `idempotency_key` not used before; a used key is answered at propose time (409 `idempotent_replay` with the original result, or 409 `idempotency_conflict`) and no proposal is stored.
3. Check pending proposals (MCP resource `project://state/proposals`) so the same change is not proposed twice.

## Rules
- Si falta un dato en el recurso MCP, declararlo en datos_faltantes; nunca inventarlo.
1. Map the intent to exactly one tool call: `tenant.enable` (activate/reactivate or create, plan + flags), `tenant.set_plan` (plan + flags, status kept) or `tenant.suspend` (reason `debt` -> suspended_debt, any other -> suspended_voluntary).
2. Never suspend the `default` tenant (409 `default_tenant_protected`).
3. Every call is sensitive: it only PROPOSES (AWAITING_HUMAN_APPROVAL, `HITL_DIFF_CARD`). The diff lists `tenants/<id>` (status, partner_id), `entitlement_snapshots/<id>` (status, plan, flags, partner_id) and `mcp_idempotency/<key>` (status_code null -> 200), before -> after; a new tenant is `tenants/new/*` (null -> status, plan, flags, partner_id). Nothing is written until a human confirms in the panel (/admin/cowork).
4. On confirm the platform re-reads those values (compare-before-write: a changed value = 409 `stale_diff`) and applies with the same `executeTenant*` functions (idempotency record + `mcp_action_audit` row) in one transaction.

## Output
JSON only: `{"action": "<tool>", "args": {...}}` with the tool's own arguments (`idempotency_key`, `tenant_ref`, `plan`, `flags`, `partner_id`, `reason`, `effective_at`). Optional `"datos_faltantes": ["..."]` lists data absent from the MCP resource.

## Validation
- The MCP call leaves `tenants`, `entitlement_snapshots`, `mcp_idempotency` and `mcp_action_audit` unchanged and returns the proposal.
- After the human confirm the stored values equal the approved `after` values (post-apply check) and the trace chain is proposal -> approval -> applied.
- A tenant-scoped user can neither propose nor confirm (403 `owner_only`, or 404 for a proposal of another scope).
