---
title: Security Architecture Manual
description: This document describes how authentication, authorization, transport, input, content and operational security are implemented in the panel, and how they map to…
audience: developer
tags: [developer, security, architecture, manual]
last_verified: 2026-09-04
status: verified
---
# Security Architecture Manual

> Developer-facing reference for the Reteia / Comway panel security model.

This document describes how authentication, authorization, transport, input, content and operational security are implemented in the panel, and how they map to real-world threats.

---

## Table of Contents

1. [Scope and Assumptions](#1-scope-and-assumptions)
2. [Threat Model (STRIDE-lite)](#2-threat-model-stride-lite)
3. [High-Level Security Flow](#3-high-level-security-flow)
4. [Authentication Flow](#4-authentication-flow)
5. [Authorization and RBAC](#5-authorization-and-rbac)
6. [Session Management](#6-session-management)
7. [CSRF Protection](#7-csrf-protection)
8. [Rate Limiting and Brute-Force Protection](#8-rate-limiting-and-brute-force-protection)
9. [IP Allowlist and Admin Hardening](#9-ip-allowlist-and-admin-hardening)
10. [HTTP Security Headers](#10-http-security-headers)
11. [Guardrails and Content Safety](#11-guardrails-and-content-safety)
12. [License Enforcement Security](#12-license-enforcement-security)
13. [Dependency Vulnerability Scanning](#13-dependency-vulnerability-scanning)
14. [Security Smoke Tests](#14-security-smoke-tests)
15. [OWASP Top 10 2021 Mapping](#15-owasp-top-10-2021-mapping)
16. [Incident Response Checklist](#16-incident-response-checklist)
17. [Security Audit Checklist](#17-security-audit-checklist)
18. [References](#18-references)

---

## 1. Scope and Assumptions

### In scope

- The Hono-based panel backend (`panel/src/`).
- Admin UI routes under `/admin/*`.
- API routes under `/api/*` and webhook routes under `/webhooks/*`.
- Authentication (`auth.ts`), authorization (`rbac.ts`), transport security (`security.ts`), guardrails (`guardrails.ts`) and the license stub (`license.ts`, always active since the license system was removed).
- Dependency auditing (`security-scan.ts`) and security smoke tests (`security-smoke.test.ts`).

### Out of scope

- Physical host security (handled by the operator).
- Network segmentation beyond reverse-proxy / firewall guidance.
- Third-party OAuth provider security posture (Facebook, LinkedIn, etc.).

### Trust assumptions

- The reverse proxy / CDN is trusted for `X-Forwarded-For` only when listed in `TRUSTED_PROXIES`.
- `SESSION_SECRET` and `PANEL_ENCRYPTION_KEY` are kept secret and have at least 16 characters (32+ recommended).
- The operating system protects the SQLite file, `.env` file and backup destinations.

---

## 2. Threat Model (STRIDE-lite)

| Threat | Category | Example | Control |
|---|---|---|---|
| Credential stuffing / brute force | Spoofing / Tampering | Attacker tries common passwords against `/admin/login` | bcrypt cost 12, password policy, rate limiting, brute-force lockout, 2FA (TOTP) |
| Session theft / replay | Spoofing | XSS steals JWT cookie | `httpOnly` `SameSite=Strict` session cookie, CSP nonces, short 8h expiry |
| CSRF | Spoofing | Tricked admin changes roles via form submission | Session-bound double-submit CSRF token |
| Privilege escalation | Elevation of Privilege | Editor deletes users | RBAC with explicit `requirePermission` middleware and least-privilege defaults |
| Mass assignment / injection | Tampering | Extra fields in user creation | Zod input schemas, parameterized SQL |
| Secret leakage | Information Disclosure | API keys exposed in DB dump | AES-256-GCM encryption at rest for secrets and tokens |
| SSRF to internal services | Spoofing | LLM config points to `http://localhost` | `isUrlAllowed` blocks private IPs in production |
| Malicious AI prompts | Tampering | Prompt injection changes system behavior | Multi-layer guardrails (heuristic + model + provider) |
| Dependency exploit | Tampering | Vulnerable npm package in supply chain | `bun audit` + OSV fallback, notifications for HIGH/CRITICAL |
| License bypass | Elevation of Privilege | Reuse license token on another instance | Ed25519-signed token bound to `instance_id` + fingerprint |
| Admin access from untrusted IP | Spoofing | Attacker reaches `/admin` from public IP | `ADMIN_IP_ALLOWLIST` CIDR allowlist |

---

## 3. High-Level Security Flow

```mermaid
flowchart LR
    Client["Browser / API Client"]
    Proxy["Reverse Proxy / CDN"]
    Panel["Hono Panel"]

    subgraph "Request Pipeline"
        H[Security Headers]
        B[Body Size Limit]
        R[Global Rate Limit]
        I[IP Allowlist]
        C[CSRF Check]
        L[License Check]
        A[RBAC AuthZ]
    end

    Client -->|HTTPS| Proxy
    Proxy -->|X-Forwarded-For| Panel
    Panel --> H --> B --> R --> I --> C --> L --> A
    A --> Handler["Route Handler"]
```

Actual middleware order in `src/index.ts` (global `app.use('*'`) unless noted):

1. `securityHeadersMiddleware()` — global.
2. `bodySizeLimitMiddleware()` — global (default 10 MB).
3. `securityMonitorMiddleware()` — global; observes responses and records security events.
4. `globalRateLimitMiddleware()` — global.
5. `adminIpAllowlistMiddleware()` — `/admin`, `/admin/*`.
6. `csrfMiddleware()` — `/admin/*`.
7. `licenseMiddleware` — `/admin/*`.
8. `featureGateMiddleware()` — `/admin/*`.
9. `requirePermission(...)` — per-route or per-router.

---

## 4. Authentication Flow

```mermaid
sequenceDiagram
    actor U as User
    participant F as Login Form
    participant S as Panel Server
    participant D as SQLite DB
    participant A as Authenticator App

    U->>F: POST /admin/login (user, pass, optional TOTP)
    F->>S: submit + CSRF token + honeypot
    S->>S: rate limit by IP (10/min)
    S->>D: load user by username
    S->>S: bcrypt verify password<br/>legacy SHA-256 fallback + migration
    alt password invalid or TOTP invalid
        S->>S: record failed attempt
        S-->>U: 200 login page with error<br/>(brute-force counter incremented)
    else valid credentials and TOTP
        S->>S: createSession() -> JWT + CSRF
        S-->>U: Set-Cookie: session (httpOnly, Strict, Secure)<br/>Set-Cookie: csrf_token
        U->>A: (TOTP already configured)
    end
```

### Password storage

- New hashes use `Bun.password.hash(password, { algorithm: 'bcrypt', cost: 12 })`.
- Legacy SHA-256 hashes are detected by length (64 hex chars) and verified with a constant-time helper. On successful login, the hash is transparently migrated to bcrypt.
- `validatePasswordPolicy()` enforces length, character classes and rejects common passwords.

### 2FA (TOTP)

- Implemented with `speakeasy`.
- New users get `totp_secret = 'PENDING_SETUP'`.
- First login forces QR scan and stores the base32 secret.
- Verification window = 2 periods (~60s tolerance).

---

## 5. Authorization and RBAC

```mermaid
erDiagram
    USER ||--o{ USER_ROLE : has
    ROLE ||--o{ USER_ROLE : assigned_to
    ROLE ||--o{ ROLE_PERMISSION : grants
    PERMISSION ||--o{ ROLE_PERMISSION : included_in

    USER {
        int id
        string username
        string password_hash
        string totp_secret
        string role
    }

    ROLE {
        int id
        string name
        string description
        int is_default
    }

    PERMISSION {
        int id
        string name
        string resource
        string action
    }

    USER_ROLE {
        int user_id
        int role_id
    }

    ROLE_PERMISSION {
        int role_id
        int permission_id
    }
```

### Permission model

- Permissions follow the pattern `resource.action` (e.g. `users.manage`, `posts.publish`, `security.view`).
- `DEFAULT_PERMISSIONS` in `rbac.ts` defines all available permissions.
- `DEFAULT_ROLE_PERMISSIONS` assigns sensible defaults to `superadmin`, `admin`, `editor`, `viewer`, `developer` and `advocate`.
- `system.admin` is a wildcard that bypasses all permission checks.

### Enforcement

```ts
app.use('/admin/users/*', requirePermission('users.manage'));
```

- `requirePermission(...permissions)` reads the `session` cookie, verifies the JWT, loads the user's effective permissions into a `Set`, and checks for any matching permission or `system.admin`.
- Permission names are cached in memory per user ID and invalidated on role/permission changes.

### Audit logging

- `createAuditLog()` writes to `audit_logs` (user, action, resource, resource_id, details, IP, timestamp).
- `audit(c, action, resource, ...)` is a request-scoped helper used by route handlers.

---

## 6. Session Management

- Session cookie name: `session`.
- Format: signed JWT (HS256) with claims `sub`, `username`, `role`, `csrf`.
- Expiration: 8 hours (`setExpirationTime('8h')`).
- Cookie attributes:
  - `httpOnly: true`
  - `secure: true` in production
  - `sameSite: 'Strict'`
  - `path: '/'`
- CSRF token is a separate cookie (`csrf_token`) with `sameSite: 'Lax'` and `httpOnly: false` so JavaScript can read it for AJAX requests.
- Logout calls `deleteCookie(c, 'session')` and `deleteCookie(c, 'csrf_token')`.

---

## 7. CSRF Protection

The panel uses a **session-bound double-submit cookie** pattern.

### Flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server

    S->>S: createSession()<br/>JWT.csrf = random 32 bytes
    S-->>B: Set-Cookie: session=...<br/>Set-Cookie: csrf_token=<same value>

    Note over B: Browser stores csrf_token (non-httpOnly)

    B->>S: POST /admin/users<br/>Cookie: session; csrf_token<br/>x-csrf-token: <same value><br/>_csrf: <same value>
    S->>S: jwtVerify(session) -> extract csrf claim
    S->>S: compare JWT.csrf == cookie.csrf_token == header/_csrf
    alt match
        S-->>B: 200 / redirect
    else mismatch or missing
        S-->>B: 403 "Token CSRF inválido"
    end
```

### Details

- Source of truth: the `csrf` claim inside the signed JWT.
- The same value is sent as a readable cookie (`csrf_token`) and must be echoed back in `x-csrf-token` header or `_csrf` form field.
- Applies to `POST`, `PUT`, `PATCH`, `DELETE` under `/admin/*`.
- Excluded paths: `/admin/login`, `/admin/logout`, `/admin/health-cooldown`, `/health`, and `/admin/review/:id/client-preview`.
- Safe rotation: sessions created before CSRF support get a new `csrf` claim transparently on their first mutating request, without forcing re-login.

---

## 8. Rate Limiting and Brute-Force Protection

### In-memory rate limiter

`checkRateLimit(key, maxRequests, windowMs)` stores counters in a process-local `Map`. Entries expire automatically after the window.

### Per-route limits (`globalRateLimitMiddleware`)

| Prefix | Pattern | Limit | Window |
|---|---|---|---|
| `login` | `^/admin/login$` | 10 | 60,000 ms |
| `admin` | `^/admin(/.*)?$` | 120 | 60,000 ms |
| `api` | `^/api/` | 300 | 60,000 ms |
| `webhooks` | `^/webhooks/` | 60 | 60,000 ms |

The first matching route wins. Responses include:

- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`
- `Retry-After` on 429.

### Brute-force protection

- `recordLoginAttempt(ip, username, success)` writes to `login_attempts`.
- `isLoginBruteForced(ip)` blocks after **5 failed attempts** within **15 minutes** for **15 minutes**.
- When the threshold is crossed, a Slack security alert is fired (`repeated_login_failure`, medium severity).
- `cleanupOldLoginAttempts()` purges attempts older than 30 minutes.

### Limitations

- The store is in-memory and per-process. For multi-instance deployments, place a shared rate limiter (Redis / gateway) in front of the panel.

---

## 9. IP Allowlist and Admin Hardening

### Client IP detection

`parseClientIp()` resolves the real client IP in this priority:

1. `cf-connecting-ip` / `true-client-ip` (trusted CDN headers).
2. `x-forwarded-for` parsed right-to-left, skipping `TRUSTED_PROXIES` entries.
3. `x-real-ip`.
4. Direct socket remote address or Cloudflare Workers metadata.
5. Fallback: `unknown`.

`TRUSTED_PROXIES` accepts IPv4 addresses or CIDR blocks.

### Admin allowlist

- `ADMIN_IP_ALLOWLIST` env variable (comma-separated IPv4 or CIDR).
- Applied by `adminIpAllowlistMiddleware()` to `/admin` and `/admin/*`.
- Empty allowlist = no restriction.
- Non-matching IPs receive 403.

### Additional hardening

- Keep the panel port behind a firewall or VPN.
- Use Nginx/Caddy with TLS termination and HSTS.
- Restrict SSH to key-based auth and disable root login.
- Run the panel as an unprivileged user.

---

## 10. HTTP Security Headers

Set globally by `securityHeadersMiddleware()`:

| Header | Value |
|---|---|
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | Restrictive deny-list for device APIs |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` (production only) |
| `Content-Security-Policy` | `default-src 'self'`; scripts with nonce; inline styles allowed; images from `data:`, `blob:`, `https:`; `frame-ancestors 'none'`; `form-action 'self'`; `upgrade-insecure-requests` |

### Body size limit

- Default 10 MB (`DEFAULT_MAX_BODY_SIZE_BYTES`).
- Checked against `Content-Length` before parsing.
- Returns 413 for oversized payloads.

### Honeypot

- Hidden field name: `website`.
- If filled, login is rejected with a generic error while appearing to succeed visually to the bot.

---

## 11. Guardrails and Content Safety

### Architecture

```mermaid
flowchart TD
    Input["User Prompt / Content"] --> Heuristic["Heuristic Scanner"]
    Heuristic -->|pass| Ollama["Ollama Guard Models"]
    Ollama -->|pass| Remote["Optional Remote Scanners"]
    Remote -->|OpenAI Moderation| A[Block/Pass]
    Remote -->|Perspective API| B[Block/Pass]
    Remote -->|Azure Content Safety| C[Block/Pass]
    Remote -->|Generic Endpoint| D[Block/Pass]

    Heuristic -->|block| Verdict["GuardVerdict"]
    Ollama -->|block| Verdict
    Remote -->|block| Verdict
    Verdict --> Audit["audit_logs guardrail"]
```

### Heuristic scanner (`heuristicScan`)

Detects:

- Prompt injection phrases (`ignore previous instructions`, `system prompt`, `jailbreak`, `DAN`, etc.).
- Secret extraction patterns (`api key` + `reveal`).
- PII: credit cards, Argentine DNI, emails.
- Unicode attacks: zero-width chars, bidirectional overrides.
- Oversize prompts (>20,000 chars) and repetitive payloads.

### Guard models

- `comway-guard` — general safety.
- `comway-guard-inject` — injection detection.
- Called through the Ollama OpenAI-compatible endpoint.
- `warmUpOllamaGuards()` preloads models on startup.

### Remote providers

- **OpenAI Moderation**: configurable threshold, 10s timeout.
- **Perspective API**: toxicity, severe toxicity, threat, insult thresholds.
- **Azure Content Safety**: severity threshold for categories and terms.
- **Generic endpoint**: pass/block verdict lists, `failClosed` behavior.

### Fail-closed design

- `failClosed: true` by default.
- Any scanner timeout or error results in a block unless explicitly disabled.
- Allowed requests are only logged if `logAllowed: true`; blocked requests are always logged.

### MCP shape

- `toGuardVerdict()` maps internal results to a frozen `GuardVerdict` shape consumed by SgChat MCP.
- `guardCheckMcpTool()` exposes `guard_check` when enabled.

---

## 12. License Enforcement Security

### Token format

- Ed25519-signed JWT issued by `reteia-license`.
- Claims include `tier`, `features`, `limits`, `instance_id`, `fingerprint`, `exp`.

### Binding

- `instance_id` is generated once and persisted in `.env`.
- `fingerprint` is a SHA-256 of `panelUrl|publicIp|machineId`.
- If the token is copied to another machine, `instance_id` or `fingerprint` mismatch marks it as `revoked`.

### Enforcement

- `licenseMiddleware` checks every `/admin/*` request except login/logout/setup/license endpoints.
- Caches the status for 1 hour.
- Missing/expired/revoked licenses redirect to `/admin/license` or return 403 JSON.
- Test environment skips enforcement to keep suites green.

---

## 13. Dependency Vulnerability Scanning

### Scanner

`src/security-scan.ts` implements `runDependencyAudit()`.

1. Primary: `bun audit --json` (GitHub Advisory Database).
2. Fallback: OSV.dev API per package/version if `bun audit` fails.
3. Optional auto-fix: `bun update` when `--fix` is passed.
4. Report persisted to `database/security/dependency-audit.json`.

### Severity mapping

| Source | Critical | High | Moderate | Low | Info |
|---|---|---|---|---|---|
| bun audit | `critical` | `high` | `moderate` / `medium` | `low` | `info` |
| OSV CVSS | ≥9 | ≥7 | ≥4 | <4 | no score |

### Integration

- UI: `/admin/security/scan` (permissions `security.view` / `security.manage`).
- CLI: `bun run scripts/audit-dependencies.ts [--fix]`.
- Notifications: HIGH/CRITICAL findings create an internal notification linking to `/admin/security/scan`.

---

## 14. Security Smoke Tests

File: `src/security-smoke.test.ts`

| Test | What it verifies |
|---|---|
| Rejects mutating admin request without CSRF token | `csrfMiddleware` returns 403 and mentions CSRF. |
| Blocks login when honeypot field is filled | Bot submission shows generic login error. |
| Includes security headers on admin routes | `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, CSP with nonce. |
| Rate-limits login after repeated failed attempts | 10 failed attempts from same IP trigger 429 with `Retry-After`. |
| Rejects oversized payloads with 413 | `bodySizeLimitMiddleware` rejects >10 MB. |
| Blocks admin access from non-allowlisted IPs | `ADMIN_IP_ALLOWLIST` enforcement. |
| Allows admin access from allowlisted IPs | Positive allowlist case. |

Run with:

```bash
bun test src/security-smoke.test.ts
```

---

## 15. OWASP Top 10 2021 Mapping

| OWASP 2021 | Panel Control | Location |
|---|---|---|
| A01 Broken Access Control | RBAC with `requirePermission`, `hasPermission`, role/permission cache invalidation | `rbac.ts` |
| A02 Cryptographic Failures | bcrypt password hashes, AES-256-GCM secret encryption at rest, JWT HS256 with strong secret | `auth.ts`, `crypto.ts`, `security.ts` |
| A03 Injection | Zod schemas for all inputs, parameterized SQL via Bun SQLite | `security.ts`, `db.ts` |
| A04 Insecure Design | Brute-force lockout, rate limiting, IP allowlist, audit logs | `security.ts`, `rbac.ts` |
| A05 Security Misconfiguration | Security headers, CSP nonces, restrictive Permissions-Policy, HSTS in prod | `security.ts` |
| A06 Vulnerable and Outdated Components | Dependency audit (`bun audit` + OSV), notifications, auto-fix option | `security-scan.ts` |
| A07 Identification and Authentication Failures | 2FA TOTP, session expiry, secure cookies, password policy, legacy hash migration | `auth.ts`, `security.ts` |
| A08 Software and Data Integrity Failures | License token signature verification (Ed25519), SSRF prevention on external URLs | `license.ts`, `security.ts` |
| A09 Security Logging and Monitoring Failures | `audit_logs`, `login_attempts`, Slack security alerts, guardrail audit logs | `rbac.ts`, `security.ts`, `guardrails.ts` |
| A10 Server-Side Request Forgery (SSRF) | `isUrlAllowed()` blocks private IPs/localhost/protocols in production | `security.ts` |

### OWASP Top 10 2026 preview

The 2026 preview emphasizes:

- **AI-specific risks** (prompt injection, model abuse) — covered by guardrails and heuristic scanning.
- **Supply chain integrity** — covered by dependency scanning and license signature verification.
- **Visibility / observability** — covered by audit logs and Slack alerts.
- **Broken access control remains #1** — RBAC and permission cache invalidation are continuously reviewed.

---

## 16. Incident Response Checklist

Use this checklist when a security incident is suspected or confirmed.

### Immediate containment

- [ ] Identify the affected user(s), IP(s) and time window from `/admin/audit-logs`.
- [ ] Revoke the affected session(s) by resetting the user's 2FA and forcing a password change.
- [ ] Add the attacker's IP(s) to `ADMIN_IP_ALLOWLIST` block-list or firewall rules.
- [ ] Disable public access to `/admin` if necessary until the situation is understood.

### Investigation

- [ ] Export audit logs for the incident window (`action = login_failed`, `users.manage`, `posts.publish`, `guardrail_check`, etc.).
- [ ] Check `/admin/security/scan` for HIGH/CRITICAL dependency findings.
- [ ] Review guardrail audit entries for prompt injection or toxic content.
- [ ] Inspect filesystem for unexpected files or modifications in `database/` and `.env`.
- [ ] Verify `SESSION_SECRET` and `PANEL_ENCRYPTION_KEY` have not been exposed.

### Recovery

- [ ] Rotate all provider API keys and OAuth tokens (`/admin/community`, `/admin/settings`).
- [ ] Rotate `SESSION_SECRET` and force all users to log in again.
- [ ] If `PANEL_ENCRYPTION_KEY` is suspected compromised, re-encrypt secrets after rotation (requires restoring from a known-good backup).
- [ ] Run `bun run scripts/audit-dependencies.ts` and apply fixes.
- [ ] Run `bun test` and `bun run build` before restoring service.

### Post-incident

- [ ] Document timeline, root cause and impact.
- [ ] Update RBAC roles if over-permissioning contributed.
- [ ] Review `ADMIN_IP_ALLOWLIST` and `TRUSTED_PROXIES`.
- [ ] Schedule a follow-up audit within 30 days.

---

## 17. Security Audit Checklist

Run through this list quarterly or before every major release.

### Authentication

- [ ] All admin users have 2FA enabled (no `PENDING_SETUP`).
- [ ] Password policy is enforced and no common passwords are accepted.
- [ ] Legacy SHA-256 hashes have been migrated to bcrypt.
- [ ] Session expiration and cookie flags match the documented values.

### Authorization

- [ ] No user has more permissions than required (principle of least privilege).
- [ ] Custom roles do not grant `system.admin` unintentionally.
- [ ] `requirePermission` is used on every mutating admin route.

### Transport and headers

- [ ] HTTPS is enforced in production with HSTS preload.
- [ ] Security headers are present on all responses.
- [ ] CSP does not allow unsafe-inline scripts (nonces are used).

### Input and data

- [ ] All forms use `_csrf` or `x-csrf-token`.
- [ ] Zod schemas are up to date for new routes.
- [ ] API keys and tokens are encrypted at rest (`enc:` prefix visible in DB).
- [ ] Backups are stored encrypted or on encrypted storage with restricted access.

### Rate limiting and access

- [ ] Rate limit headers appear on `/admin/*` responses.
- [ ] `ADMIN_IP_ALLOWLIST` is configured for production.
- [ ] `TRUSTED_PROXIES` only lists actual reverse proxies.

### Dependencies and supply chain

- [ ] Dependency scan has no HIGH/CRITICAL findings or they are tracked.
- [ ] `bun.lock` is committed and reviewed.
- [ ] No dev dependency is loaded in production code paths.

### AI / content safety

- [ ] Guardrails are enabled and `failClosed` is true.
- [ ] At least heuristic scanner is active; remote scanners have valid keys.
- [ ] Guardrail audit logs are reviewed weekly.

### License and ops

- [ ] License token is valid and not close to expiration.
- [ ] `INSTANCE_ID` and license public key are consistent.
- [ ] Security smoke tests pass: `bun test src/security-smoke.test.ts`.

---

## 18. References

- User-facing guide: [`panel/docs/guides/SECURITY.md`](/admin/docs/guides/SECURITY.md)
- Dependency scanner guide: [`panel/docs/guides/SECURITY_SCAN.md`](/admin/docs/guides/SECURITY_SCAN.md)
- Source files:
  - `panel/src/security.ts`
  - `panel/src/auth.ts`
  - `panel/src/rbac.ts`
  - `panel/src/guardrails.ts`
  - `panel/src/license.ts`
  - `panel/src/security-scan.ts`
  - `panel/src/security-smoke.test.ts`
- External:
  - [OWASP Top 10 2021](https://owasp.org/Top10/)
  - [OWASP CSRF Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
  - [OWASP Content Security Policy Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html)
