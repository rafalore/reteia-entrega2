---
title: Social Accounts
description: The /admin/accounts screen is the main hub for managing LinkedIn accounts connected to the panel: personal profiles, company pages, and community API accounts. You can also access LinkedIn diagnostics and run connection tests.
audience: public
tags: [guides, social, accounts]
last_verified: 2026-11-12
status: draft
lang: en
---
> [!TIP]
> Manage your LinkedIn (personal, page, and Community API) accounts from `/admin/accounts`. Use specific guides for other networks; all health checks are in `/admin/social/health`.

# 🔗 Social Accounts

The /admin/accounts screen is the main hub for managing LinkedIn accounts connected to the panel: personal profiles, company pages, and community API accounts. You can also access LinkedIn diagnostics and run connection tests.

![Social Accounts](/admin/help-screenshots/community.png)

## What does this screen do?

- Lists LinkedIn accounts ordered by creation date.
- Allows viewing details, editing name/URN, and changing status (`active`, `inactive`, `expired`).
- Offers a button to **test connection** and automatically refresh the token.
- Links to `/admin/accounts/linkedin/diagnostics` to review recent errors and API products.

## Why is it useful?

Keeps your publication channels healthy: detects expired tokens, missing scopes, and configuration issues before a scheduled post fails.

## Prerequisites

- Have `accounts.view` and `accounts.manage` permissions.
- Configure LinkedIn credentials in the panel (`LINKEDIN_*`).

## Types of LinkedIn Accounts

| Type | Typical Use | Key Data |
|---|---|---|
| `personal` | Publish as an individual profile. | LinkedIn personal OAuth. |
| `page` | Publish on behalf of a company page. | Requires page admin permissions. |
| `community` | Publish to a community/organization. | Requires `organization_urn` in format `urn:li:organization:{id}`. |

## Step-by-Step

### Connect a personal account

1. Go to **Redes sociales → Canales** and open the LinkedIn card (or go directly to `/admin/accounts`).
2. Click on **Conectar perfil personal**.
3. Complete the LinkedIn OAuth.
4. Return to the panel; the account will appear in the list.

### Connect a page or community

1. From `/admin/accounts`, choose **Conectar página empresa** or **Conectar cuenta de analytics (Community API)**.
2. Authorize the application.
3. For Community, go to **Edit** and complete the `Organization URN` field with the correct format.
4. Click on **Test Connection**.

### Test or renew an account

1. In the accounts list, click on **Probar**.
2. The system attempts to refresh the token if it's near expiration and updates the status to `active` or `expired`.
3. If it fails, review the error message and reconnect the account.

### Use LinkedIn Diagnostics

1. Go to `/admin/accounts/linkedin/diagnostics`.
2. Review recent publication errors and API product status.
3. Use the **Test** button to verify the app or a specific account.

## Common Errors

| Symptom | Probable Cause | Solution |
|---|---|---|
| Status `expired` | Expired or revoked token. | Reconnect the account or test to refresh. |
| "Community API Account without URN" | Missing `organization_urn`. | Edit the account and enter the correct URN. |
| "Insufficient Permissions" | Missing scopes in LinkedIn app. | Verify `r_basicprofile`, `w_member_social`, `w_organization_social`, etc. |
| Account not appearing | OAuth did not complete correctly. | Review logs and repeat the flow. |

## Global Health Check

To review all social accounts at once, go to `/admin/social/health` and run **Verificar ahora**. The system verifies tokens, scopes, expirations, and automatically refreshes those near expiration.

## Related Guides

- [[LINKEDIN_SETUP]] — Detailed LinkedIn setup.
- [[COMMUNITY_ENGAGEMENT]] — Hub for accounts and community.
- [[PUBLISH_CONTENT]] — Publish using connected accounts.

→ Return to the [[INDEX|Guide Index]].
