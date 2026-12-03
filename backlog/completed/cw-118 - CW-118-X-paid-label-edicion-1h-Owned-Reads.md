---
id: CW-118
title: 'CW-118 X: paid label, edicion <1h, Owned Reads'
status: Done
assignee: []
created_date: '2026-09-20 19:04'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - twitter
  - x
milestone: in-progress
dependencies: []
ordinal: 97000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Mejoras SOTA del conector de X/Twitter (`panel/src/twitter.ts`), entregadas juntas:

**1. Paid label (toggle `twitter_paid_label`, DEFAULT_OFF):**
- `isTwitterPaidLabelEnabled()` (override por `getFeatureOverride`).
- `checkTwitterPaidLabel(tweetId, accessToken)`: GET `/2/tweets/:id?tweet.fields=promoted_metrics`; devuelve `isPaid: true` si alguna métrica promovida es > 0 y `impressions` (`promoted_metrics.impression_count`, 0 si no hay). Con toggle OFF, error que indica activarlo desde Módulos → Redes. Los promoted_metrics solo existen para cuentas con ads: en tuits orgánicos el resultado correcto es `isPaid: false`.

**2. Edición de tuits <1 h (toggle `twitter_tweet_editing`, DEFAULT_OFF):**
- `editTwitterTweet(accessToken, tweetId, newText)`: valida toggle, texto no vacío; lee `created_at` y `edit_history_tweet_ids` (GET `/2/tweets/:id`) y rechaza con 'Solo se puede editar un tuit dentro de la primera hora desde su publicación' si pasó la ventana de 1 h (`TWITTER_EDIT_WINDOW_MS`); luego `POST /2/tweets/:id` con `{ text }` y devuelve el resultado estándar. La edición real depende del plan de X (documentado en troubleshooting).

**3. Owned Reads (toggle `twitter_owned_reads`, DEFAULT_OFF):**
- `getTwitterOwnedReads(accessToken, userId)`: GET `/2/users/:id/tweets?max_results=25&tweet.fields=non_public_metrics,created_at`; devuelve `totalImpressions`, `tweetCount` y detalle por tuit `{id, impressions, createdAt}`.

**Registro:** los 3 toggles en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Etiqueta de contenido pagado en X", "Edición de tuits (menos de 1 h)", "Lecturas propias (Owned Reads) en X").

**Wizard:** paso "Paid label, edición de tuits y Owned Reads (CW-118)" en `src/wizards/twitter.ts` (los tres módulos vienen apagados + link a la doc oficial de X API v2).

**Tests:** `src/twitter.test.ts` +8, 14 pass / 0 fail (3 toggles OFF default/ON override, paid label OFF → error Módulos, ON con promoted_metrics → isPaid/impressions, ON sin promoted_metrics → isPaid false, edición OFF → error Módulos, edición >1 h → 'primera hora' sin POST, edición <1 h → POST `/tweets/:id` con `{text}`, Owned Reads OFF → error Módulos, ON → totalImpressions 400 con detalle por tuit).

**Docs:** `docs/guides/TWITTER_SETUP.md` (sección "Paid label, edición de tuits y Owned Reads (CW-118)" + troubleshooting: edición depende del plan de X, promoted_metrics solo con ads, `non_public_metrics` requiere acceso propio; `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Verificación:** `bun test src/twitter.test.ts`: 14 pass / 0 fail. `bun test src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 68 pass / 0 fail. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
