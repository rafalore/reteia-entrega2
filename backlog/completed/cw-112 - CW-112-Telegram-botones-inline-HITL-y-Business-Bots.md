---
id: CW-112
title: 'CW-112 Telegram: botones inline HITL y Business Bots'
status: Done
assignee: []
created_date: '2026-09-20 19:04'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - telegram
  - hitl
milestone: in-progress
dependencies: []
ordinal: 91000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Mejoras SOTA del conector de Telegram (`panel/src/telegram.ts`), entregadas juntas:

**1. Botones inline (inline keyboards):**
- Tipo `TelegramInlineButton` (`text` + `url` o `callback_data`) y builder `buildInlineKeyboard` (un botón por fila).
- `sendTelegramTextMessage` y `sendTelegramPhoto` aceptan `TelegramSendOptions.buttons` → agregan `reply_markup.inline_keyboard` al body (JSON en texto, campo form en foto).
- `sendTelegramMessage(..., options?)` expone el 4º parámetro.

**2. Aprobación HITL con botones inline (toggle `telegram_hitl_approval`, DEFAULT_OFF):**
- Con el toggle ON, `publishToTelegram` no publica directo: crea un ítem `review` pending en `social_inbox_items` (channel `telegram`, `raw_json` con el borrador serializado e `include_image`) y envía el borrador al chat con botones inline "✅ Aprobar y publicar / ❌ Rechazar" (`callback_data hitl:<itemId>:approve|reject`); devuelve `id: review:<itemId>`.
- Webhook público `POST /webhooks/telegram` (en `src/telegram-routes.ts`) protegido por el header `X-Telegram-Bot-Api-Secret-Token` contra `TELEGRAM_WEBHOOK_SECRET` (nuevo en `src/config.ts`; 503 sin secreto, 401 inválido). Al recibir el `callback_query`: valida el ítem (si ya fue procesado, avisa con `answerTelegramCallbackQuery`), publica el borrador guardado con `sendTelegramMessage` (aprobar) o archiva el ítem (rechazar), actualiza el estado (`replied`/`archived`) y audita todo. La decisión la toma siempre una persona; el webhook solo la ejecuta.
- Con el toggle OFF, el comportamiento es el histórico (publicación directa).
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Aprobación HITL por botones en Telegram").

**3. Business Bots (Telegram Business, Bot API 7.2+):**
- `getBusinessConnectionInfo(token, businessConnectionId)` → `getBusinessConnection`, devuelve `{id, userId, date, rights}` o error.
- `business_connection_id` opcional en envíos (`sendMessage`/`sendPhoto`) y en `testTelegramConnection`: si la cuenta lo trae, valida la conexión de negocio e informa el ID en el mensaje de resultado.
- La ruta `POST /admin/api/telegram/publish` acepta `business_connection_id` en el body.

**Wizard:** paso "Botones inline HITL y Business Bots" en `src/wizards/telegram.ts` (flujo de aprobación, configuración del webhook con `setWebhook` + `secret_token`, Business Bots).

**Tests:** `src/telegram.test.ts` +8, 17 pass / 0 fail (botones inline en reply_markup con url y callback_data, `answerTelegramCallbackQuery`, `getBusinessConnectionInfo` OK/error, test de conexión con Business, toggle OFF default/ON override, HITL encola ítem pending con botones inline y raw_json del borrador).

**Docs:** `docs/guides/TELEGRAM.md` (secciones "Aprobación HITL con botones inline (CW-112)" con configuración del webhook y "Business Bots" + troubleshooting, `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: las rutas puras de webhook quedan fuera por política del mapa (igual que otros webhooks externos).

**Verificación:** `bun test src/telegram.test.ts`: 17 pass / 0 fail. `bun test src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 85 pass / 0 fail en 6 archivos. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
