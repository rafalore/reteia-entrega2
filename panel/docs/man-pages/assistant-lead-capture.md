---
title: NAME
description: leads.ts — Captura de leads del asistente AI-First del sitio (CW-145): parseLeadBody con honeypot, saveLead en SQLite (assistant_leads) y notifyLead por email SMTP directo (fail-open, booleano), single-tenant, sin cola CRM (diferencia con capture.ts del panel CW-81/144).
audience: developer
tags: [man, pages, assistant, leads, capture, smtp, cw-145]
last_verified: 2026-10-04
status: draft
---
# NAME

leads.ts — Captura de leads pedidos desde el chat del asistente AI-First del
sitio (CW-145). El formulario del widget (component_key `formulario`) POSTea
a `POST /api/leads`; el body se valida con honeypot, se persiste en
`assistant_leads` (SQLite) y se notifica por email SMTP directo. Todo
fail-open: un fallo de SMTP jamas rompe la respuesta.

# SYNOPSIS

```ts
import {
  parseLeadBody,      // (body: unknown) -> ParsedLead (honeypot -> nombre:'' = bot)
  saveLead,           // (data) -> id (insert, coalesce '' en NOT NULL)
  notifyLead,         // (lead) -> Promise<boolean> (SMTP, fail-open)
  markNotified,       // (id) -> void (notified = 1)
  buildLeadEmail,     // (lead) -> { subject, text }
  listLeads,          // (limit=50, offset=0) -> LeadRow[] (admin)
  __setMailerForTest, // inyeccion del mailer (tests only)
} from './leads';
```

# DESCRIPTION

**Parse** (`parseLeadBody`): JSON objeto. Honeypot: el campo `website`
tiene que venir vacio; con contenido se devuelve un ParsedLead con
`nombre: ''` (el caller responde 202 `{accepted:true}` generico sin
persistir nada y sin revelar el honeypot — mismo contrato que la captura
del panel). `nombre` y `email` son obligatorios (email con formato
`user@dominio.tld`); `telefono`, `empresa`, `mensaje`, `motivo`, `url` son
opcionales. Todos los strings se truncan a 2000 chars. `origen` default
`assistant`.

**Persistencia** (`saveLead`): insert en `assistant_leads`; las columnas
NOT NULL se coalescean a `''` (`?? ''`). Columnas: nombre, email,
telefono, empresa, mensaje, motivo, origen, url, session_id, notified
(0/1), created_at. `created_at` lo pasa `saveLead` como `Date.now()` (ms
INTEGER), aunque el default DDL es `datetime('now')`.

**Aviso** (`notifyLead`): email via `smtp.ts` (`sendEmailSmtp`,
credenciales `ASSISTANT_SMTP_*`) al PRIMER destinatario de
`config.leadRecipients` (lista de `ASSISTANT_LEAD_RECIPIENTS`). Devuelve
`Promise<boolean>` (true = aceptado). Fail-open absoluto: cualquier error
se traga y devuelve false; la ruta responde igual. Tras notificar,
`markNotified` marca `notified = 1`. La ruta responde **201**
`{ok, id, notified}` (o 202 solo en honeypot); sin recipients configurados
`notified` queda false y el lead igual se guarda.

**Admin**: `GET /api/admin/leads?limit&offset` (Bearer
`ASSISTANT_ADMIN_TOKEN`) lista via `listLeads` ordenado por `created_at`
DESC (sin filtro por notified).

**Diferencias con la captura del panel** (`panel/src/crm/capture.ts`,
CW-81/CW-144): aqui NO hay tenant (single-tenant, es el sitio del owner),
NO hay dedup server-side ni CanonicalLead/cola de sync al CRM, y el aviso
es email directo simple — no el circuito excluyente SgChat-primero del
panel. Es la version liviana para el servicio standalone del sitio.

Project: Comway site (comway-FINAL)
Author: Reteia Team
License: MIT

# FILES

- Source: `assistant/src/leads.ts`, `assistant/src/smtp.ts`
- Route: `assistant/src/server.ts` (`POST /api/leads`, admin
  `GET /api/admin/leads`)
- Related: `assistant/src/db.ts` (tabla `assistant_leads`),
  `assistant/src/config.ts` (`leadRecipients`, `smtp`)
- Tests: `assistant/src/leads.test.ts`
- Panel (otro sistema): `panel/docs/man-pages/crm-capture.md`

# SEE ALSO

- [assistant-orchestrator.ts](assistant-orchestrator.md)
- [assistant-widget.ts](assistant-widget.md)
- [crm-capture.ts](crm-capture.md)
