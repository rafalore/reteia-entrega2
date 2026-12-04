# Entrega 2 — Co-Work Real ("Zero Blind Buttons") · Reteia

The AI is the reasoning center of the panel: **no button changes data behind the agent's back**.
The human selects and asks; the agent picks the skill, builds a typed action and **proposes an exact diff**;
only an explicit human approval applies it. Every step lands in a verifiable trace.

## Verify everything with one command

```bash
cd panel
bun install
bun run test:entrega2       # Gandalf tests T1-T4 + MCP + ratchet + contracts + tenant isolation + browser e2e (downloads Chromium)
bun run evidence:entrega2   # regenerates docs/cowork/PRUEBA_1..4_*.md, TRACE_SAMPLE.json, audit_trace.sample.jsonl from real runs
bun run trace:export        # exports the whole trace to audit_trace.jsonl + verifies the sha256 chain
bun run llm:chain           # prints the active AI provider chain (no keys)
```

Fresh machine without Chromium system libraries: run once `bunx playwright install --with-deps chromium` (needs root).

Technical report (Spanish, 20 pages): `docs/cowork/Informe_Entrega2_Reteia.pdf` (also `.docx` and Markdown source `docs/cowork/INFORME_ENTREGA2.md`).

No real credentials: `.env.example` only. Tests build an isolated test DB from the migrations on a clean
clone and never touch the production database.

## Requirement → implementation → test → evidence

