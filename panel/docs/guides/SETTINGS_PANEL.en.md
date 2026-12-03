---
title: Settings Panel
description: The Settings hub (/admin/settings → /admin/settings-panel, "Configuración") is the center from which you access all system settings, with 7 folders and 19 cards, per-card status and built-in help links.
audience: public
tags: [guides, settings, panel]
last_verified: 2026-11-12
status: verified
lang: en
---
> [!INFO]
> **What is this and what is it for?** The **Configuración** screen (`/admin/settings`, redirects to `/admin/settings-panel`) is the main screen for adjusting the system. Instead of hunting for dozens of scattered URLs, everything configurable —AI, channels and publishing, brand and multimedia, email and marketing, users and system, security and compliance, and wizards— is gathered in **7 folders with 19 cards**, each with its status and a direct link to its help guide. (It used to be called "Panel de control"; that name now belongs to the `/admin` dashboard.)

# ⚙️ Settings (Configuración)

The **Configuración** screen (`/admin/settings`, redirects to `/admin/settings-panel`) is the center from which you access all system settings. In the sidebar it's under **Configurar → Configuración**.

![Settings hub](/admin/help-screenshots/settings.png)

## What does this screen do?

- Shows the configuration categories as **19 clickable cards** organized in 7 folders. The integration ones (Inteligencia artificial, Email transaccional, Campañas / Reteia Mailing, Multimedia and Publicación) show a percentage of completed setup; the rest show an informational pill.
- Automatically filters the categories according to your user's permissions (real RBAC catalog, fail-closed): if you don't see one, your role doesn't have access.
- Each card has a link to its **help guide** for step-by-step setup.
- It has a search box and a **Simple / Avanzado** mode switch: in Simple mode the advanced cards are hidden (Adapters LoRA, App de LinkedIn, Sistema, Configuración de la app, Módulos and Cumplimiento).

## Available categories

The hub shows **7 folders** with **19 cards** in total, in this order:

### Inteligencia artificial

| Card | What you configure | Destination | Help guide |
|---|---|---|---|
| **Inteligencia artificial** | LLM models, prompts and agents. | `/admin/settings/llm` | `/admin/help/guides/LLM_SETUP.md` |
| **Adapters LoRA** *(advanced)* | Per-workspace model fine-tuning from human approvals. | `/admin/settings/llm-adapters` | — |

### Canales y publicación

| Card | What you configure | Destination | Help guide |
|---|---|---|---|
| **Publicación** | Social accounts and deploy. | `/admin/community` | `/admin/help/linkedin.md` |
| **Sitios y publicación web** | Website connectors and web publishing. | `/admin/websites` | `/admin/help/guides/WEBSITES_CONNECTOR.md` |
| **App de LinkedIn** *(advanced)* | Client ID and secret of the LinkedIn Developers app. | `/admin/settings/linkedin-app` | `/admin/help/linkedin.md` |

### Marca y multimedia

| Card | What you configure | Destination | Help guide |
|---|---|---|---|
| **Marca y voz** | Identity, brand voice and knowledge. | `/admin/brand` | `/admin/help/guides/BRAND_SETUP.md` |
| **Multimedia** | Images, video and audio. | `/admin/image-configs` | `/admin/help/guides/IMAGE_AI_SETUP.md` |

### Email y marketing

| Card | What you configure | Destination | Help guide |
|---|---|---|---|
| **Email transaccional** | SMTP and transactional sending channels. | `/admin/email-configs` | `/admin/help/guides/EMAIL_CHANNEL.md` |
| **Campañas / Reteia Mailing** | Mass campaign provider and Mailing Studio. | `/admin/mailing-studio` | `/admin/help/guides/ENVIALOSIMPLE.md` |

### Usuarios y sistema

