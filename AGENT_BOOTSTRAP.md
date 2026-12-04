# AGENT_BOOTSTRAP — Reteia Co-Work (Zero Blind Buttons)

Read this before changing anything that writes data. It is the contract between the UI, the agent and the data.
The application lives in `panel/`: every path below is relative to `panel/` (also reachable as `panel/AGENT_BOOTSTRAP.md`).

## Principle
No button writes behind the agent. The human selects, states an intent, and approves; the agent interprets,
loads the matching skill, reads state through typed tools/resources and PROPOSES an exact diff.
Only an explicit human approval applies it.

```
UI selection ──intent──> /admin/cowork/intent ──> skill router (view + triggers, SLM on ties)
   {selected_ids, current_view,                    │  progressive disclosure: only that SKILL.md body
    human_intent, constraints}                     ▼
                                     planner -> ONE allowed tool call (typed action, zod)
                                                   ▼
                                     propose(): exact diff, AWAITING_HUMAN_APPROVAL, nothing written
                                                   ▼  HITL card in the UI (before | after) = MCP Elicitation
                         human: confirm {approved:true}  |  reject
                                                   ▼
                  compare-before-write (409 stale_diff) -> one transaction -> RFC 6902 JSON Patch to the UI
   states: AWAITING_HUMAN_APPROVAL -> APPROVED -> COMMITTED | CANCELLED_BY_HUMAN | CONFLICT | FAILED | EXPIRED
   every step -> cowork_trace (per-tenant sha256 hash chain, append-only), ending in db_commit (db_commit_hash)
```

## Files
| what | where |
|---|---|
| kill-switch (agent off => every mutation 503, no generation) | `src/agent-killswitch.ts` |
| contracts (zod; JSON Schema in `contracts/generated/cowork-*.v1.schema.json`) | `src/cowork/contracts.ts` |
| proposals + trace tables, hash chain | `src/cowork/store.ts` |
| action registry, propose / confirm / reject | `src/cowork/engine.ts` |
| typed actions (campaign.update, campaign.delete) | `src/cowork/actions.ts` |
| skill router + planner | `src/cowork/skills.ts` |
| runtime skills | `skills/<name>/SKILL.md` |
| HTTP routes | `src/cowork/routes.ts` |
| UI bar + HITL card | `src/views.ts` `coworkBar()`, `public/js/cowork.js` |
| MCP resources + `cowork.propose` + `cowork.mediate_write` | `src/mcp/server.ts`, `src/mcp/streamable-http.ts` |
| acceptance tests (Filtro Gandalf T1-T4) | `src/cowork/gandalf.test.ts`, `src/mcp/cowork-mcp.test.ts`, `src/agent-killswitch.test.ts` |
| blind-route ratchet | `scripts/cowork-ratchet.ts` (`bun run test:cowork-ratchet`) |

## Rules for agents and developers
1. A new mutation = a new typed action in `src/cowork/actions.ts` (`schema`, `preview` with exact before/after, `current`, `apply`) + its tool name in the `tools:` list of the skill that may use it. Never a new direct-write route.
2. Migrating a legacy button: point the UI to a `data-cowork-action` button and make the old route answer `problem(c, 409, ..., { code: 'use_cowork' })`; then `bun run scripts/cowork-ratchet.ts --update` (the count only goes down).
3. The agent may PROPOSE through MCP (`cowork.propose`); nothing approves through MCP. Approval is a human session action (the HITL brake = MCP Elicitation: the server pauses AWAITING_HUMAN_APPROVAL and asks the human for a structured confirmation of the exact diff). Legacy writes are tiered by `classifyWrite` (`src/cowork/gate-paths.ts`): a POST is mediated (MCP tool `cowork.mediate_write`, class + redacted payload in the trace, no card) ONLY if it matches a named class in `LOW_RISK_WRITE_CLASSES`; anything unmapped goes to the HITL gate (fail-closed). Add a route to a class only if it has no external effect and no privilege/credential/billing change; check with `bun scripts/cowork-ratchet.ts --classes`.
4. Skills: frontmatter `name, description, version, views, triggers, allowed_mcp_tools, allowed_mcp_resources, requires_hitl` (R2.5); body = Purpose, Preconditions, Rules + exact JSON output schema (incl. optional `datos_faltantes`), Validation. Keep bodies short; they are loaded only when chosen.
5. Tenant isolation: every action reads/writes with `ctx.tenantId`; the data layer also scopes by-id statements.
6. Secrets: never in prompts, skills, traces or `.env.example`.

## Configuration (.env)
| var | effect |
|---|---|
| `AGENT_ENABLED` (alias `MCP_ENABLED`) | `false` => kill-switch on. Unset => app setting `agent_enabled` (owner switch `POST /admin/cowork/switch`) |
| `COWORK_STRICT` | `0` restores legacy direct routes (emergency only) |
| `LLM_FALLBACK_CHAIN` | provider-family order for the 429/timeout cascade, e.g. `ollama,groq,openrouter,huggingface` |
| `HF_TOKEN`, `HF_MODEL` | Hugging Face Inference Providers family |
| features `cowork_router`, `cowork_planner` | map to a small fast model per feature in the LLM settings page |

## Verify
```
bun test src/cowork src/agent-killswitch.test.ts src/mcp/cowork-mcp.test.ts
bun run test:cowork-ratchet && bun run contracts:check && bun run test:tenant-scope
```
