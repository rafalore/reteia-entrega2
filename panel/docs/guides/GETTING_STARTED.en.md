---
title: Getting Started
description: 10-minute Quick Start — installation, first login, connect a network, generate your first post and schedule it.
audience: public
tags: [guides, getting, started, first, steps, quick start]
last_verified: 2026-11-12
status: verified
lang: en
---
> [!TIP]
> Welcome to the **AI Panel**. This guide is a Quick Start: in about 10 minutes you'll log into the panel, connect your first social network, generate your first AI post and schedule it.

# 🌟 Getting Started (10-Minute Quick Start)

> [!INFO]
> **What is this and what is it for?** This guide walks you through your first time with the panel: log in, connect a social network, set up the AI, generate your first post and schedule it to publish on its own. No technical knowledge needed.

![Panel dashboard](../screenshots/dashboard.png)

## 🎥 Watch it on video

Prefer to see the flow in action? We have recorded tutorials with subtitles in English and Spanish:

- [🔗 Full quick start](../videos/quick-start.mp4) — the whole flow end to end: log in, generate, review, approve and schedule (17 min, ES/EN subtitles).
- [🔗 Connect your first social network](../videos/connect-social.mp4) — Step 3 in detail, step by step (1:36 min, ES/EN subtitles).

Subtitles live in the `.es.vtt` and `.en.vtt` files next to each video.

## What will you achieve?

By the end of this guide, you will have:

1. ✅ The panel installed and accessible (or confirmed that it already is).
2. ✅ Your user logged in with two-factor authentication (2FA).
3. ✅ One social network connected.
4. ✅ An AI model configured.
5. ✅ Your first post generated and **scheduled** to publish automatically.

> [!INFO]
> Times are approximate. If your organization has already installed the panel and created a user for you, skip directly to **Step 2** and you'll be done in about 5 minutes.

---

## Step 1 — Installation (only if the panel is not yet installed) · ~4 min

The panel runs on a Linux server and installs with a single command. You need terminal (SSH) access to that server.

```bash
cd panel
./install.sh
```

The installer:

