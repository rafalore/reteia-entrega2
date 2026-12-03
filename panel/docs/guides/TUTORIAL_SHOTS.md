---
title: Capturas reales de los tutoriales embebidos (auto-actualizables)
description: Cómo se generan y mantienen al día las screenshots reales que muestran los tutoriales embebidos en los wizards, con manifiesto de hashes y test anti-drift.
audience: developer
tags: [guides, wizards, tutorials, screenshots, testing]
last_verified: 2026-09-21
status: draft
---
# 📸 Capturas reales de los tutoriales embebidos (CW-128, shape PARITY CW-130)

Los paneles colapsables de tutoriales que embeben los wizards (CW-125/126/127, y el del First Run de CW-129) muestran, además del paso a paso, una **captura real de la ventana del panel** correspondiente a ese paso. No es una ilustración: es el HTML del wizard renderizado con el framework real y fotografiado con Chromium headless.

## Cómo funciona

- **Registro** (`src/wizards/tutorial-shots.ts`): `TUTORIAL_SHOT_WINDOWS` lista las 41 ventanas (`wizardId:stepId`) que embeben un tutorial. `CAPTURE_NOW` marca las 8 capturadas por ahora; el resto queda registrado como `pending`.
- **Manifiesto** (`public/docs-shots/manifest.json`): por cada ventana guarda el estado (`captured`/`pending`), la ruta del PNG (`shot`), el **sha256** del archivo (`shot_sha256`), el md5 del HTML renderizado del paso (`src_hash`) y la fecha de la última captura (`updated_ts`). Desde CW-130 los nombres de campo siguen el shape PARITY compartido con SgChat (`{src_hash, shot, shot_sha256, updated_ts}`): los hashes son deterministas por contenido — ningún timestamp entra en un hash — y `updated_ts` es metadata plana, nunca hasheada.
- **Render**: `renderTutorialPanel` (en `credential-tutorials.ts`) inserta la imagen con `tutorialShotImg(tutorialId)`, que busca en el manifiesto la primera ventana capturada de ese tutorial. Si no hay captura, no inserta nada: el panel nunca se rompe.
- **Test anti-drift** (`src/wizards/tutorial-shots.test.ts`): para cada ventana registrada renderiza el paso de nuevo (con las capturas deshabilitadas para no incluir el `<img>` en el hash) y compara el md5 del HTML con el `src_hash` del manifiesto. Si la interfaz cambió, el test falla con `UI changed for <key>, re-run: bun run tutorial-shots:capture --update`. Para las ventanas `captured` además verifica que el PNG exista en disco y que su sha256 coincida con el `shot_sha256` registrado. Un test aparte vigila la forma del manifiesto: si reaparece un campo legacy (`htmlHash`/`pngMd5`/`png`/`capturedAt`), falla.

## Regenerar las capturas

```bash
bun run tutorial-shots:capture                 # idempotente: captura las CAPTURE_NOW que falten,
                                               # refresca hashes de las pending, reporta drift
bun run tutorial-shots:capture -- --update     # fuerza re-captura de las 8 de CAPTURE_NOW
bun run tutorial-shots:capture -- --window onboarding:odoo   # captura una ventana puntual
```

El script (`scripts/capture-tutorial-shots.ts`) renderiza cada ventana con `renderStepBody` y el contexto canónico, arma una página standalone con los mismos CSS que sirve el panel (design tokens, accessibility, `wizardCss()`, `credentialTutorialCss()`, `onboardingCss()`), fuerza el `<details>` del tutorial abierto y dispara Playwright (chromium, viewport 1440×900, `fullPage`). **El tema de captura es dark**: el CSS de los wizards está diseñado sobre el tema oscuro (texto claro sobre cards oscuras), y capturar en light deja el texto ilegible.

## Añadir una captura nueva

1. Agregá (o verificá) la ventana en `TUTORIAL_SHOT_WINDOWS` con su `wizardId`, `stepId` y `tutorialId`.
2. Corré `bun run tutorial-shots:capture -- --window <wizardId>:<stepId>`.
3. El manifiesto queda actualizado y el test anti-drift la empieza a vigilar. Si la querés en el set que se recaptura con `--update`, agregá la key a `CAPTURE_NOW`.

## Compatibilidad de lectura (migración CW-130)

Los manifiestos escritos antes de CW-130 usaban campos legacy (`png`, `pngMd5`, `htmlHash`, `capturedAt`). `loadTutorialShotsManifest()` los detecta al leer, migra cada entry al shape PARITY en memoria y **reescribe el archivo una sola vez** (`shot_sha256` se recomputa desde el PNG en disco, así el invariante `sha256(archivo) === shot_sha256` se preserva sin re-capturar). Si el filesystem es de solo lectura, la migración en memoria alcanza para el proceso. Para migrar el manifiesto del repo basta con correr el script una vez:

```bash
bun run tutorial-shots:capture   # migra el manifiesto viejo y lo reescribe en el shape nuevo
```

## Notas

- El resolver de wizards del script y del test trata aparte a `onboarding`, `ads-onboarding` y `byok` (rutas dedicadas, fuera del registro genérico). Si se suma otro wizard con ruta propia, actualizar ambos (están marcados con "keep in sync").
- Los hashes de PNG son estables entre corridas en el mismo entorno (mismas fonts de Chromium). Si cambiás algo del stack de captura, volvé a correr con `--update` y commiteá el manifiesto.
- Las imágenes se sirven por la ruta fallback `/static/*` desde `public/docs-shots/`.
