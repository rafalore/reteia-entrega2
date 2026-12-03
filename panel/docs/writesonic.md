---
title: Writesonic AI writer connector
description: Configure the Writesonic connector to generate draft posts through its public API (X-API-KEY), with HITL review.
audience: user
tags: [ai-writers, writesonic, connector, configuration]
last_verified: 2026-09-21
status: draft
---

# Writesonic AI writer connector

The Writesonic connector generates draft text through the Writesonic Business
API and stores the result as a **pending draft** in the human review queue.
Nothing is ever published automatically (HITL).

## What you need

- A Writesonic account with API access ([writesonic.com](https://writesonic.com)).
- An **API key** (`X-API-KEY` header), generated from the Writesonic dashboard.
  Each customer pays their own plan; the panel never shares keys between tenants.

## Configuration

1. Go to **Configuración → Proveedores de contenido → Escritores IA**
   (`/admin/settings/content-providers/ai-writers`).
2. In the **Writesonic** card, set **Estado** to `Activado`.
3. Paste the **API key**. It is encrypted at rest in `app_settings` and never
   logged. The field shows `••••••••` once saved; leave it as-is to keep the
   stored key.
4. Set the **Content Type** path segment used in the endpoint
   `/v2/business/content/{contentType}` (default: `paragraph-writer`).
5. Click **Guardar**, then **Probar conexión**.

> [!NOTE]
> Writesonic does not expose a free read endpoint, so the connection test
> validates the local configuration only. The API key is verified on the first
> real generation.

## Generating a draft

With the connector enabled, fill in **Tema** (required), **Descripción**,
**Tono** and **Palabras clave** in the card and click **Generar borrador**.
The panel calls `POST https://api.writesonic.com/v2/business/content/{contentType}?language=es&num_copies=1`
with `{ topic, description }` and creates a pending draft from the response.

## Troubleshooting

| Error | Meaning | Fix |
|---|---|---|
| `401` | API key rejected | Regenerate the key in the Writesonic dashboard and reload it in the connector. |
| `403` | Access denied | Your plan may not include API access or credits ran out; check the subscription. |
| `429` | Rate limit | Wait the indicated `Retry-After` seconds; if it repeats, review the plan. |
| Responded without text | The Content Type may not exist in your plan | Try another Content Type (e.g. `paragraph-writer`, `article-writer`). |
| Timeout (30 s) | No response from Writesonic | Check the connection/firewall and retry. |

## Reference

- Official site: [writesonic.com](https://writesonic.com)
- API docs: [writesonic.com/api](https://writesonic.com/api)
- Related: [Content providers guide](/admin/docs/guides/CONTENT_PROVIDERS.md)
