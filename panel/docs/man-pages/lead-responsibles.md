---
title: NAME
description: lead_responsibles — ABM de responsables de area de leads (tabla + CRUD en db.ts, rutas /admin/responsibles con RBAC email.edit, enrutado del email fallback de lead_captured e inbound_message, CW-144).
audience: developer
tags: [man, pages, crm, lead-responsibles, leads, notifier, rbac, cw-144]
last_verified: 2026-09-29
status: draft
---
# NAME

lead_responsibles — Responsables de area de leads (CW-144): la tabla y el ABM
admin que definen a quien le llega por email el aviso de `lead_captured`
(captura web) e `inbound_message` (bandeja social) cuando el chat integrado
SgChat NO esta conectado. Con SgChat integrado el aviso va por el chat y el
email no sale (semantica excluyente, ver man-pages de capture e
inbound-notify).

# SYNOPSIS

```ts
import {
  LeadResponsible,                 // row: id, tenant_id, name, email, areas (JSON), active (0|1)
  LeadResponsibleInput,            // { name, email, areas, active? }
  leadResponsibleAreas,            // row -> string[] (parsea el JSON, fail-safe)
  getAllLeadResponsibles,          // (tenantId = '') -> LeadResponsible[]
  getLeadResponsibleById,          // (id) -> LeadResponsible | undefined
  createLeadResponsible,           // (tenantId, input) -> LeadResponsible
  updateLeadResponsible,           // (id, Partial<LeadResponsibleInput>) (COALESCE; toca updated_at)
  deleteLeadResponsible,           // (id)
  getActiveLeadResponsiblesForArea,// (area, tenantId = '') -> LeadResponsible[] (active = 1 y area incluida)
} from './db';
```

# DESCRIPTION

**Tabla** (`src/db.ts`, migracion idempotente `CREATE TABLE IF NOT EXISTS`):
`lead_responsibles(id, tenant_id DEFAULT '', name, email, areas TEXT JSON
DEFAULT '[]', active INTEGER DEFAULT 1, created_at, updated_at)` + indice
`idx_lead_responsibles_tenant(tenant_id)`. `areas` guarda un JSON-array de ids
de `LEAD_AREAS` (`ventas`, `soporte`, `administracion`, `marketing` en
`src/crm/canonical.ts`); un responsable puede cubrir mas de un area.

**Enrutado**: los deliveries de fallback de `lead_captured`
(`deliverLeadCapturedNotification`) e `inbound_message`
(`deliverInboundNotification`) resuelven destinatarios con
`getActiveLeadResponsiblesForArea(area, tenantId)` y los pasan al notifier
como override `recipients` (`NotifyPayload.recipients` en `src/notifier.ts`):
si hay al menos uno, `sendConfiguredEmails` manda SOLO a ellos; si no hay
area o no hay responsables activos, cae en la cadena global
(`email_subscriptions` del evento U `notification_email_to`). Nunca silencio.

**ABM admin** (`registerLeadResponsiblesRoutes` en `src/crm/routes.ts`,
vistas en `src/crm/views.ts`, registro en `src/index.ts`): base
`/admin/responsibles`, 7 rutas (list / new / :id/edit / create / update /
:id/toggle / :id/delete), todas detras de `requireAuth(..., 'email.edit')`
(mismo patron RBAC que las suscripciones de email). Alta/ed validan nombre y
`EMAIL_RE`, filtran areas con `isLeadArea`, parsean el form con
`parseBody({ all: true })` (multi-select de checkboxes) y auditan con
`audit(c, 'create|update|delete', 'lead_responsible', id, ...)` de
`src/rbac.ts`. Entry points: link "Responsables del area" en la tarjeta de
captura (`/admin/integrations/crm`) y paso skippable `lead-responsibles` del
wizard general (alta opcional del primer responsable via `applyWizardSave`,
tenant `default`).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source (CRUD): `panel/src/db.ts` (tabla ~l.19352, CRUD ~l.6670)
- Source (routes): `panel/src/crm/routes.ts` (`registerLeadResponsiblesRoutes`)
- Source (views): `panel/src/crm/views.ts` (`leadResponsiblesListPage`,
  `leadResponsibleFormPage`)
- Wiring: `panel/src/index.ts` (registro de rutas + `applyWizardSave` general)
- Areas: `panel/src/crm/canonical.ts` (`LEAD_AREAS`, `isLeadArea`,
  `leadAreaLabel`)
- Tests: `panel/src/crm/responsibles.test.ts` (CRUD unitario + E2E de rutas),
  `panel/src/crm/capture.test.ts`, `panel/src/agents/inbound-notify.test.ts`,
  `panel/src/wizard-general-save.test.ts`
- Related: `panel/src/notifier.ts` (`NotifyPayload.recipients`).

# SEE ALSO

- [crm-capture.ts](crm-capture.md)
- [inbound-notify.ts](agents/inbound-notify.md)
- [notifier.ts](notifier.md)
- [db.ts](db.md)
