---
id: CW-116
title: 'CW-116 Twitch: clip factory desde VOD con HITL'
status: Done
assignee: []
created_date: '2026-09-20 19:04'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - twitch
  - hitl
milestone: in-progress
dependencies: []
ordinal: 95000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Clip factory desde VOD con aprobación humana (HITL) en el conector de Twitch (`panel/src/twitch.ts`), detrás del toggle `twitch_clip_factory` (DEFAULT_OFF):

**Clip factory desde VOD:**
- `parseTwitchDuration()` — parsea duraciones de la API ("1h30m10s", "45m", segundos) a segundos.
- `listTwitchVods(accessToken, { clientId?, userId?, limit? })` → GET `/helix/videos?user_id=&type=archive&first=` → VODs `{id, title, url, durationSec, created_at, view_count}`.
- `proposeTwitchVodClips(vod, { count?=3, clipDurationSec?=60 })` — propone segmentos de 60 s espaciados con margen del 5% (sin solapar); VOD corto → un clip centrado; si no entra ninguno → vacío.

**Aprobación humana (HITL) en dos pasos sobre `social_inbox_items` (channel `twitch`, item_type `review`):**
- `requestTwitchClipApproval(account, vod, proposal)` — con el toggle ON encola la propuesta como ítem `review` pending (`external_item_id clip:<vodId>:<startSec>`, `raw_json` con VOD + propuesta serializados). No llama a la API de clips: el clip no existe hasta que una persona aprueba. Con toggle OFF devuelve error indicando dónde activarlo.
- `approveTwitchClip(account, reviewItemId)` — valida que el ítem exista y esté `pending`, crea el clip real (`createTwitchClip`) y marca el ítem `replied`; rechaza ítems inexistentes o ya procesados ("La solicitud ya fue procesada").

**UI:**
- `GET /admin/twitch/:id/vods` en `src/twitch-routes.ts` — lista VODs + propuestas + solicitudes pendientes; con toggle OFF muestra el aviso de activación.
- `POST /admin/api/twitch/:id/clips/request` — encola una propuesta (audita `create`).
- `POST /admin/api/twitch/:id/clips/approve` — aprueba y crea el clip (audita `publish`).
- `twitchVodsPage()` en `src/twitch-views.ts` y botón "Clips VOD" en el detalle de cuenta.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Clip factory desde VOD con aprobación (HITL)").

**Limitación documentada:** la API pública de clips captura el momento desde el stream en vivo (no acepta timestamps sobre VOD offline); los tiempos de la propuesta quedan en el ítem para edición manual.

**Wizard:** paso "Clip factory desde VOD con aprobación (CW-116)" en `src/wizards/twitch.ts`.

**Tests:** `src/twitch.test.ts` +9, 26 pass / 0 fail (toggle OFF default/ON override, parseTwitchDuration por formato, listTwitchVods con URL/parseo, propuestas espaciadas sin solapar, VOD corto centrado y vacío, request rechaza con toggle OFF, request encola ítem pending sin llamar a /helix/clips, approve crea el clip y marca replied, approve rechaza ya procesados).

**Docs:** `docs/guides/TWITCH.md` (sección "Clip factory desde VOD con aprobación (CW-116)" + endpoints + troubleshooting, `last_verified: 2026-09-17`), `docs/guides/ROUTE_MAP.md` (fila nueva `/admin/twitch/*`), `docs/project/CHANGELOG.md`.

**Verificación:** `bun test src/twitch.test.ts`: 26 pass / 0 fail. `bun test src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 68 pass / 0 fail en 5 archivos. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
