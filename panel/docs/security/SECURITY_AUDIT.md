---
title: Security audit process
description: How to run and maintain the continuous OWASP security audit (CW-44) — rules, gate, and how to accept debt.
audience: internal
tags: [security, audit, owasp, process]
last_verified: 2026-09-21
status: draft
---

# Security audit process (CW-44)

The panel ships a static security audit at `panel/scripts/security-audit.ts`,
runnable via:

```bash
bun run security:audit            # full audit, includes `bun audit`
bun run security:audit -- --no-deps   # skip dependency audit (offline / fast)
```

The gate exits `0` when there are no CRITICAL or HIGH findings and `1`
otherwise. MEDIUM/LOW findings are reported but do not fail the gate unless
they are new and unreviewed (see "Accepting debt" below).

## When to run it

- Before pushing any change that touches `panel/src/`, `panel/scripts/`, or
  `panel/package.json` — ideally wired into the pre-push hook alongside
  `docs:validate` (see `scripts/install-git-hooks.sh`).
- In CI on the same cadence as the unit tests.

## What each rule checks

- `secrets` (CRITICAL): hardcoded API keys, tokens, and passwords in
  `panel/src/`, `panel/scripts/`, and `panel/package.json`.
- `sql-injection` (MEDIUM): SQL fragments interpolated into template literals
  (e.g. ``db.prepare(`SELECT ${col}`)``). Each hit needs human review to
  confirm the interpolated value is a hardcoded whitelist or typed number.
- `xss` (MEDIUM): writes to `innerHTML` with interpolations — flagged for
  human review; template bodies that already escape the value (`esc(`,
  `escapeHtml`) are not flagged.
- `security-headers` (HIGH): CSP, HSTS, `X-Frame-Options`,
  `X-Content-Type-Options`, and `Referrer-Policy` must be present and wired
  in `src/index.ts`.
- `dependencies` (CRITICAL/HIGH/MEDIUM/LOW): wraps `bun audit`.
- `auth-routes` (HIGH): `/admin` routes registered in `src/index.ts` must be
  behind `requireAuth`, except for `PUBLIC_ADMIN_ROUTES` (login, logout,
  health-cooldown, review/:id/client-preview).

## Accepting debt (baseline)

Reviewed MEDIUM/LOW findings that are safe to keep can be suppressed via the
baseline at `panel/docs/security/audit-baseline.md`:

```bash
bun run security:audit -- --update-baseline
```

This writes fingerprints of all current findings into the baseline file. Every
suppressed finding must carry a human-written justification in that file.
CRITICAL/HIGH findings are never baselined — fix them instead.

## Tests

`panel/src/security-audit.test.ts` runs the static checks against the real
`src/` tree (no network) and fails if a CRITICAL finding appears outside the
baseline, so the gate cannot silently rot.
