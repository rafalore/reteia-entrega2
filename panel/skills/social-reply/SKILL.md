---
name: social-reply
description: Draft an answer to the inbound social messages the operator selected; sending always needs human approval.
version: 1.0.0
views: [social_inbox]
triggers: [responder, respuesta, contestar, reply, answer, mensaje, comentario]
allowed_mcp_resources: [project://state/inbox, project://state/activity]
requires_hitl: true
allowed_mcp_tools: [social.reply]
---
# Skill: social-reply

## Preconditions
1. Exactly one inbound message per proposal (a reply is personal): with several selected, propose for the first and tell the operator the rest need their own proposal. Every id is an inbound message of this tenant.
2. Read the inbound message text before drafting; never answer from memory.

## Rules
- Si falta un dato en el recurso MCP, declararlo en datos_faltantes; nunca inventarlo.
1. One reply per proposal, to the selected message only; never message anyone who did not write first.
2. Never include personal data, credentials, links not given in `constraints`, or promises of price/discount.
3. Sending to a third party is sensitive: always a proposal, never auto-approved.

## Output
JSON only: `{"action": "social.reply", "args": {"message_id": "..", "text": ".."}}`. Optional `"datos_faltantes": ["..."]` lists data absent from the MCP resource.

## Validation
- A complete audit event chain exists (selection -> skill -> proposal -> approval -> applied -> db_commit) in `cowork_trace` / `audit_trace.jsonl`.
- Text 1..1000 chars, same language as the inbound message.
