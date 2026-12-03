---
title: ParagraphAI AI writer connector (manual mode)
description: Use the ParagraphAI connector in manual mode — no public API — with a packaged prompt and paste-back flow into pending drafts.
audience: user
tags: [ai-writers, paragraphai, connector, manual-mode]
last_verified: 2026-09-21
status: draft
---

# ParagraphAI AI writer connector (manual mode)

> [!WARNING]
> **Limitation:** ParagraphAI does not offer a public API. It is a writing
> assistant app / keyboard, so this connector runs in **manual mode**: the
> panel packages a ready-to-paste prompt, you generate the text in the
> ParagraphAI app, and paste the result back. The pasted text becomes a
> **pending draft** in the human review queue (HITL — nothing publishes
> automatically).

## What you need

- A ParagraphAI account ([paragraphai.com](https://www.paragraphai.com)).
- No API key: there is nothing to connect.

## Configuration

1. Go to **Configuración → Proveedores de contenido → Escritores IA**
   (`/admin/settings/content-providers/ai-writers`).
2. In the **ParagraphAI** card, set **Estado** to `Activado` and click **Guardar**.

## Generating a draft

1. In the ParagraphAI card, fill in **Tema** (required), **Descripción**,
   **Tono** and **Palabras clave**, then click **Preparar prompt**.
2. The panel shows a packaged prompt with instructions. Open ParagraphAI in
   another tab (or the app) and generate the content there.
3. Copy the result, paste it into the **Texto generado** textarea, adjust the
   **Título** if needed, and click **Guardar como borrador pendiente**.
4. Review and approve the draft in the review queue before publishing.

## Troubleshooting

| Problem | Fix |
|---|---|
| "El conector ParagraphAI está desactivado" | Enable it in the connector card and retry. |
| The pasted text was not saved | The content field cannot be empty; paste the generated text before saving. |
| I expected automatic generation | ParagraphAI has no public API; manual mode is the only supported integration. |

## Reference

- Official site: [paragraphai.com](https://www.paragraphai.com)
- Related: [Content providers guide](/admin/docs/guides/CONTENT_PROVIDERS.md)
