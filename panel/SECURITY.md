# Security Hardening Plan — Comway AI Panel

> Objective: secure the panel against OWASP Top 10 2025/2026 and SOTA attack vectors.

## OWASP Top 10 2025/2026 mapping

| OWASP ID | Risk | Mitigations in this system |
|---|---|---|
| A01 | Broken Access Control | RBAC with granular permissions, `requireAuth`, `requirePermission`, session expiration, CSRF tokens, route-level authorization. |
| A02 | Security Misconfiguration | Secure headers (HSTS, CSP, X-Frame-Options, X-Content-Type-Options), disable debug mode, minimal error exposure, dependency audit. |
| A03 | Software Supply Chain Failures | Lockfile integrity, dependency scanning, pinned versions, avoid unnecessary packages. |
| A04 | Cryptographic Failures | Argon2/bcrypt for passwords, JWT with secure algorithm, TOTP, HTTPS enforcement, encrypted API keys at rest. |
| A05 | Injection | Parameterized queries (bun:sqlite), input validation, output encoding, sanitize Markdown/HTML. |
| A06 | Insecure Design | Secure by default, least privilege, approval workflows, rate limiting, audit logging. |
| A07 | Vulnerable and Outdated Components | `bun audit`, update dependencies, remove unused packages. |
| A08 | Identification and Authentication Failures | Strong password policy, 2FA mandatory, brute-force protection, honeypot, secure session cookies, IP allowlist. |
| A09 | Software and Data Integrity Failures | Verify file uploads (type, size, magic bytes), signed webhooks, integrity checks on backups. |
| A10 | Security Logging and Monitoring Failures | Audit logs, failed login logging, `security_events` anomaly logging, notifications. |
| A11 | Server-Side Request Forgery (SSRF) | Validate URLs, block private IPs in fetch/scraper, allowlist domains. |
| A12 | Mishandling of Exceptional Conditions | Global error handler, no stack traces in production, graceful degradation. |

## SOTA security measures implemented

1. **Content Security Policy (CSP)** strict with nonce per request.
2. **Helmet-like security headers**: HSTS (production), X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy, Permissions-Policy, CORP, COOP.
3. **Rate limiting** per IP with route-specific buckets:
   - `/admin/login`: 10 req/min
   - `/admin/*`: 120 req/min
   - `/api/*`: 300 req/min
   - `/webhooks/*`: 60 req/min
   - Headers: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `Retry-After`.
4. **CSRF protection** with double-submit cookie + session-bound token.
5. **Input validation** with Zod on all forms; body size limit (default 10 MB).
6. **Output encoding** in HTML templates to prevent XSS.
7. **Secure session cookies**: HttpOnly, Secure in production, SameSite=Strict.
8. **Password policy**: min 12 chars, complexity check, common-password blocklist.
9. **API key encryption** at rest in SQLite with rotation UI and 90-day expiry warnings.
10. **File upload security**: magic bytes, size limits, AV scan stub, storage outside web root.
11. **SSRF prevention** in scraper and URL fetching.
12. **Dependency vulnerability scanner** (`bun audit` + OSV.dev fallback) with JSON report, notifications for HIGH/CRITICAL findings, and UI at `/admin/security/scan`.
13. **Brute-force protection**: temporary IP block after 5 failed logins in 15 minutes.
14. **Anti-bot honeypot** on login and user forms.
15. **Suspicious activity logging** in `security_events`:
    - Repeated 401/403 from same IP.
    - Suspicious path scanning (404s).
    - Large payloads.
    - Rate-limit blocks.
16. **Optional IP allowlist** for `/admin/*` via `ADMIN_IP_ALLOWLIST`.
17. **Automated security tests** in `src/security-hardening.test.ts`.
18. **Automated security smoke tests** in `src/security-smoke.test.ts` (CSRF, honeypot, headers, rate limiting, body size limit, IP allowlist).

## Files to review

- `src/index.ts` — all routes, auth, headers, rate limiting, IP allowlist.
- `src/auth.ts` — password, JWT, TOTP.
- `src/security.ts` — CSP, headers, rate limiting, brute-force, honeypot, IP allowlist, body size limit.
- `src/security-monitor.ts` — suspicious activity logging.
- `src/security-hardening.test.ts` — automated security tests.
- `src/security-smoke.test.ts` — automated penetration-test smoke tests.
- `src/security-scan.ts` — dependency vulnerability scanner engine.
- `scripts/audit-dependencies.ts` — dependency audit CLI.
- `src/db.ts` — queries, encryption helpers, `login_attempts`, `security_events`.
- `src/config.ts` — secrets handling.
- `src/views.ts` — output encoding, login/user forms, MCP settings.
- `src/feature-routes.ts` — MCP settings, API key rotation.
- `src/llm.ts`, `src/scraper.ts` — SSRF prevention.
- `src/image.ts`, `src/image-generation.ts` — file upload security.
- `scripts/migrate.ts` — schema security defaults.

## UI-configurable security

All security controls must be editable from `/admin/security` (RBAC: `security.view` / `security.manage`):

- Rate limiting thresholds per route group.
- Brute-force thresholds and lockout duration.
- Security headers toggles (HSTS, CSP, X-Frame-Options, etc.).
- Cookie flags (SameSite, Secure, HttpOnly).
- Honeypot fields on public forms.
- IP allowlist for admin access.
- API key rotation and expiry warnings.
- Security event viewer (`/admin/security/events`).
- Dependency vulnerability scanner (`/admin/security/scan`).

No security setting should require editing `.env` or running CLI commands.

> Note: the dependency scanner is fully runnable from the UI; the CLI script (`scripts/audit-dependencies.ts`) is provided for CI gates.

## Verification

- Run `bunx tsc --noEmit`.
- Run `bun test src/security-hardening.test.ts`.
- Run `bun test src/security-smoke.test.ts`.
- Run `bun test src/security-scan.test.ts`.
- Run `bun test` (full suite).
- Run `bun run build`, `bun run scripts/e2e-test.ts`.
- Run `bun run scripts/audit-dependencies.ts`.
- Run `bun audit`.
- Manual header check with `curl -I -s http://<host>/admin/login`.
