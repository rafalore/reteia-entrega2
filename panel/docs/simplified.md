---
title: Simplified AI writer connector
description: Configure the Simplified connector to generate drafts through the AI Writing API (Authorization: Api-Key) with article-writer, blog-generator or freestyle templates.
audience: user
tags: [ai-writers, simplified, connector, configuration]
last_verified: 2026-09-21
status: draft
---

# Simplified AI writer connector

The Simplified connector generates draft text through the Simplified AI
Writing API and stores the result as a **pending draft** in the human review
queue. Nothing is ever published automatically (HITL).

## What you need

- A Simplified account with API access ([simplified.com](https://simplified.com)).
- An **API key**, sent as `Authorization: Api-Key <key>`.

## Configuration

1. Go to **Configuración → Proveedores de contenido → Escritores IA**
   (`/admin/settings/content-providers/ai-writers`).
2. In the **Simplified** card, set **Estado** to `Activado`.
3. Paste the **API key** (encrypted at rest, never logged).
4. Choose the **Plantilla AI Writer**:
   - `article-writer` (default) — payload `{ topic_of_the_article, description }`.
   - `blog-generator` — payload `{ blog_title, blog_introduction, keywords[] }`.
   - `freestyle` — payload `{ what_are_you_looking_to_write, description }`.
5. Click **Guardar**, then **Probar conexión**.

> [!NOTE]
> Simplified does not document a free read endpoint, so the connection test
> validates the local configuration only. The API key is verified on the first
> real generation.

## Generating a draft

Fill in **Tema** (required), **Descripción**, **Tono** and **Palabras clave**
(keywords are forwarded for the `blog-generator` template) and click
**Generar borrador**. The panel calls
`POST https://api.simplified.com/api/v1/service/ai_writer/{template}` with
`{ no_variations: 1, creativity_level: 'original', output_language: 'es', payload }`
and creates a pending draft from the response.

## Troubleshooting

| Error | Meaning | Fix |
|---|---|---|
| `401` / `403` | Key rejected or plan without API | Regenerate the key or check the Simplified plan and credits. |
| `429` | Rate limit | Wait and retry; review the plan if it repeats. |
| Responded without text | Wrong template for the payload | Check the selected template in the connector card. |
| Timeout (30 s) | No response from Simplified | Check the connection and retry. |

## Reference

- Official site: [simplified.com](https://simplified.com)
- API docs: [simplified.readme.io](https://simplified.readme.io/reference/introduction)
- Related: [Content providers guide](/admin/docs/guides/CONTENT_PROVIDERS.md)
