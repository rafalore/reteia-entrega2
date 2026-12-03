# Progreso: conector de Twitch

**Fecha:** 2026-08-24  
**Estado:** completado — listo para integración por el Lead.

## Resumen

Se implementó el conector completo de Twitch para el panel Reteia siguiendo el patrón de los conectores existentes (Mastodon/Bluesky para flujos de cuenta, WordPress para rutas separadas). Incluye capa de base de datos, API de Twitch, rutas Hono, vistas HTML, wizard de configuración, tests unitarios y guía de usuario.

## Archivos creados/modificados

- `scripts/migrate.ts` — agregada tabla `twitch_accounts` con columnas `id, name, client_id, client_secret, access_token, refresh_token, broadcaster_id, login, scopes, status, created_at, updated_at` e índices.
- `src/db.ts` — interfaz `TwitchAccount`, `decryptTwitchAccount` y helpers `getAllTwitchAccounts`, `getTwitchAccountById`, `createTwitchAccount`, `updateTwitchAccount`, `deleteTwitchAccount`.
- `src/config.ts` — sección `config.twitch` con `clientId`, `clientSecret`, `redirectUri`, `scope`, `botLogin`.
- `src/twitch.ts` — funciones de API: `getTwitchAuthUrl`, `exchangeTwitchCode`, `refreshTwitchToken`, `getTwitchUser`, `getTwitchChannelInfo`, `fetchTwitchStreamStatus`, `createTwitchClip`, `publishToTwitch` (chat con fallback a clip), `fetchTwitchEventSubSubscriptions`, `subscribeTwitchChatMessages`, `testTwitchConnection`, `formatTwitchError`.
- `src/twitch-views.ts` — páginas en español: `twitchAccountsPage`, `twitchAuthPage`, `twitchAccountDetailPage`, `twitchStreamStatusPage`.
- `src/twitch-routes.ts` — rutas Hono exportando `registerTwitchRoutes`:
  - UI: `/admin/twitch`, `/admin/twitch/auth-url`, `/admin/twitch/callback`, `/admin/twitch/:id`, `/admin/twitch/:id/stream`, `/admin/twitch/:id/test`, `/admin/twitch/:id/delete`.
  - API: `GET /admin/api/twitch/accounts`, `DELETE /admin/api/twitch/accounts/:id`, `POST /admin/api/twitch/:id/test`, `POST /admin/api/twitch/:id/publish`, `GET /admin/api/twitch/:id/stream`.
- `src/wizards/twitch.ts` — wizard paso a paso para crear la app en `https://dev.twitch.tv/console`.
- `src/wizards/index.ts` — registrado `twitchWizard` en `allWizards` y re-exportado.
- `src/twitch.test.ts` — 17 tests unitarios con mocks de `globalThis.fetch` (sin mockear `./db`).
- `docs/guides/TWITCH.md` — guía de usuario en español.

## Verificación

- `npx tsc --noEmit`: limpio, sin errores.
- `bun test src/twitch.test.ts`: 17 pass, 0 fail.

## Notas para el Lead

- No se tocaron los archivos compartidos protegidos: `src/index.ts`, `src/views.ts`, `src/help.ts`, `src/features.ts`, `docs/guides/INDEX.md`.
- `src/twitch-routes.ts` exporta `registerTwitchRoutes(app, requireAuth, renderHtml)` listo para ser importado y ejecutado en `src/index.ts`.
- Se usaron los permisos existentes `accounts.view` y `accounts.manage` para no requerir cambios en `src/rbac.ts`.
- El wizard quedó disponible en `/admin/wizard/twitch` al registrarlo en `src/wizards/index.ts`.
