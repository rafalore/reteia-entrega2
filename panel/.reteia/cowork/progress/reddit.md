# Progreso: conector de Reddit

**Fecha:** 2026-08-24  
**Estado:** completado — listo para integración por el Lead.

## Resumen

Se implementó el conector completo de Reddit para el panel Reteia siguiendo el patrón de los conectores sociales existentes (Mastodon/Bluesky/Threads). Incluye la capa de base de datos, el cliente de API con OAuth de app instalada, rutas Hono, vistas HTML en español, wizard de configuración, tests unitarios y guía de usuario.

## Archivos creados/modificados

- `scripts/migrate.ts` — agregada tabla `reddit_accounts` con columnas `id, name, username, client_id, access_token, refresh_token, expires_at, scopes, status, profile_url, metadata, created_at, updated_at` e índice por `status`.
- `src/license.ts` — agregada `reddit_accounts` a `SOCIAL_ACCOUNT_TABLES`.
- `src/config.ts` — sección `config.reddit` con `enabled`, `clientId`, `redirectUri`, `scope`, `userAgent`.
- `src/db.ts` — interfaz `RedditAccount`, `decryptRedditAccount` y helpers `getAllRedditAccounts`, `getRedditAccountById`, `createRedditAccount`, `updateRedditAccount`, `deleteRedditAccount`.
- `src/reddit.ts` — funciones de API: `getRedditAuthUrl`, `exchangeRedditCode`, `refreshRedditToken`, `getRedditIdentity`, `publishRedditPost`, `fetchRedditInbox`, `testRedditConnection`, `formatRedditApiError`.
- `src/reddit-views.ts` — páginas en español: `renderRedditAccountsPage`, `renderRedditConnectPage`, `renderRedditAccountDetailPage`, `renderRedditTestPage`.
- `src/reddit-routes.ts` — rutas Hono exportando `registerRedditRoutes`:
  - UI: `GET/POST /admin/reddit`, `/admin/reddit/connect`, `/admin/reddit/auth-url`, `/admin/reddit/callback`, `/admin/reddit/:id`, `/admin/reddit/:id/test`, `/admin/reddit/:id/delete`.
  - API: `GET /admin/api/reddit/accounts`, `GET /admin/api/reddit/accounts/:id`, `POST /admin/api/reddit/accounts/:id/test`, `DELETE /admin/api/reddit/accounts/:id`.
- `src/wizards/reddit.ts` — wizard paso a paso para crear una app instalada en Reddit y completar el OAuth.
- `src/wizards/index.ts` — registrado `redditWizard` en `allWizards` y re-exportado.
- `src/wizards.test.ts` — actualizado el conteo de wizards a 33 y agregado `reddit` al listado de validación de redes sociales.
- `src/reddit.test.ts` — 19 tests unitarios con mocks de `globalThis.fetch` y CRUD real contra la DB de test.
- `test-setup.ts` — agregados defaults `REDDIT_ENABLED`, `REDDIT_CLIENT_ID`, `REDDIT_REDIRECT_URI`, `REDDIT_SCOPE`.
- `docs/guides/REDDIT.md` — guía de usuario en español.

## Verificación

- `bunx tsc --noEmit`: limpio, sin errores.
- `bun test src/reddit.test.ts`: 19 pass, 0 fail.
- `bun test src/wizards.test.ts`: 15 pass, 0 fail.

## Notas para el Lead

- No se tocaron los archivos compartidos protegidos: `src/index.ts`, `src/views.ts`, `src/help.ts`, `src/features.ts`, `docs/guides/INDEX.md`.
- `src/reddit-routes.ts` exporta `registerRedditRoutes(app, requireAuth, renderHtml)` listo para ser importado y ejecutado en `src/index.ts`.
- Se usaron los permisos existentes `accounts.view` y `accounts.manage` para no requerir cambios en `src/rbac.ts`.
- El wizard quedó disponible en `/admin/wizard/reddit` al registrarlo en `src/wizards/index.ts`.
- Las páginas UI se renderizan correctamente (verificadas en `src/reddit.test.ts`).
