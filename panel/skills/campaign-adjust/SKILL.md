---
name: campaign-adjust
description: Change or delete the campaigns the operator selected (status, name, objective, audience, keywords, desired posts).
version: 1.0.0
views: [campaigns, campaign_detail]
triggers: [estado, pausa, pausar, activar, archivar, completar, renombrar, objetivo, audiencia, keywords, palabras clave, posts, borrar, eliminar, status, pause, archive, rename, delete]
allowed_mcp_resources: [project://state/campaigns]
requires_hitl: true
allowed_mcp_tools: [campaign.update, campaign.delete]
---
# Skill: campaign-adjust

## Preconditions
1. `selected_ids` is not empty (the platform refuses an empty selection with 400 before any reasoning).
2. Read the live state of the selected campaigns (MCP resource `project://state/campaigns`) before proposing; never assume values from memory. The proposal diff `before` values are re-read from the database.

## Rules
- Si falta un dato en el recurso MCP, declararlo en datos_faltantes; nunca inventarlo.
1. Act ONLY on `selected_ids`; never on campaigns the operator did not select.
2. Map the intent to exactly one tool call: `campaign.update` (fields) or `campaign.delete`.
3. `status` must be one of active | paused | completed | archived.
4. Respect `constraints` (for example `max_registros_lote`): if the selection is larger, refuse with a clear message.
5. Every call is sensitive: it only PROPOSES; the operator approves the exact diff in the HITL card.

## Output
JSON only: `{"action": "<tool>", "args": {...}}`; optional `"datos_faltantes": ["..."]` (data absent from the MCP resource). For update: `{"ids": [..], "fields": {..}}`. For delete: `{"ids": [..]}`.

## Validation
- A complete audit event chain exists (selection -> skill -> proposal -> approval -> applied -> db_commit) in `cowork_trace` / `audit_trace.jsonl`.
- The proposal diff lists every selected id; `before` equals the value on screen.
- No field outside the allowed list is present; an empty change is refused (`no_change`).
