---
title: Configure LinkedIn
description: Social media account connection
audience: public
tags: [guides, linkedin, configure]
last_verified: 2026-11-12
status: verified
lang: en
---

> [!INFO]
> LinkedIn requires a **developer application**. With it, you can publish on your personal profile and company pages.

# 💼 Configure LinkedIn

![Social media account connection](/admin/help-screenshots/community.png)

## What You Need

- A LinkedIn account.
- A LinkedIn company page (optional, for publishing as a business).
- Access to 👉 [LinkedIn Developers](https://www.linkedin.com/developers/apps).

---

## Step 1 — Create Developer App

1. Go to 👉 [linkedin.com/developers/apps](https://www.linkedin.com/developers/apps).
2. Click **Create app**.
3. Fill in:
   - **App name:** `Panel IA` (or your company's name)
   - **LinkedIn Page:** select your company page or create one.
   - **Privacy policy URL:** your privacy policy URL.
   - **App Logo:** upload your company logo.
4. Accept the terms and click **Create app**.

> [!TIP]
> Official help site: [linkedin.com/developers/apps](https://www.linkedin.com/developers/apps)

---

## Step 2 — Add API Products

Within the app, go to the **Products** tab and add:

| Product | Purpose |
|---|---|
| **Share on LinkedIn** | Publish posts from the panel. |
| **Sign In with LinkedIn using OpenID Connect** | OAuth login and basic profile data. |

> [!WARNING]
> For **analytics and metrics**, you need **Community Management API**, which LinkedIn requires in a separate app for legal reasons.

---

## Step 3 — Configure Redirect URLs

1. Within the app, go to the **Auth** tab.
2. Find **Authorized redirect URLs for your app**.
3. Add these exact URLs (replace `{PANEL_URL}` with your panel's public URL):
   - `{PANEL_URL}/admin/linkedin/callback`
   - `{PANEL_URL}/admin/linkedin/page-callback`
   - `{PANEL_URL}/admin/linkedin/community-callback` (only if you're using analytics)
4. Save.

> [!IMPORTANT]
> The URL must match **exactly** with the one your panel uses, including `http` vs `https` and the port.

---

## Step 4 — Copy Credentials

1. On the **Auth** tab, copy:
   - **Client ID**
   - **Primary Client Secret**
2. Save them in a safe place.

---

## Step 5 — Load Credentials into Panel

1. Go to `/admin/accounts`.
2. Click **Connect personal profile**.
3. A LinkedIn window opens. Authorize the app.
4. Return to the panel.
5. Click **Connect business page**.
6. Select your company's page and authorize it.

---

## Step 6 — Test

1. On `/admin/accounts`, click **🧪 Test** next to each account.
2. You should see a success message.

---

## ❌ Troubleshooting

| Error | Solution |
|---|---|
| "Redirect URL mismatch" | Make sure the URL in LinkedIn Auth matches exactly with your panel's URL. |
| "Insufficient scope" | Ensure you've added the products in **Products**. |
| Business page not appearing | You need to be an administrator of the LinkedIn page. |

> [!WARNING]
> Real errors you'll see in the panel and their causes:
> - **"Missing permission w_member_social"** → In LinkedIn Developers, on *Auth → OAuth scopes*, add `w_member_social` (allows publishing to profile). For pages, the scope is `w_organization_social`.
> - **"Business page account without linked organization URN"** → The page connected without choosing the company. Delete it from `/admin/accounts` and reconnect it by selecting the page in the selection step.
> - **"Community API account without linked organization URN"** → Analytics credentials were loaded without associating an organization. Associate one from `/admin/accounts` or use it only for metrics, not publishing.
> - **"LinkedIn token refresh failed"** → The *refresh token* expired (LinkedIn rotates it). Reconnect the account from `/admin/accounts`.

> [!TIP]
> For advanced metrics, use the **Connect analytics account (Community API)** button on `/admin/accounts` and load its credentials in `/admin/linkedin/products`. The **Diagnostics** button (`/admin/accounts/linkedin/diagnostics`) shows the status of each credential.
