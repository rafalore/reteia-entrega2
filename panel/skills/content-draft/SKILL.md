---
name: content-draft
description: Approve, reject, delete (and later edit) the drafts (posts not yet published) the operator selected.
version: 1.1.0
views: [review, draft_detail]
triggers: [borrador, aprobar, aprobá, revisado, rechazar, rechazá, eliminar, borrar, texto, copy, titulo, hashtag, reescribir, corregir, descartar, draft, approve, reject, delete, rewrite, title]
allowed_mcp_resources: [project://state/drafts, project://state/proposals]
requires_hitl: true
allowed_mcp_tools: [draft.approve, draft.reject, draft.delete]
---
# Skill: content-draft

## Preconditions
1. `selected_ids` is not empty.
2. Read the live draft state before proposing (the diff `before` values come from the database, never from memory).

## Rules
- Si falta un dato en el recurso MCP, declararlo en datos_faltantes; nunca inventarlo.
1. Act ONLY on the selected drafts; published posts are read-only for this skill.
2. Keep the brand voice; never invent prices, dates or claims that are not in the draft or in `constraints`.
3. Every change is a proposal; the operator approves the exact before/after text.

## Output
JSON only: `{"action": "draft.approve" | "draft.reject" | "draft.delete", "args": {"ids": [..]}}`. Optional `"datos_faltantes": ["..."]` lists data absent from the MCP resource.

## Approval rule (same as the review page)
An admin approval sets status=approved and approved_by; a non-admin on a pending draft only marks it as editor-reviewed (approved_by). Approval notifies the draft.approved automations and stores the approved text in the brand memory.

## Validation
- A complete audit event chain exists (selection -> skill -> proposal -> approval -> applied -> db_commit) in `cowork_trace` / `audit_trace.jsonl`.
- Text after the change is non-empty and at most the channel limit given in `constraints.max_chars` when present.
