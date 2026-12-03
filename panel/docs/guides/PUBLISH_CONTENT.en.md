---
title: Publish Content on Networks and Blog
description: How to publish an approved draft on your websites (blog) and social networks, schedule posts, and use the bulk deploy assistant.
audience: public
last_verified: 2026-11-12
status: verified
tags: [publish, deploy, scheduling]
lang: en
---

This guide shows how to take an approved draft to your websites (blog) and social networks, schedule posts, and use the bulk deploy assistant.

> [!IMPORTANT]
> Only approved content by an admin can be published. If you're an editor, go through the review process first: [[REVIEW_WORKFLOW]].

## Before Publishing

- **Approval**: The draft must be in `approved` state (approved by an admin). See [[REVIEW_WORKFLOW]].
- **Connected Destinations**: Your social media and website accounts have to be connected with valid tokens. If an account is disconnected, the post will fail with authentication error. See [SOCIAL_ACCOUNTS](/admin/docs/guides/SOCIAL_ACCOUNTS.md).
- **Hero Image**: If content was generated with an image, the "Include hero image" checkbox is checked by default. Uncheck it if you don't want to publish the image.
- **Video**: To publish on YouTube or TikTok, select a **video project** in the form (required). See [[GENERATE_VIDEO]].

## Publish an Approved Draft

1. Go to **Revisar y publicar → Revisar** (`/admin/review`) and open the approved draft, or open it directly from `/admin/review/:id`.
2. In the **Publish** (or **Republish**) card:
   - Check the **destinations**: your websites (blog) and LinkedIn (personal, page, or community), X, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business, YouTube, Threads, and Mastodon accounts you want.
   - Confirm the **Include hero image** checkbox as needed.
   - If you choose YouTube or TikTok, select the **video project** from the list.
3. Choose **Now** or **Schedule**:
   - **Now**: publishes immediately upon submitting the form.
   - **Schedule**: choose a date and time; the post remains `pending` until the internal scheduler processes it.
4. Confirm. The panel shows the result of each destination and redirects to **Ver qué pasó → Publicaciones** (`/admin/publications`).

> [!TIP]
> If you need to adjust the text before publishing, use **Regenerate** from the draft detail to create another variant without losing the original. See [[GENERATE_CONTENT]].

## Scheduled Posts

Scheduled posts are saved with `pending` status and their date in `scheduled_at`. The panel runs an **internal scheduler** that periodically checks pending posts whose time has come and publishes them automatically. No system cron or open windows are needed.

To reschedule a pending post, use the [[EDITORIAL_CALENDAR]]: drag the card to another day/time or re-schedule it from its detail.

## Republish Existing Content

From **Ver qué pasó → Publicaciones** (`/admin/publications`):

1. Find the publication and click **View Draft** to open its original draft.
2. In the draft detail, the **Republish** card appears: choose destinations, image, video, and timing as with a new post.
3. Confirm. A new publication linked to the same draft is created.

> [!WARNING]
> Your plan's limit (`posts_per_month`) counts each new publication, including reposts. If you've reached your monthly limit, the panel will notify you with the plan message and offer an option to upgrade your plan.

## Bulk Deploy Assistant

The **Build & Deploy** (`/admin/deploy`) assistant is a 5-step wizard for publishing multiple contents at once and updating your site:

1. **Content**: Choose approved drafts to publish and/or existing posts to republish.
2. **Destinations**: Confirm the accounts and websites you want to reach.
3. **Build**: The panel compiles content (blog and assets).
4. **Deploy**: Uploads the build to your hosting.
5. **Publish**: Triggers network publications for selected contents.

> [!IMPORTANT]
> The **Publish** step of the assistant requires a successful previous deploy in the same run: the publish button only becomes active once the deploy is completed successfully.

## Common Errors

| Message | Meaning | Solution |
| --- | --- | --- |
| "Monthly post limit reached." (or plan message with count) | You've reached your `posts_per_month` plan limit | Wait for next month or upgrade your plan |
| "Error publishing to X" (or network name) | API failure for that network: expired token, disconnected account, or rate limit | Check the connection of the account in the panel and retry; some networks (IG, FB, TikTok, LinkedIn) limit frequency |
| Scheduled post doesn't go out at the right time | The internal scheduler processes in intervals; there may be a few minutes delay | Wait for the next cycle and check `/admin/publications` and [[ANALYTICS]] |
| Publish option not appearing | Draft is not approved by an admin | Request approval following [[REVIEW_WORKFLOW]] |

## Related Guides

- [[REVIEW_WORKFLOW]] — draft approval process
- [[EDITORIAL_CALENDAR]] — visual scheduling
- [[GENERATE_CONTENT]] — content creation and regeneration
- [[GENERATE_VIDEO]] — video projects for YouTube/TikTok
- [SOCIAL_ACCOUNTS](/admin/docs/guides/SOCIAL_ACCOUNTS.md) — connecting social media accounts
- [DEPLOY](/admin/docs/guides/DEPLOY.md) — detailed Build & Deploy assistant guide
- [[ANALYTICS]] — results of your publications
