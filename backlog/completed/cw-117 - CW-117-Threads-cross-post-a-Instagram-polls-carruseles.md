---
id: CW-117
title: 'CW-117 Threads: cross-post a Instagram, polls, carruseles'
status: Done
assignee: []
created_date: '2026-09-20 19:04'
updated_date: '2026-09-17 10:29'
labels:
  - connectors
  - threads
milestone: in-progress
dependencies: []
ordinal: 96000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Mejoras SOTA del conector de Threads (`panel/src/threads.ts`), entregadas juntas:

**1. Cross-post a Instagram (toggle `threads_crosspost_instagram`, DEFAULT_OFF):**
- `isThreadsCrosspostInstagramEnabled()` (override por `getFeatureOverride`).
- `publishThreadsPost(..., { crosspostToInstagram })`: con toggle ON agrega `is_feed_add: true` al container; con toggle OFF devuelve error que indica activarlo desde Módulos → Redes.
- En `src/index.ts`, `publishToThreads` propaga `draft.crosspost_instagram` a la opción.

**2. Encuestas/polls (toggle `threads_polls`, DEFAULT_OFF):**
- `publishThreadsPost(..., { pollOptions })`: con toggle ON valida 2–4 opciones no vacías ('Las encuestas de Threads requieren entre 2 y 4 opciones') y que el medio sea TEXT ('Las encuestas de Threads solo se permiten en hilos de texto'); agrega `poll: [{text},...]` al container. Con toggle OFF, error que indica Módulos.
- En `src/index.ts`, `draft.threads_poll_options` (array) se propaga como `pollOptions`.

**3. Carruseles (toggle `threads_carousels`, DEFAULT_OFF):**
- `createThreadsContainer` ahora acepta `mediaType: 'TEXT'|'IMAGE'|'VIDEO'|'CAROUSEL'` y un 6º parámetro `extraFields` (Object.assign sobre el body); CAROUSEL no exige URL y pone `text` solo si hay contenido.
- `publishThreadsCarousel(accessToken, threadsUserId, items: {imageUrl, text?}[], content, { crosspostToInstagram? })`: exige el toggle, 2–10 ítems con URL pública cada uno; crea children IMAGE con `is_carousel_item: true`, luego parent CAROUSEL con `children: ids.join(',')` y publica.
- En `src/index.ts`, si `draft.threads_carousel` tiene ≥2 ítems, `publishToThreads` llama a `publishThreadsCarousel` y devuelve su resultado.

**Registro:** los 3 toggles en `FEATURES_BASE` (`src/features.ts`), `DEFAULT_OFF_FEATURES` + `MODULE_GROUPS` (`src/modules.ts`, grupo Redes: "Cross-post a Instagram desde Threads", "Encuestas (polls) en Threads", "Carruseles en Threads").

**Wizard:** paso "Cross-post a Instagram, encuestas y carruseles (CW-117)" en `src/wizards/threads.ts` (los tres módulos vienen apagados + link a la doc oficial).

**Tests:** `src/threads.test.ts` +8, 18 pass / 0 fail (3 toggles OFF default/ON override, poll OFF → error Módulos, poll ON → container TEXT con `poll: [{text:'A'},{text:'B'}]`, poll de 1/5 opciones → 'entre 2 y 4', poll con imagen → 'solo hilos de texto', crosspost ON → `is_feed_add === true` / OFF → error, carousel OFF → error y ON → 2 children `is_carousel_item` + parent CAROUSEL `children: 'container-1,container-2'` + publish, carousel de 1 ítem → 'entre 2 y 10').

**Docs:** `docs/guides/THREADS_SETUP.md` (sección "Cross-post a Instagram, encuestas y carruseles (CW-117)" + troubleshooting: cross-post requiere IG Business vinculada y permisos adicionales de Meta, polls 2–4 solo texto, carrusel 2–10 imágenes con URLs públicas; `last_verified: 2026-09-17`), `docs/project/CHANGELOG.md`. `ROUTE_MAP.md` no se tocó: no hay rutas nuevas.

**Verificación:** `bun test src/threads.test.ts`: 18 pass / 0 fail. `bun test src/wizards.test.ts src/wizards/wizards-modules.test.ts src/modules.test.ts src/features.test.ts src/docs.test.ts`: 68 pass / 0 fail. `bunx tsc --noEmit` clean. `bun run docs:validate`: 0 errores.
<!-- SECTION:DESCRIPTION:END -->
