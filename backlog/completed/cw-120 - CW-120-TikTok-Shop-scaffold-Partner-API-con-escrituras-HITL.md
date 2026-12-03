---
id: CW-120
title: 'CW-120 TikTok Shop: scaffold de la Partner API con escrituras HITL'
status: Done
assignee: []
created_date: '2026-09-20 20:55'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - tiktok
  - tiktok-shop
milestone: in-progress
dependencies: []
ordinal: 98100
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Scaffold opt-in del conector de TikTok Shop (`panel/src/tiktok-shop.ts`), separado del conector de contenido de TikTok:

**Toggle `tiktok_shop` (DEFAULT_OFF):**
- `isTiktokShopEnabled()` con override por `getFeatureOverride`.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "TikTok Shop (Partner API)").

**Cliente Partner API firmado:**
- `buildTiktokShopSignV2(appKey, timestamp, body)`: HMAC-SHA256 del app_secret sobre `app_key|timestamp|body` (null si falta secret).
- Requests con headers `x-tts-app-key` / `x-tts-timestamp` / `x-tts-signature` contra `https://open-api.tiktokglobalshop.com`; refusals explícitos: 429 rate limit, 422 payload rechazado (mensaje de TikTok incluido), credenciales faltantes.

**Lecturas read-only (gatean con 'Activalo desde Módulos → Redes: "TikTok Shop (Partner API)".' si OFF):**
- `getTiktokShopProducts({pageSize?, cursor?})` → GET `/products`.
- `getTiktokShopOrders({pageSize?, cursor?})` → GET `/orders`.
- `getTiktokShopFulfillment(orderId)` → GET `/orders/{id}/fulfillment` (exige orderId).

**Escritura con aprobación humana (HITL, patrón CW-116):**
- `requestTiktokShopOrderStatusUpdate(account, orderId, newStatus, note?)`: NO llama a la API; encola ítem `review` `pending` en `social_inbox_items` (channel `tiktok`, raw_json con order_id/new_status/note).
- `approveTiktokShopOrderStatusUpdate(reviewItemId)`: valida ítem (channel/item_type/status pending → 'La solicitud ya fue procesada'), POST `/orders/{id}/status` con `{order_status}`, marca ítem `replied`.

**Config:** sección `tiktokShop` en `src/config.ts` (`TIKTOK_SHOP_APP_KEY` / `TIKTOK_SHOP_APP_SECRET`); env vars también en `test-setup.ts` para evitar la carrera de evaluación de config.ts en workers de Bun.

**Wizard:** paso `cw120-shop` antes del paso `test` en `src/wizards/tiktok.ts`.

**Tests:** `src/tiktok-shop.test.ts` (NUEVO) con 14 tests: mock de fetch global + bandeja sqlite real (toggle OFF/ON, firma V2 estable y sensible a timestamp/body, productos ON con headers firmados y URL, productos OFF sin llamar a la API, 429 rate limit, pedidos ON, pedidos 422 con mensaje, fulfillment con/sin orderId, request OFF error, request ON encola pending sin ejecutar fetch, validación de parámetros, approve ejecuta POST + `replied` + no re-procesa, approve ítem inexistente, approve OFF). Registrado en `scripts/test-sectors.ts` (sector social, tests + sourcePrefixes) y count 162→163 en `src/test-state.test.ts`.

**Docs:** `docs/guides/TIKTOK_SHOP.md` (nueva: advertencia de que la Partner API requiere aprobación TikTok, camino de aprobación Partner paso a paso incl. HTTPS-only desde jun-2026, qué soporta el panel + tabla de troubleshooting; `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Verificación:** `bun test src/tiktok-shop.test.ts src/test-state.test.ts src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 94 pass / 0 fail. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
