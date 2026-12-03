---
id: CW-46
title: 'CRM connectors reales: HubSpot/Salesforce/Slack OAuth'
status: To Do
assignee: []
created_date: '2026-09-08 23:47'
labels:
  - blocked
  - sgchat
milestone: m-1
dependencies: []
ordinal: 45000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Skeletons entregados (DB tables, admin UI, wizards, guias). Scope conversacional CRM es de SgChat; Reteia consume via MCP cuando se exponga. OAuth real bloqueado hasta app credentials.
<!-- SECTION:DESCRIPTION:END -->

## Progreso

- **2026-09-21 — Capa CRM genérica vía MCP implementada** (`src/crm/`, feature flag `crm_generic_mcp`, OFF por default): CRUD UI+API de conectores MCP genéricos (HTTP JSON-RPC, auth cifrada en vault, "Probar conexión" con `initialize` + `tools/list`), motor de introspección con propuesta de mapeo sobre entidades canónicas (Lead/Contacto/Oportunidad/Cliente/Soporte; propone y nunca decide), ventana de mapeo `/admin/crm-mapping/:id` con confirmación humana, wizard de primer uso de 4 pasos y sync acotada de leads (idempotencia por hash tenant+conector+lead, backoff, cola visible). Guía viva: `panel/docs/guides/CRM_GENERICO_MCP.md`. Base genérica reusable para cualquier CRM con servidor MCP; los OAuth live por plataforma (HubSpot/Salesforce/Slack) siguen **To Do / bloqueados por credenciales de app**.
