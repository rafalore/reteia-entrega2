---
title: Troubleshooting Hub
description: Symptom-based troubleshooting hub. Find your category (Login, License, Publication, AI, Images/Video, Social Networks, Deploy), follow the diagnostic steps and, if nothing works, open a support ticket.
audience: public
tags: [guides, troubleshooting, solution, problems]
last_verified: 2026-11-12
status: verified
lang: en
---
> [!INFO]
> Start here if something's not working. Find your symptom category and follow the steps in order: probable cause → diagnosis → solution.

# 🛠️ Troubleshooting Hub

## 🔐 Login and Access

### "Invalid username or password"
- **Probable Cause:** Incorrect credentials or disabled user.
- **Diagnosis:** Check for typos, ensure caps lock is off and that your keyboard isn't set to another language. Try again slowly.
- **Solution:** If you still can't log in, ask an admin to reset your password from `/admin/users`.

> [!TIP]
> Complete login and 2FA guide is at [/admin/docs/guides/LOGIN_AND_2FA.md](/admin/docs/guides/LOGIN_AND_2FA.md).

### "Invalid 2FA code"
- **Probable Cause:** Code has expired (they last 30 seconds) or your phone's time is off.
- **Diagnosis:** Wait for the next code from the app and use it as soon as it appears.
- **Solution:** Enable automatic time on your phone (Settings → Date & Time → Automatic).

### Lost access to 2FA (phone broken, app deleted)
- **Probable Cause:** You no longer have the device that generated the codes.
- **Solution:** You can't recover it on your own, for security reasons. Contact an administrator: from `/admin/users` (edit your user → **Seguridad de la cuenta** → **Reiniciar 2FA**) they can reset your 2FA, and you'll set it up again at your next login.

---

## 💼 License

> [!INFO]
> The license system was removed from the panel. All features are always enabled and there is no `/admin/license` screen or license server anymore. If you see a license warning in an old version, update the panel from `/admin/settings/updates`. More detail (historic) in [/admin/docs/guides/LICENSE_MANAGEMENT.md](/admin/docs/guides/LICENSE_MANAGEMENT.md).

---

## 📣 Publication

### A post got stuck in "error" state
- **Probable Cause:** Social media token expired, account disconnected, or content rejected by the platform.
- **Diagnosis:** Go to `/admin/publications` and read the error message for the post. It tells you which network and why.
- **Solution:**
  1. If it's an expired token or disconnected account: reconnect the account from `/admin/accounts`.
  2. If the platform rejected the content, fix it and republish.
  3. If there are scheduled posts not sending, use the **Publicar agendadas ahora** button in `/admin/publications`.

### "Watchdog on cooldown" / publications paused
- **Probable Cause:** It's **normal**: the system detected a rate limit or exceeded quota on a network and temporarily pauses to protect your account.
- **Diagnosis:** Open `/admin/notifications`: the cooldown notification explains why and links to `/admin/app-settings`.
- **Solution:** Wait for the indicated cooldown period. Don't force manual publications during that time.

> [!IMPORTANT]
> Cooldowns exist so platforms don't block your account due to excessive posting. Respect them.

---

## 🤖 AI (text / LLM)

### LLM not responding or giving error
- **Probable Cause:** Misconfigured endpoint, invalid API key, or no credits.
- **Diagnosis:** Go to `/admin/settings` (the **Inteligencia artificial** card leads to `/admin/settings/llm`) and click the **Test** button on the LLM configuration you use. It shows if the connection works and the exact error if it fails.
- **Solution:**
  1. Verify the URL of the endpoint (complete, with `https://`).
  2. Verify the API key is correctly pasted, with no extra spaces.
  3. Confirm you have credits/balance with the provider.
  4. If the **Test** button works but something's still failing, check that the configuration is **Activa** and marked as **Default global** if you want it to be the primary one.

