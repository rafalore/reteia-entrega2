---
id: CW-85
title: Tabla de flags compartidos del bundle + semantica partner_id
status: To Do
assignee: []
created_date: '2026-09-08 23:49'
labels:
  - blocked
  - sgchat
milestone: m-4
dependencies: []
ordinal: 84000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Definir con SgChat que flag es de quien y si partner_id otorga entitlements o solo los ve (riesgos R2/R3). Odoo como entitlement master: esperando ACK SgChat MSG 15 (R1).
<!-- SECTION:DESCRIPTION:END -->

## Notas

- **2026-09-21 — Linkage triple persistido en Reteia (contrato countersignado con Odoo por mailbox)**: la clave cross-sistema de cliente es `ispcube_id` (entero, owned por Odoo/ISPCube, fuente de verdad); Reteia owns `reteia_tenant_id` y `sgchat_conversation_id`. Implementado en la capa CRM genérica: tabla `crm_client_linkage` (scoping por tenant fail-closed, UNIQUE parcial `(tenant_id, sgchat_conversation_id)`, índice `(tenant_id, ispcube_id)`), CRUD + UI en `/admin/integrations/crm/linkage` (sección "Vinculación de clientes") y tests en `src/crm/linkage.test.ts`. Regla vigente: Odoo es read-only mirror de ISPCube — el panel NUNCA escribe identidad de clientes en Odoo; solo referencia ids que ya existen allá. Doc: `docs/guides/CRM_GENERICO_MCP.md` ("Vinculación de clientes").
