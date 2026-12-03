---
title: Editorial Calendar
description: The Editorial Calendar (/admin/social/calendar) displays all scheduled and published posts in a calendar view. It allows you to drag-and-drop items to reschedule them and detects conflicts due to the daily post limit.
audience: public
tags: [guides, editorial, calendar]
last_verified: 2026-11-12
status: verified
lang: en
---
> [!TIP]
> Only scheduled posts can be moved. Published posts appear in gray and cannot be relocated.

# 📅 Editorial Calendar

The **Editorial Calendar** (`/admin/social/calendar`) displays all scheduled and published posts in a calendar view. It allows you to drag-and-drop items to reschedule them and detects conflicts due to the daily post limit.

## What does this screen do?

- Displays items of type `scheduled` (scheduled, status `pending`) and `published` (already published, status `success`).
- Each item indicates channel, title, status, and associated campaign (with distinct color).
- Allows filtering by campaign.
- Supports **drag-and-drop** (and keyboard navigation) to change the date/time of a scheduled post.
- Validates the maximum number of posts per day (setting `calendar_max_posts_per_day`, default 5).

## Why is it useful?

It gives you a visual overview of everything that's going to be published, helps prevent saturating a single day, and allows quick reordering without editing each post individually.

## Prerequisites

- `social.view` permission.
- `social.edit` permission to move items.
- Posts with defined `scheduled_at` or `published_at`.

## Step-by-step guide

### Open the calendar

1. Go to **Ver qué pasó → Calendario** (`/admin/social/calendar`).
2. Navigate the month using the calendar controls.
3. (Optional) Filter by campaign using the selector (applies as a `campaign` parameter in the URL, so you can share the filtered link).

### Reschedule a post

1. Find the scheduled item you want to move.
2. Drag it to a new date/time slot (you can also focus it with the keyboard and move it).
3. Drop it.
4. The system sends the new date to `/admin/api/social/calendar/:id/move`.
   - If there's available space, the item moves.
   - If the daily limit is reached, an error appears, and the item returns to its original position.

### Detect conflicts

- Each day has a configurable limit of scheduled posts (counts `pending` posts for that day).
- If you try to exceed the limit, the movement is rejected, and the message "Limit of N scheduled posts for YYYY-MM-DD" appears.

### View details

- Click on an item to open a popover with the summary and a **View draft** link that takes you to the associated detail.