> [!TIP]
> If using Ollama (local models), the service has to be running on the server. Whoever manages the server can verify it with `systemctl status ollama`.
>
> The **Modelos** button of each configuration lists the models available from your provider: useful if you don't see the one you want to use.
>
> Advanced setup in [/admin/docs/guides/LLM_SETUP.md](/admin/docs/guides/LLM_SETUP.md).

---

## 🖼️ Images and Video

### Image generation failing
- **Probable Cause:** Inactive image config, API key without credits, or prompt with disallowed content.
- **Diagnosis:** Go to `/admin/image-configs` and verify there's at least one **Activa** configuration.
- **Solution:**
  1. Try another provider (create an alternative config in `/admin/image-configs`).
  2. Use the arrows **↑ / ↓** to raise the priority of the configuration that works.
  3. Verify the provider's API key and credits.
  4. Check that the prompt doesn't describe disallowed content: providers reject those requests.

> [!TIP]
> If images generate but don't display, verify the media directory with the check in `/admin/settings` (media section) or ask the administrator to do it.

### Video generation failing
- **Probable Cause:** Inactive video config or missing ffmpeg on the server.
- **Diagnosis:** Check `/admin/video-configs` (same idea as images: provider, API key, active).
- **Solution:** If the error mentions ffmpeg, the server needs it installed. The step-by-step guide is in [/admin/docs/guides/FFMPEG_HELPER.md](/admin/docs/guides/FFMPEG_HELPER.md) and also at `/admin/docs/ffmpeg-helper` from the panel.

---

## 🌐 Social Networks

### Can't publish on LinkedIn
- **Probable Cause:** Missing approved API products, wrong redirect URLs, or expired token.
- **Diagnosis:** Use the integrated diagnosis at `/admin/accounts/linkedin/diagnostics`: it shows connected accounts, the app's products, recent errors, and a button to test each account.
- **Solution:**
  1. Confirm the LinkedIn app has the correct redirect URLs and the products added (you can check the status at `/admin/linkedin/products`).
  2. If the token expired, reconnect the account from `/admin/accounts`.

### An account appears disconnected or failing (any network)
- **Probable Cause:** The platform revoked the token or it expired due to inactivity.
- **Diagnosis:** Go to `/admin/accounts` and click **Probar** on the account: it confirms whether the connection is still alive.
- **Solution:** If the test fails, reconnect the account with the **Conectar** button for that network.

> [!TIP]
> The general check of all networks is at `/admin/social/health`. Guides per network: [/admin/docs/guides/SOCIAL_ACCOUNTS.md](/admin/docs/guides/SOCIAL_ACCOUNTS.md).

---

## 🚀 Deploy

### A website deploy is failing
- **Probable Cause:** Expired destination server credentials, misconfigured site, or destination down.
- **Diagnosis:** Go to `/admin/websites` and click **Probar conexión** on the failing site: it tells you if the panel reaches the destination.
- **Solution:**
  1. If the connection fails, edit the site and verify credentials, remote path and deploy method.
  2. Check `/admin/deploy` for status and retry the publication.
  3. The site's publication status also appears in `/admin/publications`.

> [!TIP]
> Complete deploy guide at [/admin/docs/guides/DEPLOY.md](/admin/docs/guides/DEPLOY.md).

### Panel not responding (only if you manage the server)
- **Diagnosis and Solution:** Check and restart the system services:
  ```bash
  systemctl --user status comway-panel.service
  systemctl --user status comway-watchdog.service
  journalctl --user -u comway-panel.service -f
  systemctl --user restart comway-panel.service
  ```

---

## 🆘 Didn't find your problem?

- Check `/admin/notifications`: most system errors leave a notification with the details.
- Search the integrated help: `/admin/help` (guides by functionality) or `/admin/docs` (complete documentation).
- If you're an administrator or part of the operations team, check the service logs (`journalctl -u panel`) and the system status at `/admin/system`.
- If you're an end user, contact your system's administrator and tell them the symptom, on which screen it happened and the exact error text (or a screenshot).

> [!WARNING]
> Don't share your password or 2FA codes in a support ticket: no one from the team should ask for them.
