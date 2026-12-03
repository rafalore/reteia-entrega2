---
title: Login Y 2FA
description: How to log in to the panel with password + 2FA code and how to configure it for the first time.
audience: public
tags: [guides, login, 2fa]
last_verified: 2026-11-12
status: verified
lang: en
---
> [!WARNING]
> Panel access requires **password + 2FA**. Without both, you cannot enter.

# 🔐 Login and 2FA

## 🚪 Login

1. Go to the login URL:
   ```
   http://<IP_OF_THE_SERVER>:4322/admin/login
   ```
2. Fill in the three fields of the form:
   - **Username** (the one given to you when your account was created).
   - **Password**.
   - **2FA Code**: the 6-digit code from your authentication app.
3. Click on **Login**.

> [!IMPORTANT]
> All three fields are together on the same screen: username, password, and 2FA code. There are no separate steps.

> [!INFO]
> If you fail several attempts in a row, the panel temporarily blocks your IP for protection against brute force attacks. Wait for the minutes indicated in the message and try again.

---

## 📱 Configure 2FA (first time)

When an administrator creates your user, your 2FA is not yet configured. On your first login:

1. Enter your **username** and **password**.
2. In **2FA Code**, enter the initial code `100104` (the same for everyone; it only works while your 2FA is pending configuration).
3. Click on **Login**. The panel takes you to the **Configure Your Two-Factor Authentication** screen with a **QR code**.
4. Open an authentication app on your cell phone:
   - [Google Authenticator](https://support.google.com/accounts/answer/1066447)
   - [Microsoft Authenticator](https://support.microsoft.com/account-billing/set-up-an-authenticator-app-as-your-two-factor-verification-method-2d8ac239-a5f9-49f4-8c8d-f2a2a4b3f6f5)
   - [Authy](https://authy.com/guides/)
5. Tap **+** → **Scan QR Code** and point the camera at the QR code on the screen. If you can't scan, copy the **manual secret** that appears below the QR code.
6. Enter the 6-digit code displayed in the app.
7. Click on **Activate 2FA and enter**.

> [!IMPORTANT]
> The code changes every 30 seconds. If it gives an error, wait for the next one. Save the **manual secret** or a screenshot of the QR code in a safe place: it's your only way to recover access if you lose your cell phone.

---

## 🔑 Daily login with 2FA

1. Enter **username**, **password**, and the current **2FA Code** from your app.
2. Click on **Login**.

---

## 🆘 Lost your 2FA?

Without the code from your app (and without the backup secret), you cannot enter: you need an administrator to reset your 2FA.

> [!WARNING]
> The 2FA reset exists in the system (the administrator needs the *Manage Users* permission), but in this version **there is no button on the user screen**: it has to be done by the technical team with access to the server. Contact whoever manages your installation. Once reset, your account returns to the "2FA pending" state and you configure it again with the initial code when logging in.

---

## 🛡️ Security tips

- Never share your password, 2FA code, or backup secret.
- Use a long and unique password.
- Lock your computer when you're away.

> [!TIP]
> If you are an administrator and want to create users for your team, follow the [Users and Roles](/admin/docs/guides/USERS_AND_ROLES.md) guide.
