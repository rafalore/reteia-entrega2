---
title: Screenshots y videos pendientes
description: Placeholders de screenshots y videos tutoriales que aún no tienen su archivo generado, con la guía donde se usan y cómo producirlos.
audience: internal
tags: [reference, screenshots, videos, pending, automation]
last_verified: 2026-09-06
status: draft
---
> [!INFO]
> Registro de placeholders `<!-- screenshot: ... -->` sin reemplazar y de videos tutoriales pendientes. No inventar imágenes: cada entrada se cierra solo cuando el archivo real existe en `docs/screenshots/` o `docs/videos/`.

# Screenshots y videos pendientes

## Screenshots pendientes

| Placeholder | Guía | Por qué falta | Cómo producirlo |
|---|---|---|---|
| `quick-start-install-terminal` | `docs/guides/GETTING_STARTED.md` (Paso 1) | Es una terminal SSH, fuera del alcance de los scripts de captura del panel. | Captura manual de `./install.sh` corriendo en una terminal, guardada como `docs/screenshots/quick-start-install-terminal.png`. |
| ~~`quick-start-login`~~ | `docs/guides/GETTING_STARTED.md` (Paso 2) | ✅ Reemplazado 2026-09-06: el script captura `/admin/login` antes de autenticar → `admin-login.png`. | — |
| ~~`quick-start-llm-wizard`~~ | `docs/guides/GETTING_STARTED.md` (Paso 4) | ✅ Reemplazado 2026-09-06: targets nuevos `/admin/wizards` y `/admin/settings/llm` → `panel-wizards.png`. | — |

**Script de captura usado (2026-09-04):** `scripts/capture-help-screenshots.ts` contra `http://127.0.0.1:4322` con el usuario `helpadmin`. Es el indicado por `docs/project/SKILL-reteia-docs.md` (paso 10 de sus reglas) porque captura las pantallas de admin que las guías embeben. Nota técnica: el login se hace vía API + inyección de cookie porque el redirect 302 post-login falla en Chromium con `net::ERR_FAILED` en este servidor.

Reemplazados en esta tanda: `dashboard`, `quick-start-connect-network` (→ `community.png`), `quick-start-generate` (→ `generate.png`) y `quick-start-schedule` (→ `review.png`).

## Videos pendientes

Last attempt: 2026-09-06

| Flow | Status | Error |
| --- | --- | --- |
| quick-start | ✅ recorded | - |
| connect-social | ✅ recorded | - |































