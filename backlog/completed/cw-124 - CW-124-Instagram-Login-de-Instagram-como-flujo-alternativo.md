---
id: CW-124
title: 'CW-124 Instagram: Login de Instagram (Instagram API with Instagram Login) como flujo alternativo'
status: Done
assignee: []
created_date: '2026-09-20 21:50'
updated_date: '2026-09-17 11:30'
labels:
  - connectors
  - instagram
  - oauth
milestone: in-progress
dependencies: []
ordinal: 98500
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Flujo alternativo de conexión para Instagram (`panel/src/instagram.ts`): la **Instagram API with Instagram Login**, que autoriza directamente en Instagram sin pasar por Facebook Login ni depender de la página de Facebook vinculada. El flujo clásico (Facebook Login / Graph API) sigue siendo el default y convive sin cambios.

**Toggle `instagram_login` (DEFAULT_OFF):**
- `isInstagramLoginEnabled()` con override por `getFeatureOverride`, después de `isInstagramResumableVideoEnabled`.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Login de Instagram (Instagram API con Instagram Login)").

**Funciones (CW-124):**
- `getInstagramLoginAuthUrl(state)` → URL de `https://www.instagram.com/oauth/authorize` con `client_id`/`redirect_uri`/`scope` (default `instagram_business_basic,instagram_business_content_publish`)/`response_type=code`/`state`. Requiere `config.instagramLogin.appId`; error de credenciales si falta.
- `exchangeInstagramLoginCode(code)` → POST form a `https://api.instagram.com/oauth/access_token` (`grant_type=authorization_code`) devuelve token corto (~1 h) + `user_id`; errores `error_message`/`error.message`.
- `exchangeInstagramLoginLongLivedToken(accessToken)` → GET `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=...` devuelve token de larga duración (~60 días) + `expires_in`.
- `detectInstagramAuthFlow(account)` → lee el campo `auth_flow` de la cuenta: `instagram_login` (o `login`) vs `facebook_login` (default si no hay metadata), con `hint` de migración a Instagram Login para cuentas del flujo clásico.

Las tres funciones de red gatean con error "Activalo desde Módulos" cuando el toggle está OFF.

**Config:** `src/config.ts` sección `instagramLogin`: `INSTAGRAM_LOGIN_APP_ID`/`INSTAGRAM_LOGIN_APP_SECRET`/`INSTAGRAM_LOGIN_REDIRECT_URI` (default `http://localhost:4322/admin/instagram/login-callback`)/`INSTAGRAM_LOGIN_SCOPE`. Credenciales separadas del flujo clásico (Facebook/Instagram Graph).

**Wizard:** paso `cw124-login` antes del paso `test` en `src/wizards/instagram.ts` (qué hace cada función, requisitos de app con Instagram Login habilitado, redirect URI del flujo y officialLink a la doc de Instagram API with Instagram Login).

**Tests:** `src/instagram.test.ts` +8 en describe `'Instagram Login (CW-124)'` (mock de fetch global; el test muta `config.instagramLogin` con credenciales de prueba): toggle OFF default/ON override, auth URL OFF error Módulos, auth URL ON con origin `instagram.com/oauth/authorize` + client_id/redirect_uri/response_type=code/state/scopes, auth URL sin appId error credenciales, exchange OFF sin fetch, exchange ON POST form con grant_type/client_id/client_secret/code + accessToken/userId, long-lived ON con GET `ig_exchange_token` + expiresIn, detectInstagramAuthFlow login/facebook/legacy con hint. 18 pass / 0 fail (10 baseline + 8 CW-124).

**Docs:** `docs/guides/INSTAGRAM_SETUP.md` (sección "Login de Instagram (CW-124)" con env vars, cambio código→token corto→larga duración, detección de flujo por cuenta, convivencia con el flujo clásico y requisito de cuenta profesional + página vinculada para el Graph API clásico; +2 filas troubleshooting: activar desde Módulos y credenciales no configuradas; `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Verificación:** `bun test src/instagram.test.ts src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 86 pass / 0 fail (18 instagram + 68 resto). `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
