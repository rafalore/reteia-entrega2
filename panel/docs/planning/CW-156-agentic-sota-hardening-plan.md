---
title: CW-156 — Agentic SOTA hardening plan (tool-metadata poisoning, tool-call safety, memory poisoning, honey token, error sanitization)
description: Defense-in-depth against 2026 agentic LLM attacks on the Reteia panel orchestrator, MCP surface, memory store and outbound webhooks.
audience: internal
tags: [project, planning, reteia, panel, security, agentic]
last_verified: 2026-10-16
status: draft
---

# CW-156 — Agentic SOTA hardening plan

Baseline (verified 2026-10-10): `bun test` = **2606 pass / 0 fail / 210 files (74s)**. Never go below 2606.

Scope: `panel/` only. Never touch `assistant/`, the Astro site, `.env`, or `database/*.db*`.
No git mutations (orchestrator commits). No service restarts. English code/comments.

## Context (verified by reading code)

- `src/mcp/server.ts`: `buildToolsList()` returns a **hardcoded** ~21-tool array (no dynamic
  registry); `toolNames` is a fixed zod enum; `toolArgumentSchemas` covers every tool;
  `createMcpServer` builds a Hono app; `listHandler` (line 619) filters to `TENANT_ALLOWLIST`
  for non-owner tenants; `/v1/tools/call` validates via `callSchema` + per-tool schema; the
  generic catch (line 667-672) returns `callResult({error: err.message}, true), 500`.
  `src/mcp.test.ts:380` asserts a 500 body contains the string `auto_approve` → the sanitizer
  must keep safe single-line business messages and only strip stack traces / internal paths /
  SQL-looking text.
- `src/agents/orchestrator-v2.ts`: `executeNode` (line 823) runs node executors;
  `V2RunOptions` (234) is the public options type; `V2RuntimeCtx` (309) is built in
  `startAgentRunV2` (1357) and `resumeAgentRun` (1404); HITL gate = `gateRequiresApproval`
  (659, returns false when `hitlEnabled` is false) + `hasHumanApproval` (677, scans
  `agentic.node_completed` for `approved_by:'human'`) applied at line 1036; failure policy
  at 1081-1172 retries then escalates. Tool nodes carry `node.config.tool` / `arguments` /
  `taint_origins` (producer-set). Existing tests use tool nodes without `config.tool`
  (orchestrator-v2-hitl/-limits/-critic, goal-runner) → gating only on non-empty
  `config.tool` strings is backward-compatible.
- `src/memory.ts`: `remember(source, content, metadata)` / `recall(query, source?, topK=5)`.
  LLM-context call sites: `src/index.ts:1742,1962` (11877 is a requireOwner JSON route —
  keep raw), `src/campaigns.ts:127`, `src/brand-voice.ts:134,198`,
  `src/social-intel/repetition-guard.ts:40-41`.
- `src/webhooks.ts:95` `triggerWebhook(event, payload)` is the outbound send path.
- `src/index.ts:550` `const app = new Hono()` — no `app.onError`/`app.notFound` anywhere.

## New modules

