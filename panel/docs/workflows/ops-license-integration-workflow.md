---
title: "Workflow (obsoleto): Ops-License Integration & Instance Management"
description: Obsoleto. El sistema de licencias del panel fue eliminado (2026-09); este workflow se conserva solo como referencia histórica.
audience: developer
tags: [workflows, ops, license, integration, workflow, instance, obsoleto]
last_verified: 2026-09-06
status: obsolete
---
# Workflow (obsoleto): Ops-License Integration & Instance Management

> [!WARNING]
> **Obsoleto (2026-09).** El sistema de licencias del panel fue eliminado por completo: `src/license.ts` quedó como stub siempre activo, no hay middleware ni rutas `/admin/license`, y los planes/tenants se administran en Odoo (ABM de empresas) con push MCP de entitlements (`src/tenant.ts`, `src/entitlements.ts`). Este documento se conserva solo como referencia histórica de la integración que existió.

## Goal
Close the gap between the independent license-server and the Reteia panel ops dashboard so that each client instance can be provisioned, monitored and restricted from a single management system.

## Current state
- `license-server/` is a separate Hono app with plans, licenses, instances, subscriptions and heartbeats.
- Panel `src/license.ts` validates a signed JWT locally and enforces plan limits via `enforceLimit`.
- Panel `src/ops.ts` / `src/ops-routes.ts` has an ops dashboard with customer/instance CRUD including `public_ip` and VPS fields.
- White-label is implemented via `white_label` feature flag and brand settings.
- PWA manifest is dynamic per instance/brand.

## Gaps to close
1. Panel UI to configure the server's public IP (`RETEIA_LICENSE_IP`) so fingerprinting does not depend only on auto-detection.
2. Ops dashboard must fetch live license status from `license-server` (token validity, plan, limits, expiry) instead of relying only on local panel data.
3. Ops dashboard actions: change plan, revoke license, renew subscription, regenerate token for an instance.
4. White-label brand settings should be editable per instance from ops dashboard (logo, colors, favicon, email from name).
5. One-click wizard in ops dashboard to provision a new client instance (generate license key + activation link + VPS tracking record).

## Agent split
- **ops-backend**: connect ops dashboard to license-server API; add sync helpers and actions.
- **ops-frontend**: instance detail/license card, brand editor per instance, provision wizard.
- **panel-settings-frontend**: add public IP / license server URL fields to `/admin/server-settings`.
- **qa-docs**: tests, docs update, memory update.

## Anti-collision contract
- Allowed new tables: `instance_brand_overrides` (ops side cache only if needed; prefer writing to panel DB via future remote API).
- Allowed new files: `src/ops-license-bridge.ts`, `src/ops-views.ts` (if splitting), `src/server-settings-*.ts`.
- Shared hot files (edit only if assigned):
  - `src/index.ts` → only ops-backend registers new routes.
  - `src/views.ts` → only ops-frontend and panel-settings-frontend add view helpers; do not change layout/login.
  - `src/help.ts` → qa-docs updates help topics.
- Do not touch `license-server/db.ts` schema without designer approval.

## Verification
- `bunx tsc --noEmit`
- `bun run build`
- `bun test src/ops.test.ts src/license.test.ts src/features.test.ts`
- `bun test` full suite
