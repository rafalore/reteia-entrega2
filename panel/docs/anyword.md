---
title: Anyword AI writer connector (manual mode)
description: Use the Anyword connector in manual mode — API announced but not publicly documented — with a packaged prompt and paste-back flow into pending drafts.
audience: user
tags: [ai-writers, anyword, connector, manual-mode]
last_verified: 2026-09-21
status: draft
---

# Anyword AI writer connector (manual mode)

> [!WARNING]
> **Limitation:** Anyword announces an API ([anyword.com/api](https://www.anyword.com/api))
> but does not publish publicly documented endpoints; access is commercial /
> enterprise. Until verifiable public documentation exists, this connector
> deliberately does **not** invent endpoints and runs in **manual mode**: the
> panel packages a ready-to-paste prompt, you generate the text in Anyword,
> and paste the result back. The pasted text becomes a **pending draft** in
> the human review queue (HITL — nothing publishes automatically).

## What you need

- An Anyword account ([anyword.com](https://anyword.com)).
- No API key: there is nothing to connect in manual mode.

## Configuration

1. Go to **Configuración → Proveedores de contenido → Escritores IA**
   (`/admin/settings/content-providers/ai-writers`).
2. In the **Anyword** card, set **Estado** to `Activado` and click **Guardar**.

## Generating a draft

1. In the Anyword card, fill in **Tema** (required), **Descripción**,
   **Tono** and **Palabras clave**, then click **Preparar prompt**.
2. The panel shows a packaged prompt with instructions. Open Anyword in
   another tab and generate the content there.
3. Copy the result, paste it into the **Texto generado** textarea, adjust the
   **Título** if needed, and click **Guardar como borrador pendiente**.
4. Review and approve the draft in the review queue before publishing.

## Upgrading to API mode

If Anyword publishes public API documentation, this connector can be upgraded
to API mode following the same pattern as Writesonic / Copy.ai / Rytr /
Simplified (encrypted key in `app_settings`, Spanish error mapping, mocked
unit tests). Do not hardcode undocumented endpoints in the meantime.

## Troubleshooting

| Problem | Fix |
|---|---|
| "El conector Anyword está desactivado" | Enable it in the connector card and retry. |
| The pasted text was not saved | The content field cannot be empty; paste the generated text before saving. |
| I expected automatic generation | Anyword's API is not publicly documented; manual mode is the only honest integration today. |

## Reference

- Official site: [anyword.com](https://anyword.com)
- API page: [anyword.com/api](https://www.anyword.com/api)
- Related: [Content providers guide](/admin/docs/guides/CONTENT_PROVIDERS.md)
