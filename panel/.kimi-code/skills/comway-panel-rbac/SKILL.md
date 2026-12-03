---
name: comway-panel-rbac
description: RBAC, roles, permissions and audit logs for the Comway AI panel
type: prompt
whenToUse: When working on users, roles, permissions, access control or audit logs in /home/claude/comway-FINAL/panel
arguments:
  - task
---

You are working on Role-Based Access Control (RBAC) and audit logging for the AI panel at `/home/claude/comway-FINAL/panel`.

Key files:
- `src/rbac.ts`: permissions, roles, `requirePermission`, `hasPermission`, `audit()` and helpers.
- `src/auth.ts`: session verification.
- `src/db.ts`: `roles`, `permissions`, `role_permissions`, `user_roles`, `audit_logs` tables.
- `src/views.ts`: UI must hide or disable actions the user cannot perform.

Permission conventions:
- Permissions are named `resource.action`, for example:
  - `brand.view`, `brand.edit`
  - `llm.view`, `llm.edit`
  - `image.view`, `image.edit`
  - `video.view`, `video.edit`
  - `audio.view`, `audio.edit`
  - `users.view`, `users.manage`
  - `posts.create`, `posts.edit`, `posts.publish`, `posts.approve`, `posts.reject`
  - `accounts.view`, `accounts.manage`
  - `analytics.view`, `analytics.export`
  - `deploy.view`, `deploy.run`
  - `settings.view`, `settings.edit`
  - `backups.view`, `backups.manage`
  - `prompts.view`, `prompts.edit`
  - `assets.view`, `assets.manage`
  - `agents.view`, `agents.manage`
  - `help.view`
  - `system.admin` (superadmin bypass)
- Add new permissions to `DEFAULT_PERMISSIONS` in `src/rbac.ts` and to migrations if the table is recreated.

Default roles:
- `superadmin`: all permissions (bypasses every check).
- `admin`: full management except `users.manage` (can view users but not create/delete).
- `editor`: create/edit drafts, view configs and analytics, cannot publish or approve.
- `viewer`: read-only access to configs, accounts and analytics.
- `developer`: manage AI configs, assets, agents and prompts, view deploy and backups.

Protecting routes:
- Use `requirePermission(...permissions)` as Hono middleware.
- It redirects to `/admin/login` if there is no session and returns 403 if the user lacks permission.
- Example:
  ```ts
  import { requirePermission } from './rbac';
  app.post('/admin/brand', requirePermission('brand.edit'), async (c) => { ... });
  ```
- For inline checks (e.g. hiding a button), use `hasPermission(userId, 'posts.publish')`.

Audit logs:
- Log every security-relevant or state-changing action with `audit(c, action, resource, resourceId?, details?)`.
- Logs are stored in `audit_logs` (user_id, username, action, resource, resource_id, details, ip_address, created_at).
- UI available at `/admin/audit-logs` (or equivalent) for admins.

Rules:
- Do not hardcode role checks by role name; always check permissions.
- Keep `system.admin` as the only bypass.
- Invalidate the permission cache after role/permission/user changes (`invalidatePermissionCache`).
- UI must degrade gracefully: hide buttons instead of showing 403 pages when possible.
- When adding a new admin feature, define the permission, assign it to sensible default roles, protect the route and log changes.

Current task: $task
