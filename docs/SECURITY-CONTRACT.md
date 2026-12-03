# Security Contract — Comway AI systems (assistant + panel)

> Normalized 2026-10-12 after cross-audit advisory from SgChat/CT-1013 (red-team).
> One contract, same style as the dev contract: each system owns its fixes,
> the contract only fixes the INTERFACE (what "protected" means per class).
> Ref: `skills/comway-defense/SKILL.md` (single source of truth for posture).

## Contract

A change is "security-complete" only if, for each applicable class below,
it ships with: (1) the defense in the enforcing path (not observe-only),
(2) a regression test that asserts the block (payload original intact),
(3) a backlog entry. New behavior ships OFF-by-default and byte-identical
when off, unless the contract says fail-closed.

### Class 1 — Forwarded-header trust
Honor `X-Forwarded-Proto/For/Real-IP` ONLY from a trusted-peer allowlist
(default-deny; loopback always trusted). Untrusted peer → socket IP/scheme.
### Class 2 — Tenant isolation
Every object query filters by tenant for READS **and** WRITES (WITH CHECK ==
USING equivalent). Cross-org principals (partner claims) tested explicitly.
### Class 3 — Webhook ingress
HMAC fail-closed in prod over the RAW body, timing-safe, per-tenant secret,
timestamp tolerance + replay dedupe. Missing/invalid → 401.
### Class 4 — SSRF / egress
Allowlist default-deny + DNS re-resolve at fetch time + redirects re-validated
per hop + block loopback/link-local/metadata/private/ULA ranges + timeouts +
response caps.
### Class 5 — Perimeter ENFORCE
Rate-limit per ip+user/tenant with burst; 429/503 with Retry-After;
/health exempt; login throttled; intrusion-ban feeding fail2ban.
### Class 6 — OFF-by-default gates
New behavior behind a flag, byte-identical when off; fail-closed everywhere else.
### Class 7 — Secrets
Config endpoints never return secret values or ciphertext — has_* presence
only; AES-256-GCM at rest; write-only form fields (empty = keep).
### Class 8 — BOLA / IDOR / mass-assignment
object-exists → 404 before authz leak; RBAC per role; strict schema on bodies
(unknown keys → 422); central 4xx, never 5xx on bad input.
### Class 9 — Canaries
Planted sentinels (session canary, fake config block, RAG sentinel doc,
agentic honey token) so any leak is PROVABLE, not guessed.

## Status snapshot (2026-10-12)

| Class | assistant | panel |
|---|---|---|
| 1 Forwarded headers | ✅ loopback-gated IP+XFP (CW-158/162) | ✅ trusted-proxy allowlist + XFF right-to-left (CW-159) |
| 2 Tenant isolation | N/A single-tenant (documented) | ✅ central helpers + 5 getters scoped (CW-163); sweep ongoing |
| 3 Webhook ingress | N/A no webhooks | ✅ HMAC raw-body fail-closed + replay dedupe (CW-159) |
| 4 SSRF/egress | ✅ egress.ts re-resolve + hop re-validation (CW-162) | ✅ ssrf-guard TOCTOU pin + outbound asserts (CW-159/163) |
| 5 Perimeter | ✅ IP+session limits, Retry-After, login throttle (CW-162) | ✅ composite key + burst (CW-163); fail2ban filter pending (host) |
| 6 OFF-by-default | ✅ | ✅ |
| 7 Secrets | ✅ write-only admin forms; at-rest = host disk (accepted) | ✅ write-only + AES-GCM; 3 HTML echoes closed (CW-163) |
| 8 BOLA/mass-assign | ✅ allowlists, authz-first, 422 | ✅ + MCP zod strict (CW-163); tenant sweep ongoing |
| 9 Canaries | ✅ session canary + fake config + RAG sentinel (CW-157/162) | ✅ agentic honey token (CW-156) |

## Debt register
- assistant: IP-pin of socket in egress (lookup-check only, 80/20), D12 rolling history summary, widget safeUrl test.
- panel: rate-limit tenant key is 'anon' pre-auth (structure ready), slack_webhook_url re-render, getCampaignById wizard scope, tenant sweep beyond 5 getters, fail2ban filter/jail commit (host).
- Both: promoted regressions live next to code (`redteam2-*`, `cw163-*`, `egress.test.ts`); when CT-1013 red-team confirms a finding, its payload becomes a regression test before the fix is called done.
