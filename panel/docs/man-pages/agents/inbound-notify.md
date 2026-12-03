---
title: NAME
description: inbound-notify.ts — Router de avisos para mensajes entrantes de la bandeja social (excluyente SgChat-primero / email-fallback a responsables del area, CW-144).
audience: developer
tags: [man, pages, agents, inbound-notify, social-inbox, sgchat, notifier, lead-responsibles, cw-144]
last_verified: 2026-09-29
status: draft
---
# NAME

inbound-notify.ts — Router de aviso para mensajes entrantes (CW-140, semantica
CW-144): cuando un comentario, mencion, mensaje privado o resena nuevo cae en
la bandeja social, el aviso es EXCLUYENTE: primero SgChat (chat integrado del
sitio); solo si SgChat no esta integrado o falla, email del notifier a los
responsables activos del area del item (o a la cadena global). Nunca silencio:
al menos un camino siempre se intenta. Responder es de Veneia/SgChat; el panel
solo informa.

# SYNOPSIS

```ts
import {
  maybeNotifyInboundItem,       // entry point sincrono para callers del inbox
  deliverInboundNotification,   // entrega async (tests): 'sgchat' | 'email' | null
  isInboundNotifyEnabled,       // gate del feature flag (default OFF)
  buildInboundNotifyMessage,    // resumen legible del item (tuteo)
  INBOUND_NOTIFY_FEATURE,       // 'inbound_notify'
  INBOUND_NOTIFY_IDENTITY,      // 'reteia-inbound-notify' (identity de chat.send)
  __setInboundSendersForTest,   // inyeccion de senders (tests only)
} from './inbound-notify';
```

# DESCRIPTION

Cadena de decision de `maybeNotifyInboundItem(item, opts)`:

1. **Gate**: feature flag `inbound_notify` via `getFeatureOverride` (row del
   tenant gana sobre la row global `''` (vacía); sin override = apagado). Toggleable
   desde Modulos (grupo *Interaccion con la audiencia*, junto a la bandeja).
   Fail-closed: error de lectura = apagado. Devuelve `'gated'` sin costo.
2. **Dedupe first-seen**: solo se avisa la PRIMERA vez que se ve un item
   (criterio: UNIQUE `channel + account_id + external_item_id`, mismo del
   upsert de `createSocialInboxItem`). El upsert no distingue insert de
   update, asi que los callers verifican existencia ANTES de crear con
   `getSocialInboxItemByExternalId` y pasan `itemDbId` para saltear el
   SELECT; sin `itemDbId` el router chequea el mismo. Item ya existente =
   `'existing'`, sin despachar nada: reprocesar el webhook es byte-identico.
3. **Despacho fire-and-forget** (`deliverInboundNotification`, semantica
   CW-144, revert de CW-143):
   - **Intento 1, SgChat**: si la integracion MCP esta enabled + reachable,
     `chat.send` con identity fija `reteia-inbound-notify` y el resumen
     (tipo + canal + autor + contenido citado + hora en timezone del tenant).
     Exito = `McpCallResult.ok === true` (`handoff`/`blocked_reason` del
     output se loguean, el HITL decide del lado de Veneia). Si acepta, NO hay
     email.
   - **Intento 2, email (SOLO si SgChat no esta integrado — sender null — o
     fallo)**: notifier del panel con evento `inbound_message` (reusa
     `notification_email_from`, mas notificacion interna y Slack).
     Destinatarios: responsables activos del area del item via
     `getActiveLeadResponsiblesForArea(item.area, tenantId)` (tabla
     `lead_responsibles`); sin area o sin responsables activos, la cadena
     global (`getEmailSubscriptionsForEvent('inbound_message')` U
     `notification_email_to`).
   - Resultado: `'sgchat'`, `'email'` o `null` (ambos fallaron, fail-open).
     El email es fallback, NUNCA aditivo: con SgChat integrado y OK no se
     duplica por email.

Todo es **fail-open absoluto**: ningun error de flag, dedupe, SgChat o email
tira ni retrasa al llamador HTTP. Con el flag apagado el modulo es no-op
byte-identico (solo la lectura del flag).

Puntos cableados (llaman `maybeNotifyInboundItem` despues de persistir, solo
si el item es first-seen):

- `src/index.ts`: `POST /webhooks/reteia/inbound` (fuente real hoy; tenant
  `'default'`: el inbox social es global).
- `src/social-intel/inbox-fetcher.ts` `saveInboxItems`: punto comun de la
  familia fetch (hoy todos los fetchers son placeholders que devuelven `[]`;
  queda cableado para cuando se implementen).

Los otros callers de `createSocialInboxItem` (linkedin, twitch, telegram,
twitter, tiktok, tiktok-shop) son items de la cola HITL de revision OUTBOUND:
no son inbound y NO se cablean.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/agents/inbound-notify.ts`
- Tests: `panel/src/agents/inbound-notify.test.ts`
- Related: `panel/src/db.ts` (`getSocialInboxItemByExternalId`, upsert del
  inbox, tabla `lead_responsibles`), `panel/src/mcp/sgchat.ts`
  (`sgchatChatSend`), `panel/src/notifier.ts` (evento `inbound_message`,
  override `recipients`), `panel/src/time-context.ts` (timezone del
  tenant), `panel/src/modules.ts` + `panel/src/features.ts` (flag
  `inbound_notify`), `panel/docs/man-pages/lead-responsibles.md`.

# SEE ALSO

- [lead-responsibles.ts](lead-responsibles.md)
- [ops-emitter.ts](ops-emitter.md)
- [notifications.ts](notifications.md)
- [goals.ts](goals.md)
