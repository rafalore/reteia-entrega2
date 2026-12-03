---
id: CW-119
title: 'CW-119 Reddit: runtime Devvit como modalidad opt-in'
status: Done
assignee: []
created_date: '2026-09-20 20:40'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - reddit
  - devvit
milestone: in-progress
dependencies: []
ordinal: 98000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Modalidad opt-in de runtime Devvit para el conector de Reddit (`panel/src/reddit.ts`), encima de la integración vía webhook/app existente:

**Toggle `reddit_devvit_runtime` (DEFAULT_OFF):**
- `isRedditDevvitEnabled()` con override por `getFeatureOverride`.
- Registrado en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Runtime Devvit para Reddit").

**API runtime (todas gatean con 'Activalo desde Módulos → Redes: "Runtime Devvit para Reddit".' si el toggle está OFF):**
- `DEVVIT_TRIGGER_EVENTS`: PostSubmit, CommentSubmit, PostDelete, CommentDelete, PostEdit, CommentEdit, AppInstall, AppUpgrade.
- `registerDevvitTrigger({ name?, event, executor })`: evento debe estar en la lista y executor no vacío; devuelve la especificación del trigger.
- `scheduleDevvitJob(name, cron, executor)`: valida cron de 5 campos.
- `verifyDevvitWebhookSignature(rawBody, signature, secret)`: HMAC-SHA256 hex con `createHmac`/`timingSafeEqual`, acepta prefijo `sha256=`; error si falta secret.
- `parseDevvitWebhook(rawBody, allowedTypes)`: JSON.parse + allowlist de `type`.
- `buildDevvitInteractivePost({ title, description? })`: devuelve `{ kind: 'devvit_blocks', title, description }`.

**Wizard:** paso `cw119-devvit` antes del paso `test` en `src/wizards/reddit.ts`.

**Tests:** `src/reddit.test.ts` +7 en describe `'Reddit CW-119: runtime Devvit'` (imports nuevos en el `await import('./reddit')` dinámico; `setFeatureOverride`/`clearFeatureOverrides` fusionados en el import existente de './db'; `createHmac` de 'crypto'). 26 pass / 0 fail.

**Docs:** `docs/guides/REDDIT.md` (sección "Runtime Devvit (CW-119, opt-in)" con tabla de cuándo conviene cada modalidad + 3 filas de troubleshooting; `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Verificación:** `bun test src/reddit.test.ts`: 26 pass / 0 fail. `bun test src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 68 pass / 0 fail. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
