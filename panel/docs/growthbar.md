---
title: GrowthBar AI writer connector (manual mode)
description: Use the GrowthBar connector in manual mode — no public writing API — with a packaged prompt and paste-back flow into pending drafts.
audience: user
tags: [ai-writers, growthbar, connector, manual-mode]
last_verified: 2026-09-21
status: draft
---

# GrowthBar AI writer connector (manual mode)

> [!WARNING]
> **Limitation:** GrowthBar does not expose a public writing API. It is a
> Chrome extension / SEO tool, so this connector runs in **manual mode**: the
> panel packages a ready-to-paste prompt, you generate the text in GrowthBar,
> and paste the result back. The pasted text becomes a **pending draft** in
> the human review queue (HITL — nothing publishes automatically).

## What you need

- A GrowthBar account ([growthbarseo.com](https://www.growthbarseo.com)).
- No API key: there is nothing to connect.

## Configuration

1. Go to **Configuración → Proveedores de contenido → Escritores IA**
   (`/admin/settings/content-providers/ai-writers`).
2. In the **GrowthBar** card, set **Estado** to `Activado` and click **Guardar**.

## Generating a draft

1. In the GrowthBar card, fill in **Tema** (required), **Descripción**,
   **Tono** and **Palabras clave**, then click **Preparar prompt**.
2. The panel shows a packaged prompt with instructions. Open GrowthBar in
   another tab and generate the content there.
3. Copy the result, paste it into the **Texto generado** textarea, adjust the
   **Título** if needed, and click **Guardar como borrador pendiente**.
4. Review and approve the draft in the review queue before publishing.

## Troubleshooting

| Problem | Fix |
|---|---|
| "El conector GrowthBar está desactivado" | Enable it in the connector card and retry. |
| The pasted text was not saved | The content field cannot be empty; paste the generated text before saving. |
| I expected automatic generation | GrowthBar has no public API; manual mode is the only supported integration. If GrowthBar publishes a documented API, this connector can be upgraded to API mode. |

## Reference

- Official site: [growthbarseo.com](https://www.growthbarseo.com)
- Related: [Content providers guide](/admin/docs/guides/CONTENT_PROVIDERS.md)
