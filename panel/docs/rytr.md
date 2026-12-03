---
title: Rytr AI writer connector
description: Configure the Rytr connector to generate drafts via the Rytr API (app.rytr.me/v1) with automatic language/tone/use-case resolution.
audience: user
tags: [ai-writers, rytr, connector, configuration]
last_verified: 2026-09-21
status: draft
---

# Rytr AI writer connector

The Rytr connector generates draft text through the official Rytr API and
stores the result as a **pending draft** in the human review queue. Nothing is
ever published automatically (HITL).

## What you need

- A Rytr account ([rytr.me](https://rytr.me)). The free tier includes up to
  10,000 characters, enough to test the connector.
- An **API key**. The Rytr API authenticates with the header
  `Authentication: Bearer <key>` (note: `Authentication`, not `Authorization`).

## Configuration

1. Go to **Configuración → Proveedores de contenido → Escritores IA**
   (`/admin/settings/content-providers/ai-writers`).
2. In the **Rytr** card, set **Estado** to `Activado`.
3. Paste the **API key** (encrypted at rest, never logged).
4. Click **Guardar**, then **Probar conexión** — this calls `GET /v1/usage`
  for real, so a green result proves the key works.

## How generation works

The panel resolves the generation parameters automatically against the live
API, preferring Spanish and a convincing tone:

1. `GET https://app.rytr.me/v1/languages`, `/v1/tones`, `/v1/use-cases`.
2. Picks the Spanish language id, a suitable tone id, and a use case that
   accepts a free-text context input.
3. `POST https://app.rytr.me/v1/ryte` with
   `{ languageId, toneId, useCaseId, inputContexts, variations: 1, userId, format: 'text', creativityLevel: 'default' }`.
4. Extracts the text and creates a **pending draft**.

## Troubleshooting

| Error | Meaning | Fix |
|---|---|---|
| `401` | API key rejected | Check the key in the Rytr dashboard and reload it. |
| `403` | Access denied | Credits may have run out; check the Rytr plan. |
| `429` | Rate limit | Wait the indicated seconds and retry. |
| No languages/tones returned | The account has no API access | Check the Rytr plan; the free tier includes API usage. |
| Timeout (30 s) | No response from Rytr | Check the connection and retry. |

## Reference

- Official site: [rytr.me](https://rytr.me)
- API docs: [github.com/rytr-me/documentation](https://github.com/rytr-me/documentation)
- Related: [Content providers guide](/admin/docs/guides/CONTENT_PROVIDERS.md)
