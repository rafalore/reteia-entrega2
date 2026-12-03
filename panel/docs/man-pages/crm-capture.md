---
title: NAME
description: capture.ts — Captura web de leads (formulario publico, endpoint anonimo /api/v1/leads/capture) con aviso lead_notify excluyente SgChat-primero / email-fallback a responsables del area (CW-144).
audience: developer
tags: [man, pages, crm, capture, leads, lead-notify, notifier, lead-responsibles, cw-144]
last_verified: 2026-09-29
status: draft
---
# NAME

capture.ts — Captura web de leads (CW-81): endpoint PUBLICO y anonimo para
que un formulario web de la landing mande leads directo a la cola de sync del
CRM generico (CanonicalLead de fuente `web`, dedup server-side
`reteia:<uuid>`). CW-144 (revert de CW-143): tras aceptar/encolar, si el flag
`lead_notify` esta ON, el aviso es EXCLUYENTE: primero SgChat (chat integrado
del sitio); solo si SgChat no esta integrado o falla, email a los responsables
activos del area del lead (o a la cadena global de notificaciones).

# SYNOPSIS

```ts
import {
  CAPTURE_FEATURE,                       // 'lead_web_capture' (gate de la captura)
  LEAD_NOTIFY_FEATURE,                   // 'lead_notify' (aviso, default OFF)
  LEAD_NOTIFY_IDENTITY,                  // 'reteia-lead-notify' (identity de chat.send)
  isCaptureEnabled,                      // gate: lead_web_capture AND crm_generic_mcp
  isLeadNotifyEnabled,                   // gate del aviso (fail-closed, default OFF)
  parseCaptureBody,                      // valida el body del form (422, honeypot, area)
  buildCaptureLead,                      // ParsedCapture -> CanonicalLead (fuente 'web')
  buildLeadCapturedNotification,         // ParsedCapture -> payload lead_captured
  deliverLeadCapturedNotification,       // entrega async (tests): 'sgchat' | 'email' | null
  maybeNotifyLeadCaptured,               // entry point sincrono: 'gated' | null
  __setLeadNotifySenderForTest,          // inyeccion del sender email (tests only)
  __setLeadNotifySgChatSenderForTest,    // inyeccion del sender SgChat (tests only)
} from './capture';
```

# DESCRIPTION

La ruta (`registerLeadCaptureRoute` en `src/crm/routes.ts`) opera SIEMPRE
sobre el tenant owner (`default`): la landing publica es del dueno del panel.
Nunca loguea el payload (datos personales). Anti-bots por honeypot: el campo
`website` (o `url`) tiene que venir vacio; con contenido se responde 422 con
un error generico (sin revelar el honeypot).

CW-144 agrega el campo opcional `area` al body: es el id canonico del area
(`ventas`, `soporte`, `administracion`, `marketing`; lista cerrada
`LEAD_AREAS` en `src/crm/canonical.ts`). `parseCaptureBody` valida contra esa
lista (valor invalido = 422) y `buildCaptureLead` la propaga al
`CanonicalLead.area`. El area enruta el email de fallback del aviso.

Cadena de la captura (fail-closed, OFF por default):

1. **Parse** (`parseCaptureBody`): JSON objeto, `name*` obligatorio, `email`
   con formato valido si viene, `connector_id` entero positivo opcional,
   `area` opcional contra LEAD_AREAS. Honeypot lleno = 422 generico.
2. **Gate**: `lead_web_capture` Y `crm_generic_mcp` ON para el tenant owner;
   si falta cualquiera: 403 (la captura misma sigue fail-closed, igual que
   antes de CW-143).
3. **Conector destino**: el del payload o el default con mapeo confirmado;
   sin conector: 404, mapeo sin confirmar: 409.
4. **Enqueue** (`enqueueQualifiedLead`): idempotente; la clave de dedup se
   genera server-side (`reteia:<uuid>`), el formulario no la controla.
5. **Aviso** (`maybeNotifyLeadCaptured`, semantica CW-144): SOLO si el lead
   fue aceptado y encolado (`inserted === true`; un duplicado nunca re-avisa)
   Y el flag `lead_notify` esta ON para el tenant owner. Fire-and-forget:
   `deliverLeadCapturedNotification` intenta en orden:
   - **Intento 1, SgChat**: `chat.send` con identity fija
     `reteia-lead-notify` y el resumen del lead (canal `leads`). Si acepta
     (`McpCallResult.ok === true`), el aviso ya esta entregado y NO hay
     email. `handoff`/`blocked_reason` del output se loguean (el HITL decide
     del lado de Veneia).
   - **Intento 2, email (SOLO si SgChat no esta integrado — sender null — o
     fallo)**: notifier del panel con evento `lead_captured` (type `info`).
     Destinatarios: responsables activos del area del lead via
     `getActiveLeadResponsiblesForArea(area, tenantId)` (tabla
     `lead_responsibles`); sin area o sin responsables activos, la cadena
     global (`getEmailSubscriptionsForEvent('lead_captured')` U
     `notification_email_to`), mas notificacion interna y Slack.
   - Resultado: `'sgchat'`, `'email'` o `null` (ambos fallaron, fail-open).
     NUNCA silencio: al menos un camino siempre se intenta.

**Fail-open absoluto del aviso**: cualquier error del flag, de SgChat o del
notifier se loguea y se traga; la captura (202) nunca se rompe ni se retrasa
por el aviso. La tarjeta del modulo en Modulos (grupo *Interaccion con la
audiencia*) es "Aviso de leads entrantes"; el paso `lead-notify` del wizard
general (first-run) persiste el flag y el paso skippable `lead-responsibles`
(CW-144, despues de `lead-notify`) puede dar de alta el primer responsable del
area via `applyWizardSave` (ausencia de la clave = no tocar, mismo criterio
que CW-138/140/143).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/crm/capture.ts`
- Route: `panel/src/crm/routes.ts` (`registerLeadCaptureRoute`)
- Tests: `panel/src/crm/capture.test.ts`, `panel/src/crm/responsibles.test.ts`
- Related: `panel/src/notifier.ts` (evento `lead_captured`, override
  `recipients`), `panel/src/crm/service.ts` (`isCrmGenericEnabled`,
  `enqueueQualifiedLead`), `panel/src/features.ts` + `panel/src/modules.ts`
  (flag `lead_notify`, DEFAULT_OFF), `panel/src/crm/canonical.ts`
  (`LEAD_AREAS`), `panel/src/db.ts` (tabla `lead_responsibles`),
  `panel/docs/man-pages/lead-responsibles.md` (ABM + enrutado),
  `panel/docs/man-pages/agents/inbound-notify.md` (misma regla excluyente
  del owner, CW-144).

# SEE ALSO

- [crm-connectors.ts](crm-connectors.md)
- [lead-responsibles.ts](lead-responsibles.md)
- [inbound-notify.ts](agents/inbound-notify.md)
- [notifier.ts](notifier.md)
