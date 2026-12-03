---
title: Copy.ai AI writer connector
description: Configure the Copy.ai connector to run published workflows through its API (x-copy-ai-api-key) and store results as pending drafts.
audience: user
tags: [ai-writers, copy-ai, connector, configuration]
last_verified: 2026-09-21
status: draft
---

# Copy.ai AI writer connector

The Copy.ai connector runs a **published Copy.ai workflow** through the public
API and stores the output as a **pending draft** in the human review queue.
Nothing is ever published automatically (HITL).

## What you need

- A Copy.ai account with API access ([copy.ai](https://www.copy.ai)).
- An **API key** (`x-copy-ai-api-key` header), from the Copy.ai dashboard.
- A **Workflow ID** (usually `WFCG-` or `PKGW-` prefixed), copied from the
  **API** tab of the workflow you want to run. The workflow must be published
  as an API workflow.

## Configuration

1. Go to **Configuración → Proveedores de contenido → Escritores IA**
   (`/admin/settings/content-providers/ai-writers`).
2. In the **Copy.ai** card, set **Estado** to `Activado`.
3. Paste the **API key** (encrypted at rest, never logged).
4. Paste the **Workflow ID**.
5. Click **Guardar**, then **Probar conexión** (this calls the run list
   endpoint for real and verifies the workflow exists).

## How generation works

Copy.ai workflows are asynchronous. The panel:

1. `POST https://api.copy.ai/api/v1/workflow/{workflowId}/run` with
   `inputs: { topic, description, tone?, keywords? }` and
   `metadata: { source: 'reteia-panel' }`.
2. Polls `GET .../run/{runId}` every 2 seconds (up to 60 seconds) until the run
   completes.
3. Extracts the text output and creates a **pending draft**.

## Troubleshooting

| Error | Meaning | Fix |
|---|---|---|
| Missing Workflow ID | No workflow configured | Copy the Workflow ID from the API tab of the workflow in Copy.ai. |
| `401` | API key rejected | Regenerate the key in Copy.ai and reload it. |
| `403` | Access denied | Check that the plan includes API access and has credits left. |
| Run failed | The workflow errored server-side | Check the workflow inputs (required fields) and credits in Copy.ai. |
| No usable text | The workflow completed but returned no text output | Add/rename a text output in the workflow. |

## Reference

- Official site: [copy.ai](https://www.copy.ai)
- API docs: [docs.copy.ai](https://docs.copy.ai/docs/getting-started)
- Related: [Content providers guide](/admin/docs/guides/CONTENT_PROVIDERS.md)
