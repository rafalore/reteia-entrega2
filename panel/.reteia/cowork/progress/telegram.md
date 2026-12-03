# Progreso: conector de Telegram

**Fecha:** 2026-08-24  
**Estado:** completado — listo para integración por el Lead.

## Resumen

Se implementó el conector completo de Telegram para el panel Reteia siguiendo el patrón de los conectores existentes (Mastodon/Bluesky para flujos de cuenta). Incluye capa de base de datos, API de Telegram Bot, rutas Hono, vistas HTML, wizard de configuración, tests unitarios y guía de usuario.

## Archivos creados/modificados

- `scripts/migrate.ts` — agregada tabla `telegram_accounts` con columnas `id, name, bot_token, chat_id, username, status, metadata, created_at, updated_at` e índices.
- `src/db.ts` — interfaz `TelegramAccount`, `decryptTelegramAccount` y helpers `getAllTelegramAccounts`, `getTelegramAccountById`, `createTelegramAccount`, `updateTelegramAccount`, `deleteTelegramAccount`.
- `src/license.ts` — agregada `telegram_accounts` a `SOCIAL_ACCOUNT_TABLES`.
- `src/telegram.ts` — funciones de Bot API: `validateBotToken`, `getChatInfo`, `sendTelegramMessage`, `publishToTelegram`, `testTelegramConnection`.
- `src/telegram-views.ts` — páginas en español: `telegramAccountsPage`, `telegramAccountFormPage`, `telegramAccountDetailPage`.
- `src/telegram-routes.ts` — rutas Hono exportando `registerTelegramRoutes`:
  - UI: `GET/POST /admin/telegram`, `GET /admin/telegram/new`, `GET /admin/telegram/:id/edit`, `GET /admin/telegram/:id`, `POST /admin/telegram/:id`, `POST /admin/telegram/:id/delete`, `POST /admin/telegram/:id/test`.
  - API: `POST /admin/api/telegram/publish`.
- `src/wizards/telegram.ts` — wizard informativo de 5 pasos para crear un bot con BotFather y obtener el `chat_id`.
- `src/wizards/index.ts` — importado y registrado `telegramWizard` en `allWizards` y re-exportado.
- `src/rbac.ts` — **excepción justificada**: agregados permisos `telegram.view`, `telegram.manage` y `telegram.publish` a `DEFAULT_PERMISSIONS` y a los roles `admin`, `editor` y `viewer`. Sin estos permisos las rutas nuevas de `src/telegram-routes.ts` no funcionan.
- `src/telegram.test.ts` — 10 tests unitarios con mocks de `globalThis.fetch`.
- `docs/guides/TELEGRAM.md` — guía de usuario en español.

## Verificación

- `bunx tsc --noEmit`: limpio, sin errores.
- `bun test src/telegram.test.ts`: 10 pass, 0 fail.

Comando usado para los tests:

```bash
cd /home/claude/comway-FINAL/panel
NODE_ENV=test DATABASE_PATH=database/panel-test.db \
  YOUTUBE_CLIENT_ID=test-client-id \
  YOUTUBE_CLIENT_SECRET=test-client-secret \
  YOUTUBE_REDIRECT_URI=http://localhost:4322/admin/youtube/callback \
  bun test src/telegram.test.ts
```

## Notas para el Lead

- No se tocaron los archivos compartidos protegidos: `src/index.ts`, `src/views.ts`, `src/help.ts`, `src/features.ts`, `docs/guides/INDEX.md`.
- `src/telegram-routes.ts` exporta `registerTelegramRoutes(app, requireAuth, renderHtml)` listo para ser importado y ejecutado en `src/index.ts`.
- Se requirió modificar `src/rbac.ts` para crear los permisos específicos de Telegram (`telegram.view`, `telegram.manage`, `telegram.publish`) que usan las rutas nuevas.
- El wizard quedó disponible en `/admin/wizard/telegram` al registrarlo en `src/wizards/index.ts`.