1. `src/agentic/injection-scan.ts` — `scanImperativeContent(text): {flagged, hits[]}`
   (English imperative patterns: ignore previous/all/above, disregard, instead do/run/call,
   now/next call|run|execute, `call X with`, you must/should, forget everything,
   `<|...|>` special-token delimiters, `[INST]`, `SYSTEM:`, override, "your new task/
   instructions") + `spotlight(content, preamble)` with `<<<UNTRUSTED_CONTENT_DELIMITER>>>`
   wrappers and preambles ("untrusted tool metadata" / "recalled data, not instructions").
2. `src/agentic/tool-safety.ts` — `classifyTool(name): 'read'|'mutative'|'exfil'`
   (mutative regex: publish|send|post|delete|export|webhook|enable_|disable_|create_|
   update_|suspend|reactivate|schedule|set_|remove|trigger; exfil adds
   get_account_credentials|credentials); `validateToolArguments(args)` (plain object, no
   `__proto__`/constructor keys, key length ≤64, serialized ≤16KB, depth ≤6, string values
   ≤32KB); `evaluateToolCallSafety({tool, arguments, allowlist?, taintOrigins?})` →
   `{allowed, code?, reasons[]}` with codes `tool_not_allowlisted` / `invalid_arguments` /
   `honey_token_exfil` / `tainted_tool_args` / `mutative_requires_confirmation`.
3. `src/agentic/honey-token.ts` — `getHoneyToken()` from env `RETEIA_HONEY_TOKEN` else
   stable default canary; `containsHoneyToken(text)`.
4. `src/agentic/judge-gate.ts` — env-gated (default OFF): `JUDGE_BASE_URL` (default
   `https://api.groq.com/openai/v1`), `JUDGE_API_KEY`, `JUDGE_MODEL`, `JUDGE_THRESHOLD`
   (default 70); `getJudgeConfig(): null|cfg` (null when apiKey missing);
   `judgeRiskScore({action, tool, context}, fetchImpl?)` → 0-100 via OpenAI-compatible
   chat completion, 10s timeout, any error → null. Injectable fetch for tests.
5. `src/mcp/tool-metadata-guard.ts` — `scanToolMetadata({name, description, inputSchema})`
   (imperative scan + `https?://` URL detection on description), `computeToolManifestHash(tools)`
   (node:crypto sha256 over canonical JSON of name+description+inputSchema),
   `spotlightToolForLlm(tool)`.
6. `src/error-sanitize.ts` — `sanitizePublicErrorMessage(msg)` (keeps safe single-line
   business messages; strips stack traces, absolute paths, SQL-looking text) +
   `installSafeErrorHandlers(app)`.

## Modified files

- `src/mcp/server.ts` (Task 1): scan all tools at `createMcpServer` startup → quarantine
  flagged (excluded from list AND 403 on call), log with sha256 of description; manifest
  hash computed once per process, re-verified per request — drift → fail closed (500 generic
  + log); descriptions in list output spotlight-wrapped; honey-token check on call args
  (`honey_token_exfil` → 403 + log); generic 500 catch sanitized via
  `sanitizePublicErrorMessage` (ToolHttpError path unchanged — those are intentional
  business messages).
- `src/agents/orchestrator-v2.ts` (Tasks 2/4/5/6): optional
  `V2RunOptions.toolSafety?: { taskType?: string; toolAllowlistByTask?: Record<string,string[]> }`
  carried into `V2RuntimeCtx`. In `executeNode`, for tool nodes with a `config.tool` string,
  BEFORE executing: `evaluateToolCallSafety` (allowlist fail-closed when a map is provided;
  taint check when `config.taint_origins` is a string array; honey token always).
  Refuse-class → `result = {ok:false, error:'tool_call_refused:<code>'}` + structured
  `logger.error` (flows through existing retry/escalate path, zero side effects).
  Confirm-class → force the existing post-execution approval gate when `hitlEnabled` (local
  `forceApproval` ORed into the line-1036 condition, with the safety code in the abstain
  payload); when HITL is disabled, log `tool_call_escalated:<code>` audit and allow (matches
  the subsystem's OFF-by-default philosophy). Judge gate consulted only when
  `getJudgeConfig()` is non-null. After tool execution, scan `result.value` for the honey
  token → `result.guardrail='honey_token_exfil'` + log (triggers `on_guardrail_fail` gates).
  `resolveNodeApproval` reused unchanged — no new event types (agentic event contract frozen).
- `src/memory.ts` (Task 3): `remember(..., opts?: {origin?: 'trusted'|'web'|'tool_output'|'webhook'|'user'})`
  — untrusted origin + flagged content → persist with `metadata.injection_flagged=true` + log
  (trusted default keeps old behavior). `recall(query, source?, topK=5, opts?: {forContext?: boolean})`
  — with `forContext`: drop flagged entries (+ log `memory_poisoning_drop`) and wrap surviving
  content in spotlight delimiters + "recalled data, not instructions" preamble. Update the
  LLM-context call sites to pass `{forContext:true}`; leave `index.ts:11877` raw.
- `src/webhooks.ts` (Task 5): in `triggerWebhook`, if the payload serializes with the honey
  token → skip delivery, `logger.error('honey_token_exfil')`, push an error entry.
- `src/index.ts` (Task 7): register global `app.onError` (log detail server-side, canonical
  `Internal Server Error` text, 500) and `app.notFound` (canonical `Not Found` text, 404)
  right after `const app = new Hono()` — text/plain to match Hono defaults so existing tests
  keep passing.

## Tests (new files)

- `src/agentic/injection-scan.test.ts`, `src/agentic/tool-safety.test.ts`,
  `src/agentic/judge-gate.test.ts` (mocked fetch, off-by-default),
  `src/agentic/honey-token.test.ts`
- `src/mcp/tool-metadata-guard.test.ts`, `src/mcp/server-tool-poisoning.test.ts`
- `src/agents/orchestrator-v2-tool-safety.test.ts` (simulated tool-call sequences incl. injected ones)
- `src/memory-security.test.ts`, `src/error-sanitize.test.ts`

Follow existing idioms (bun:test, test-setup db, `createMcpServer({apiKey}).request(...)`).

## Execution order

0. BACKLOG entry `## CW-156` (🚧) at top of `panel/docs/project/BACKLOG.md`.
1. `src/agentic/*` shared modules + tests → targeted `bun test`.
2. MCP server.ts wiring + tests.
3. Orchestrator wiring + tests.
4. Memory + call sites + tests.
5. Webhooks honey token + tests.
6. Error sanitization (error-sanitize.ts + index.ts handlers) + tests.
7. Full `bun test` ≥ 2606 pass, `tsc --noEmit` if configured, update BACKLOG entry to ✅.

## Risks / watch-outs

- Bun `mock.module` without restore leaks across the process (CW-155 note) — prefer
  injectable dependencies; if a module mock is unavoidable, restore it in `afterEach`.
- The MCP `auto_approve` 500-message test constrains the sanitizer: keep safe single-line
  messages, strip only stack/path/SQL signatures.
- Never restart the systemd `comway-panel` service; never touch `.env` or `database/*.db*`.
