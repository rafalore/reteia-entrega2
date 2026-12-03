---
title: Generate Content
description: 1. Go to /admin/omni (Crear tab). 2. Write the brief, goal and tone. 3. Choose what to generate per channel (text and image). 4. Click "Generar para todos los canales". 5. Review the omnichannel drafts or the classic queue at /admin/review.
audience: public
tags: [guides, generate, content, omnichannel, omni]
last_verified: 2026-11-12
status: verified
lang: en
---
> [!TIP]
> This is the panel's main feature. The AI writes the content based on your brand, the brief and the per-channel context.

# 📝 Generate Content

Content generation lives in the **Omnichannel Center** (`/admin/omni`, **Crear** tab). The old `/admin/generate` route redirects here.

![Omnichannel Center — Crear tab](/admin/help-screenshots/omni-crear.png)

## ✍️ Step by step

1. In the sidebar, go to **Crear → Generar** (opens `/admin/omni`).
2. Write the **brief**: the idea, the offer or the topic. The more context you give, the better the per-channel adaptation.
3. Choose the **objetivo** (build brand awareness, drive engagement, bring traffic to your site, convert, build authority) and the **tono**.
4. Under **Opciones avanzadas** (optional) fill in:
   - **Audiencia** (e.g., owners of tech small businesses).
   - **Keywords** separated by commas.
   - **CTA** and **link** for the action you want people to take.
   - **Nivel de creatividad** (precise 0.3, balanced 0.7, creative 0.9).
   - **Verificar repetición de temas** before generating (on by default).
   - **Modo hilo para X** (a series of 3 to 10 connected posts instead of a single one).
5. Under **¿Qué generamos por canal?** pick the channels and, for each one, whether to generate **texto**, **imagen** or both. The setting is global and inherited per channel; if you change one, only that channel gets its own setting.
6. Click **Generar para todos los canales**.

## 📡 Supported channels

The center generates content adapted to **8 channels**: LinkedIn (perfil), LinkedIn (página), X / Twitter, Facebook, Instagram, TikTok, Blog and Email (Mailing Studio). Blog and Email are always available; the social networks need their account connected (you can see the status in the **Estado de conectores** section on the same screen, and connect them from [[linkedin|Channels]]).

> [!INFO]
> Character limits follow each network: X 280, LinkedIn 3000, Instagram and TikTok 2200.

## 📦 What happens after generating

- Each channel becomes an **omnichannel draft**: you see it in **Ver borradores omnicanal** (`/admin/omni/drafts`), where you can edit the text, adjust the image, approve or schedule.
- If you used **Modo hilo para X**, that thread goes to the classic review queue (`/admin/review`).

> [!TIP]
> If the system detects topics similar to recently published ones, it warns you with suggested angles before generating. You can still generate by confirming the warning.

---

## ✅ Edit and approve

1. Go to `/admin/omni/drafts` (omnichannel drafts) or `/admin/review` (classic queue, includes X threads).
2. Open the draft.
3. Edit the text if needed.
4. Approve it or request changes according to your role (see [/admin/docs/guides/REVIEW_WORKFLOW.md](/admin/docs/guides/REVIEW_WORKFLOW.md)).

> [!WARNING]
> If your role is **editor**, you cannot give final approval: your review stays marked and an **admin** must approve the draft to enable publication.

---

## 💡 Tips

- The more specific the keywords and the audience, the better the content.
- Use the master brand prompt at `/admin/prompts` to control the voice of all content.
- Don't use slang. Keep a professional and polite tone.

## Related guides

- [[SOCIALCORE_KIT]] — Launch kit for multi-network campaigns (**Kit de lanzamiento** tab of the same center).
- [[crosspost]] — Reuse content and publish to several accounts at once (**Reutilizar** tab).
- [/admin/docs/guides/GENERATE_IMAGE.md](/admin/docs/guides/GENERATE_IMAGE.md) — Generate images and hero images.
- [/admin/docs/guides/REVIEW_WORKFLOW.md](/admin/docs/guides/REVIEW_WORKFLOW.md) — Review and approval.
- [/admin/docs/guides/PUBLISH_CONTENT.md](/admin/docs/guides/PUBLISH_CONTENT.md) — Publish approved content.
- [/admin/docs/guides/EDITORIAL_CALENDAR.md](/admin/docs/guides/EDITORIAL_CALENDAR.md) — Organize scheduled publications.
