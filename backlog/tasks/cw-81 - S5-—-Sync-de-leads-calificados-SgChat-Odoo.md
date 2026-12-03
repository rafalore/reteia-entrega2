---
id: CW-81
title: S5 — Sync de leads calificados SgChat -> Odoo
status: To Do
assignee: []
created_date: '2026-09-08 23:49'
labels:
  - blocked
  - sgchat
milestone: m-4
dependencies: []
ordinal: 80000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Oportunidades en Odoo desde leads calificados de SgChat. Pendiente division OK de SgChat (riesgo R4).
<!-- SECTION:DESCRIPTION:END -->

## Notas

- **2026-09-21 — Base de sync genérica disponible**: el sync de leads se apoya en la capa CRM genérica vía MCP (cw-46): mapeo confirmado por humano sobre entidades canónicas, push idempotente con backoff y cola visible (`crm_sync_queue`), endpoint `POST /admin/api/crm/leads`. Un puente MCP sobre Odoo (u otro CRM) queda cubierto por el flujo estándar; la división OK de SgChat (riesgo R4) sigue pendiente.
- **2026-09-21 — external_id pendiente de deploy en Odoo**: cuando Odoo confirme el campo `x_ext_lead_ref` deployado, la cola de sync (`crm_sync_queue`) debe emitir el `external_id` con formato `"<source>:<uuid>"` en el payload de push (p. ej. `"sgchat:<uuid-de-conversación>"`), alineado con el linkage triple persistido en `crm_client_linkage` (ver nota de cw-85). NOTA: NO implementar aún — el campo todavía no está deployado del lado Odoo.
- **2026-09-21 — Ingest M2M listo (contrato canonical v1)**: el sync ahora expone `POST /api/v1/crm/leads/ingest` (público, auth por `X-Reteia-Api-Key` por tenant guardada cifrada en `crm_ingest_api_keys`, reveal-once desde la pantalla de linkage). Valida el Lead canonical acordado por mailbox (`title*`, `score` 0..100, `kind` lead/opportunity), encola idempotente por `external_id` (`202`, duplicado = `200` sin duplicar), hace upsert del linkage triple si viene `ispcube_id`/`sgchat_conversation_id`, y queda detrás del flag `crm_generic_mcp` (OFF = 403). `enqueueQualifiedLead` acepta `externalId` de forma backward-compatible. Doc viva: sección "Ingest de leads M2M" en `panel/docs/guides/CRM_GENERICO_MCP.md`; tests en `panel/src/crm/ingest.test.ts` (16/16). **Pendiente**: countersign de SgChat del contrato v1 y deploy de `x_ext_lead_ref` en Odoo (ver nota anterior).