| Requirement (consigna) | Pts | Implementation | Automated test | Evidence |
|---|---|---|---|---|
| **Test 1 — Zero blind buttons / agent off** (`MCP_ENABLED=false`) | 30 (elim.) | `src/agent-killswitch.ts` (global middleware: every mutation → 503; every LLM/image/audio/video generation throws) **plus a data-layer guard in `src/db.ts`: with the agent off no business write can complete from any route, method (GET included), `db.exec` script or job**; every background job is skipped while the agent is off and every outbound send/publish/generation function (email, social networks, blog, WordPress, Telegram, Slack, review replies, embeddings, image analysis) refuses first; the flags fail closed (any set value other than an explicit on means off) — only system tables stay writable (sessions, users/2FA and login attempts, rate limits, security/audit logs, the Co-Work trace and proposals, settings, in-panel notifications raised by the login/security flow) so an operator can log in and switch the agent back on; migrated buttons answer 409 `use_cowork` (`src/index.ts`); ratchet `scripts/cowork-ratchet.ts` | `src/agent-killswitch.test.ts`, `src/cowork/gandalf.test.ts` (T1, T1b), `src/cowork/parity.test.ts`, e2e `e2e/cowork-campaigns.e2e.ts` | `docs/cowork/PRUEBA_1_ZERO_BLIND_BUTTONS.md` |
| **Test 2 — Contextual selection + SKILL.md loading** | 25 | Payload `{selected_ids, current_view, human_intent, constraints}` (`src/cowork/contracts.ts`); deterministic router by view + triggers (word-start match), small-model tie-break when two or more skills share a view — the three shipped skills have disjoint views, so routing is deterministic today and the tie-break is exercised by tests (`src/cowork/skills.ts`); 3 skills: `skills/campaign-adjust`, `skills/content-draft`, `skills/social-reply` (progressive disclosure: only the chosen skill body is loaded) | `gandalf.test.ts` (T2: right skill, others not loaded, tool outside the skill → 403) | `docs/cowork/PRUEBA_2_SELECCION_Y_SKILL.md` |
| **Test 3 — HITL brake with exact diff before mutating** | 25 (elim.) | `src/cowork/engine.ts`: `propose` stores the diff (current vs proposed, `AWAITING_HUMAN_APPROVAL`) and **writes nothing**; `confirm` needs `{approved:true, diff_sha256}` from a human session (`approved:false` cancels: `CANCELLED_BY_HUMAN`), re-reads the values (409 if changed), applies in one transaction and returns an **RFC 6902 JSON Patch**; HITL card in the UI (`public/js/cowork.js`). MCP can only **propose** (`cowork.propose`), never approve | `gandalf.test.ts` (T3), `src/cowork/hardening.test.ts`, `src/mcp/cowork-mcp.test.ts`, e2e (Approve / Reject in a real browser) | `docs/cowork/PRUEBA_3_FRENO_HITL_DIFF.md` |
| **Test 4 — End-to-end traceability** | 20 | `cowork_trace` (`src/cowork/store.ts`): selection → skill → proposal → approval → applied → db_commit (`db_commit_hash`, proposal `COMMITTED`), one `trace_id`, per-tenant sha256 chain covering the timestamp (`hash_v` 2), append-only (triggers); `GET /admin/cowork/trace/:id` returns events + chain check; exportable to `audit_trace.jsonl` (`bun run trace:export`, rows verbatim so a third party can recompute every link; tested in `src/cowork/trace-export.test.ts`); the MCP entry path traces the same selection → skill → proposal chain as the UI | `gandalf.test.ts` (T4), `src/cowork/evidence.test.ts` | `docs/cowork/PRUEBA_4_TRAZABILIDAD_Y_MULTI_IA.md`, `audit_trace.sample.jsonl` |
| **Test 4 — Multi-provider engine with fallback** | (20) | `src/llm.ts`: Ollama, Groq, OpenRouter, **Hugging Face**, OpenAI-compatible; automatic cascade on 429/timeout; order from `.env` `LLM_FALLBACK_CHAIN` (`bun run llm:chain` shows it); small/fast model per role via `COWORK_ROUTER_CONFIG_ID` / `COWORK_PLANNER_CONFIG_ID` (panel LLM config ids; deterministic default if no model answers); providers configured **only in `.env`** (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `HF_TOKEN`, Ollama in `FALLBACK_CHAIN`) join the cascade too | `src/llm-fallback-chain.test.ts` + `src/llm*.test.ts` | `docs/cowork/PRUEBA_4_TRAZABILIDAD_Y_MULTI_IA.md` (measured: Ollama off → Groq 429 → OpenRouter answers) |
| Skill anatomy, preconditions and constraints | — | frontmatter `views`, `triggers`, `allowed_mcp_tools`, `allowed_mcp_resources`, `requires_hitl` (enforced: a skill without it is not loaded); the planner's output schema is the enum of the skill's tools; the planner reads the allowed resources (live state of the selected records) before proposing; sections Preconditions / Rules / Output / Validation; `selected_ids` min 1; `before` always re-read from the DB; UI constraints (`max_registros_lote`) enforced server-side (400 `constraint_violation`) | `src/cowork/hardening.test.ts` | — |
| **Every other button (risk-tiered agent mediation)** | — | `src/cowork/legacy-trace.ts` + `/admin/*` mediation middleware (`src/index.ts`): before ANY handler runs, the agent layer records the structured intent `{selected_ids, current_view, human_intent}` and its policy decision; sensitive routes (delete / send / test-send / reply / publish / retry / revoke / suspend / reset-2fa / cancel / clear; external-effect verbs anywhere in the path: publish (incl. `POST /admin/publish/:id`), push, boost, toggle-status, deploy, hide, share, launch; routes that send without such a verb: mailing A/B launch and winner, bulk email schedule, launch/bulk-schedule confirm, ads queue processing, test emails/notifications, outbound webhooks, advocacy share-now; mounted on `/admin/*` and `/advocacy/*`; and **every HTTP DELETE**) go to the generic HITL gate `src/cowork/legacy-gate.ts` (also **every HTTP DELETE, PUT and PATCH**; JSON bodies are kept and replayed as JSON) (record snapshot + request payload, human approves the exact diff; compare-before-write also hashes the full row, hidden columns included, then the ORIGINAL handler runs once with a single-use token); low-risk writes are approved by policy, traced before and after; `COWORK_HITL_ROUTES` escalates any route to human approval | `src/cowork/legacy-gate.test.ts`, `gandalf.test.ts` T4b, e2e | `bun run test:cowork-ratchet` → census of the real route table: **blind 0** |
| Human approvals queue | — | `/admin/cowork`: every pending proposal (UI, planner, MCP `create_draft` / `schedule_post` / `social_reply`) with its exact diff; Approve / Reject bound to `diff_sha256`. An AI client can never self-approve: MCP `social_reply auto_approve` only works as an explicit owner standing authorization (`COWORK_ALLOW_STANDING_APPROVAL=1`, off by default). The owner-only `tenant.*` MCP tools (Odoo provisioning channel, disabled unless listed in `MCP_ALLOWED_TOOLS`) only **propose** too: typed actions `tenant.enable|set_plan|suspend` (`src/cowork/tenant-actions.ts`, skill `skills/tenant-admin/SKILL.md`) return a `HITL_DIFF_CARD` with the exact before -> after of `tenants`, `entitlement_snapshots` and `mcp_idempotency`; the human confirm applies them via `executeTenant*` (idempotent, audited in `mcp_action_audit`); a tenant user can neither propose nor confirm (`src/mcp/tenant-actions.test.ts`) | `src/cowork/queue.test.ts` | — |
| Human-decision buttons (approve / reject on review queues and agent workflows) | — | They ARE the human approval step of an existing review flow; mediated and traced like every other write | `gandalf.test.ts` T4b | `human_decision` in the ratchet output |
| Device / hardware layer (sensors, OCR, printers) | — | **Not applicable**: Reteia drives no physical devices | — | — |
| MCP server: Resources + typed Tools | — | `src/mcp/server.ts`, `src/mcp/streamable-http.ts`: `resources/list|read` (`project://state/campaigns`, `drafts`, `inbox`, `proposals`, `activity`; one implementation shared with the skill planner: `src/cowork/resources.ts`); tools with zod schemas (TypeScript equivalent of Pydantic) | `src/mcp/cowork-mcp.test.ts` | — |
| `AGENT_BOOTSTRAP.md` | — | `AGENT_BOOTSTRAP.md` at the repository root (symlinked as `panel/AGENT_BOOTSTRAP.md`) | — | — |
| ≥ 2 `SKILL.md` | — | `skills/*/SKILL.md` (3) | `gandalf.test.ts` T2 | — |
| JSON contracts | — | `contracts/generated/cowork-*.v1.schema.json` (generated from zod) | `bun run contracts:check` | — |

## No function lost

Every migrated button keeps its effects (webhooks, automations, brand memory, role rules);
`src/cowork/parity.test.ts` fails if a migrated route loses one. The generic gate runs the original handler
unchanged after approval. Tenant isolation is intact (`bun run test:tenant-scope`, `src/db-tenant-scope.test.ts`).

## Architecture

```
UI (selection + intent) ─► /admin/cowork/intent ─► skill (view + triggers; SLM on ties)
                                                      │ only that SKILL.md enters the context
                                                      ▼
                               typed action (zod) ─► propose(): exact diff, nothing written
                                                      ▼  HITL card (before | after)
                          human: confirm {approved:true, diff_sha256} | reject
                                                      ▼
                     re-read (409 if changed) ─► 1 transaction ─► JSON Patch to the UI
                 every step ─► cowork_trace (sha256 chain, append-only)
Agent off (AGENT_ENABLED/MCP_ENABLED=false, either one) ─► every mutation (incl. OAuth callbacks) 503, no generation.
```

Technical detail for agents and developers: `AGENT_BOOTSTRAP.md`.