| Card | What you configure | Destination | Help guide |
|---|---|---|---|
| **Usuarios y roles** | Access, roles and permissions. | `/admin/users` | `/admin/help/guides/USERS_AND_ROLES.md` |
| **Sistema** *(advanced)* | Quick links and panel maintenance. | `/admin/settings-panel#hub-sistema` | `/admin/help/guides/SECURITY.md` |
| **Configuración de la app** *(advanced)* | Panel URL, notifications and Ollama. | `/admin/settings-panel#hub-app-settings` | `/admin/help/guides/SECURITY.md` |
| **Notificaciones** | Notification channels (email and Slack), events and recipients. | `/admin/settings/notifications` | — |
| **Copias de seguridad** | Backup and restore. | `/admin/backups` | `/admin/help/guides/BACKUP.md` |
| **Módulos** *(advanced)* | Enable or disable panel features. | `/admin/modules` | `/admin/help/guides/MODULOS.md` |
| **Analítica** | KPIs, reports and alerts. | `/admin/analytics` | `/admin/help/guides/ANALYTICS.md` |

### Seguridad y cumplimiento

| Card | What you configure | Destination | Help guide |
|---|---|---|---|
| **Seguridad** | Scanner, guardrails and access. | `/admin/security` | `/admin/help/guides/SECURITY_SCAN.md` |
| **Cumplimiento** *(advanced)* | GDPR, retention and data export. | `/admin/gdpr` | `/admin/help/GDPR_LGPD.md` |

### Asistentes

| Card | What you configure | Destination | Help guide |
|---|---|---|---|
| **Asistentes de configuración** | Guided wizards to connect services step by step. | `/admin/wizards` | `/admin/help/guides/wizards.md` |

> [!NOTE]
> The old `/admin/system` route redirects to the **Sistema** card (`/admin/settings-panel#hub-sistema`) and `/admin/app-settings` redirects to **Configuración de la app** (`/admin/settings-panel#hub-app-settings`). Saved bookmarks keep working.

## How to read each card's status

Each card shows a status indicator. Only the cards with an integration family (Inteligencia artificial, Email transaccional, Campañas / Reteia Mailing, Multimedia and Publicación) calculate a percentage:

- ✅ **Configurado** (green): everything the category needs is already active.
- ⚠️ **Pendiente** (yellow): something is still missing; the percentage tells you how much.
- ❌ **Revisar** (red): something is active but incomplete (for example, a missing credential). Click the card and the form itself shows you what's missing.

The other cards show a neutral **"Sección de configuración"** pill because they group settings screens instead of credential-based integrations.

## Step by step

1. Log in and go to **Configurar → Configuración** (or directly to `/admin/settings`).
2. Pick the card of the category you want to configure.
3. If you prefer guided setup, click the **help guide** link on that card: it opens in a new tab with the detailed steps.
4. Fill in the fields of the destination form and save. Check the success or error message that appears above the form.
5. Go back to the hub with the **Configuración** link in the sidebar or the breadcrumb.

## If something goes wrong

| Symptom | Probable cause | Solution |
|---|---|---|
| I don't see any card | Your role has no settings permissions. | Ask an administrator to assign you permissions like `settings.view`, `llm.view`, etc. (`/admin/users`). |
| I'm missing a card another user does see | Your role lacks that specific permission, or you're in Simple mode. | Switch to **Avanzado** mode with the switch at the top; if it still doesn't appear, it's a permissions issue. |
| A card shows a red error | There's an active integration with missing or invalid credentials. | Open the card: the form flags the problematic field. Reload the API key or deactivate what you don't use. |
| Changes aren't saved | Empty required field or missing `*.edit` permission. | Check the form's error messages and confirm your role in `/admin/users`. |
| The search doesn't find my card | The active mode hides it or the term doesn't match. | Try another word (e.g., "smtp" for Email) or switch to Avanzado mode. |

## Related guides

- [[LLM_SETUP]] — Configure language providers.
- [[BRAND_SETUP]] — Configure brand identity.
- [[EMAIL_CHANNEL]] — Configure email channels.
- [[USERS_AND_ROLES]] — Manage teams and permissions.
- [[SERVER_SETTINGS]] — Ops dashboard and releases.
- [[SLACK_NOTIFICATIONS]] — Slack alerts.

→ Return to the [[INDEX|Guide Index]].
