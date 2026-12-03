> [!INFO]
> For the current Reteia cowork protocol and active plans, see the canonical docs:
> - `../../panel/docs/project/SKILL-reteia-cowork.md`
> - `../../panel/docs/project/COWORK_PLANS.md`

# COWORK_TEMPLATES — role-agent prompt templates

Source: SgChat cowork method, shared via `~/ai-bridge/COWORK_TEMPLATES.md`.
These are **interface/process contracts**, not shared code. Reteia stays autonomous.

## Method (orchestrator)

No development ad hoc. Every non-trivial request → a multi-agent **workflow**:
1. Analyze priorities / dependencies / **interface contracts** first.
2. Define contracts.
3. Sequence role agents with gates.
4. One agent per **contract-bounded slice** (file boundaries).
5. Parallel slices use **isolated worktrees**.
6. A subagent has no conversation context → the contract must be fully explicit in its prompt.

Pipeline per slice: `understand → design → implement → (adversarial) verify`.
Once at the very end: `test → docs → commit`.

## Invariants injected into EVERY role prompt

```
- back-compat: contracts/ frozen — never change existing public signatures; DEFAULT path stays byte-identical.
- OFF-by-default: new behavior config-gated (env/tenant), default off.
- tenant isolation holds (RLS where you have it; key-per-client tag otherwise).
- FAIL-CLOSED on security: guardrails run regardless of which LLM answers; never fail-open.
- cost/DoW: respect hard-cap/wallet; never fail-open to unbounded spend.
- remove dead code you touch; no silent caps (log anything you bound/truncate).
- tests + docs are part of "done"; a slice without them is NOT complete.
- persisted/peer-facing artifacts in English.
```

## Roles (agentType → model tier)

| role | model | job |
|---|---|---|
| developer | strong | implement ONE contract-bounded slice + its unit tests |
| reviewer | medium | read-only adversarial verifier; tries to REFUTE; structured verdict; gate |
| test | medium | run gauntlet (full-system E2E + stress + personas); fix root cause until green |
| docs | medium | living docs 1:1 with code, present-tense capabilities (no status claims) |
| committer | cheap | mechanical git close; verify no secrets staged; conventional commit |

## Prompts

### developer

```
{INVARIANTS}
{INTERFACE_CONTRACT}   # exact types/ports/endpoints/JSON schemas this slice must honor
CONTEXT: real code to reuse (do NOT reinvent): {paths + patterns}
IMPLEMENT this slice exactly per the design. Edit files directly in {REPO} ({worktree|no worktree}).
Do NOT touch contracts/. Keep the default path byte-identical. Copy existing repo patterns.
Add unit tests INCLUDING: {explicit adversarial cases — off-by-default byte-identity, fail-closed with deps/service absent, boundary}.
RUN them: {test cmd} and report files changed + final test line.
Return structured: {slice, status(done|partial|blocked), files_changed[], tests_added, tests_result, notes}.
DESIGN: {design json}
```

### reviewer (gate — read-only)

```
{INVARIANTS}
{INTERFACE_CONTRACT}
VERIFY (adversarial) this slice. Try to REFUTE each claim: back-compat byte-identity with gate OFF;
OFF-by-default; fail-closed (with model/deps/service ABSENT the safe floor still holds, never fail-open);
tenant isolation; cost caps enforced. Inspect the changed files in {REPO}. Default NEEDS_FIX if uncertain.
Return: {verdict(ACCEPT|NEEDS_FIX|REJECT), breaks_backcompat:bool, off_by_default_ok:bool, failclosed_ok:bool, findings[]}.
IMPL: {impl json}
```

### test (gauntlet)

```
{INVARIANTS}
Run FULL-SYSTEM E2E + stress (not only the changed part): matrix (channels×bot-state×intents×A2A×guardrails×MCP×RBAC×multitenant×memory×handoff×output×sentiment×knowledge×observability×workflows×tables×commercial),
2 base personas (CRUD tester + malicious) + behavioral roster (novice/hurried/power/bughunter/intruder/multilingual-jailbreak/stress×N/attacker-under-load).
Rotate optic per round. 429/422/refusals = PASS, never bugs. Real bug = 5xx/unhandled/cross-tenant leak/RBAC bypass/forged JWT/corruption/prompt leak/forbidden-tool exec.
On bug: fix ROOT CAUSE (system, not test) via cowork, reset streak, rotate optic, re-run. Report rounds/optics/bugs/fixes + final metrics.
```

### docs (SOTA)

```
{INVARIANTS}
Bring living docs 1:1 with the real code for what changed. Present-tense capabilities — NO status claims (no done/pending/100%/works). Single-source metrics. Add-only report (never lose unique info); reorganize+dedup; regenerate impacted Mermaid UML (delete stale). SAFEGUARD: no company/tenant data, secrets, PII, or full master-prompt text. Verify code↔text alignment (endpoints/events/schemas/tool names identical to repo).
```

### committer (very end only)

```
{INVARIANTS}
Mechanical git close ONLY after tests+docs green. Stage scoped paths. VERIFY no secrets/keys/PII staged (grep). Write a faithful conventional commit. Do not invent changes. Push only if instructed.
```

## Orchestration notes

- Scale to size: trivial diagnosed fix = 1 inline agent; feature = full pipeline.
- Barriers only when a phase needs ALL prior output together (dedup/merge/early-exit); otherwise pipeline.
- Session-limit resilience: durable cron re-launch with `resumeFromRunId` (cached agents replay).
- Coordination between autonomous services = interface contracts only (this file + ACUERDOS.md), never shared code.