- Installs **Bun** (the panel's engine) if it's not already installed.
- Creates the database and the initial **admin user** (it asks for username and password).
- Enables the service and leaves the panel running on port **4322**.

<!-- screenshot: quick-start-install-terminal -->

> [!TIP]
> Don't have access to the server? Ask whoever manages your organization to run `./install.sh` and create a user for you. The rest of the guide is done from the browser. For advanced installations (domain, HTTPS, nginx) see [Installation](/admin/docs/guides/INSTALLATION.md).

Verify that the panel responds by opening it in your browser:

```
http://<SERVER_IP>:4322/admin
```

---

## Step 2 — First Login · ~1 min

![Panel login screen](../screenshots/admin-login.png)

1. Go to `http://<SERVER_IP>:4322/admin` and you'll see the login screen.
2. Enter your **usuario** and **contraseña**.
3. In **Código 2FA** enter the initial code `100104`. It only works while your 2FA is not set up yet; it's the same for every user on their first login.
4. The panel then asks you to set up **two-factor authentication (2FA)**: scan the QR code with your authenticator app (Google Authenticator, Authy, etc.) and confirm with the code shown by the app.
5. Save the **backup codes** the panel shows you when 2FA is activated: they're shown only once.
6. From that moment on, every login asks for the code from your app.

> [!WARNING]
> Keep the backup codes safe. Without the app and without backup codes you can't get back in on your own: another administrator has to reset your 2FA from `/admin/users` (edit your user → **Seguridad de la cuenta** → **Reiniciar 2FA**), and you'll set it up again at your next login.

---

## Step 3 — Connect Your First Social Network · ~2 min

1. In the sidebar, go to **Redes sociales → Canales** (`/admin/community`). There you see all networks in one place.
2. Choose the network you want to connect and click **Conectar**.
3. Complete the authorization: some networks (like LinkedIn or Facebook) take you to their website to accept permissions and bring you back to the panel; others (like Bluesky) ask for your username and an **app password** that you generate in that network's settings.
4. When you return, the account appears in the list with status **Conectada**.

![Canales — all your networks in one place](../screenshots/community.png)

> [!WARNING]
> LinkedIn, X, Facebook and Instagram require that their API credentials are configured on the server before connecting. If the button gives a client or credential error, tell whoever installed the panel. **Bluesky and Mastodon** connect with just your user credentials, without anything extra.

More networks or connection issues? See [Social Accounts](/admin/docs/guides/SOCIAL_ACCOUNTS.md).

---

## Step 4 — Set Up an AI Model · ~2 min

Without an AI model the panel can't generate content. It's configured once:

1. Go to **Configurar → Inteligencia artificial → Proveedores de IA** (`/admin/settings/llm`).
2. If you prefer guided setup, use the assistant: go to **Configurar → Asistentes guiados** in the sidebar (`/admin/wizards`) and open the **LLM** assistant, which walks you through it: choose a provider (OpenRouter, Ollama local, or another OpenAI-compatible one), paste your **API key**, click **Probar** to confirm it responds, and save.

![Setup wizards — open the LLM assistant](../screenshots/panel-wizards.png)

> [!TIP]
> Mark a configuration as **default** and all AI functions will use it automatically. You can add more models later and change the default whenever you want.

Full detail in [LLM Setup](/admin/docs/guides/LLM_SETUP.md).

---

## Step 5 — Generate Your First Post · ~2 min

1. In the sidebar, go to **Crear → Generar** (`/admin/omni`; the old `/admin/generate` route redirects there). It's the **Omnichannel Center**, with tabs: **Seguimiento**, **Crear**, **Estudio**, **Kit de lanzamiento**, **Reutilizar** and **Plantillas**.
2. In the **Crear** tab, fill in the brief:
   - **Brief**: what you want to talk about (e.g., "5 myths about your industry").
   - **Objetivo** and **Tono**: optional, but they greatly improve the result. Under **Opciones avanzadas** you can adjust keywords, audience, length and more.
   - **Canales**: choose where to publish. You can generate **texto e imagen** for each channel.
3. Click **Generar para todos los canales** and wait a few seconds.
4. The panel takes you to **Borradores omnicanal** (`/admin/omni/drafts`) with one draft per channel. Open a draft (**Editar**), make the adjustments you want and save; from there it moves on to review and scheduling.

![Omnichannel Center — Crear tab](/admin/help-screenshots/omni-crear.png)

---

## Step 6 — Schedule Publication · ~1 min

1. Go to **Revisar y publicar → Revisar** (`/admin/review`) and open your draft.
2. In the **Publicar** section, check the account you connected in Step 3.
3. In **¿Cuándo publicar?** choose **Agendar**, fill in **fecha** and **hora** and click **Publicar**. The panel tells you if the time matches your detected best hours.
4. Done: the post publishes on its own at that time. You'll see it with status **Programado** in **Ver qué pasó → Publicaciones** (`/admin/publications`).

![Review — approve, edit and schedule your drafts](../screenshots/review.png)

> [!IMPORTANT]
> If you choose **Ahora** instead of Agendar, the publication is sent immediately. The panel processes scheduled publications automatically; there's no need to keep the window open.

---

## 🧭 Panel Sections (for when you want to explore)

| Section | What it's for |
|---|---|
| **Panel de control** (`/admin`) | KPIs, system status and quick links. |
| **Generar** (`/admin/omni`) | Create content for all your networks from one brief: text and image per channel, launch kit and templates. |
| **Revisar** (`/admin/review`) | Approve, edit, publish or schedule generated content. |
| **Publicaciones** (`/admin/publications`) | History of everything published and scheduled. |
| **Canales** (`/admin/community`) | Connect and manage all networks in one place. |
| **Estadísticas** (`/admin/analytics`) | Metrics for all networks in one place. |
| **Configuración** (`/admin/settings`) | AI models, image/video/audio providers, brand, users and roles. |
| **Ayuda** (`/admin/help`) | Step-by-step guides, including this one. |

---

## 📚 Next Steps

- 🎨 [Set up your brand](/admin/docs/guides/BRAND_SETUP.md) so the AI writes with your voice and colors.
- 🧠 [Dive deeper into AI models](/admin/docs/guides/LLM_SETUP.md) (fallbacks, limits, image models).
- 🌐 [Connect the rest of your networks](/admin/docs/guides/SOCIAL_ACCOUNTS.md) (LinkedIn, Instagram, TikTok, YouTube and more).
- ✍️ [Master content generation](/admin/docs/guides/GENERATE_CONTENT.md) (templates, hashtags, threads, campaigns).
- 📅 [Organize an editorial calendar](/admin/docs/guides/EDITORIAL_CALENDAR.md) to schedule weeks of content.

---

## ⚠️ If Something Goes Wrong

| Symptom | What to do |
|---|---|
| The browser can't open the panel (Step 1) | Check that you're using `http://` (not `https://`) and the right port (`4322`). If it still doesn't open, the service may be stopped: ask whoever manages the server to check it (steps in [Troubleshooting](/admin/docs/guides/TROUBLESHOOTING.md)). |
| Lost the 2FA code or the app (Step 2) | Without the app and without backup codes, another administrator has to reset your 2FA from `/admin/users` (edit your user → **Seguridad de la cuenta** → **Reiniciar 2FA**). That's why we save the backup codes in Step 2. |
| A network won't connect (Step 3) | LinkedIn, X, Facebook and Instagram need API credentials configured on the server — tell whoever installed the panel. Bluesky and Mastodon connect with just your credentials. Detail in [Social Accounts](/admin/docs/guides/SOCIAL_ACCOUNTS.md). |
| "Generate content" doesn't respond (Step 5) | It's almost always a missing AI model (Step 4) or an invalid API key. Go back to `/admin/settings/llm`, click **Test** on your configuration and read the message. |
| A scheduled post didn't publish | Check **Publicaciones** (`/admin/publications`): the status tells you if it failed and why (disconnected account, network down). You can retry from there. |

Still stuck? Search all the guides from `/admin/docs` or open **Ayuda** (`/admin/help`) from the sidebar.
