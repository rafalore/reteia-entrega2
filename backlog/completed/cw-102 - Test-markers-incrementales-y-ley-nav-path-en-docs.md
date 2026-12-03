---
id: CW-102
title: 'Test-markers incrementales por sector + ley nav-path (Sección → Item) en guías de flujo'
status: Done
assignee: []
created_date: '2026-09-17 02:50'
updated_date: '2026-09-17 02:50'
labels:
  - testing
  - docs
milestone: in-progress
dependencies: []
ordinal: 102000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Dos entregas relacionadas por una misma deuda: la suite del panel (1751 tests, ~160 archivos) se corría entera siempre, y las guías de usuario citaban URLs crudas sin decir por dónde se llega desde el menú lateral.

**Parte 1 — Mecanismo de test-markers incrementales (panel):**

- `panel/scripts/test-sectors.ts` — mapa de 19 sectores (core, llm, agents, social, social-intel, knowledge, mcp, wizards, billing, reports, gauntlet, seo, connectors, routes, repurposing, ads, media, deploy, misc implícito) sobre los archivos trackeados de `src/**` + `scripts/migrate.ts`. `CORE_CROSS_CUTTING` (db, index, auth, config, logger, llm, tenant, security, views, test-setup, migrate, bunfig, package.json, tsconfig) cambia → todos los sectores STALE. 79 fuentes sin claimant caen en `misc` (0 tests hoy).
- `panel/scripts/test-state.ts` — CLI `status` / `update` / `list` / `files`; marker por sector en `panel/test-markers/*.json` (sha256 por contenido con `Bun.CryptoHasher`, `MARKERS_DIR` override para smokes).
- `panel/scripts/run-tests-marked.ts` — wrapper: si todo FRESH no corre nada; si hay STALE, corre solo los tests de esos sectores con `Bun.spawnSync` y actualiza markers al pasar.
- `panel/src/test-state.test.ts` — 12 tests (mapeo de archivos a sectores, resolución, edge cases).
- Scripts en `package.json`: `test:state`, `test:marked`, `test:marked:all`. Doc técnica: `panel/docs/developer/TEST_MARKERS.md`.
- Verificación: suite completa vía wrapper **1763 pass / 0 fail / 159 archivos** (baseline 1751 + 12 nuevos); smoke STALE con `MARKERS_DIR=/tmp` + archivo tocado → corrió solo el sector afectado; `tsc --noEmit` limpio.
- Salvedades: `scripts/record-tutorials-lib.test.ts` queda fuera (bunfig `root=./src`); los scripts del mecanismo no se hashean (no son src ni migrate.ts); los markers se commitean para que CI/agentes arranquen de un estado FRESH conocido.

**Parte 2 — Ley nav-path en documentación:**

- Regla nueva en `panel/docs/project/SKILL-reteia-docs.md` (Immutable rules §12) y refuerzo en `panel/.kimi-code/skills/comway-panel-docs/SKILL.md`: toda guía que describa un flujo MUST indicar el camino de menú lateral `**Sección → Item** (`/admin/ruta`)` además de la URL; mapa autoritativo en `src/views.ts`; deep links fuera del menú se citan URL-only como atajo, nunca con nav-path inventado.
- Sweep de 34 guías en `panel/docs/guides/` corregidas al formato (AB_TESTING, ANALYTICS, AUDIO_AI_SETUP, AUDIO_GENERATION, BRAND_SETUP, CASE_STUDIES, COMPETITOR_BENCHMARK, EDITOR, EMAIL_CHANNEL, ENGAGEMENT_PREDICTOR, GENERATE_IMAGE, GENERATE_VIDEO, GRAMMAR, GUARDRAILS, HASHTAGS, HUBSPOT_CONNECTOR, IMAGE_AI_SETUP, IMAGE_EDITOR, MASTER_PROMPT, MASTODON_SETUP, MEDIA_UPLOAD, PLAGIARISM, PUBLISH_CONTENT ES+EN, REPURPOSING, RESEARCH_CITATIONS, REVIEW_MANAGEMENT, SALESFORCE_CONNECTOR, SLACK_CONNECTOR, SLACK_NOTIFICATIONS, TELEGRAM, USERS_AND_ROLES, VIDEO_AI_SETUP, VIDEO_POST_PRODUCTION, VIDEO_TUTORIALS).
- Excluidas del sweep (criterio: guías de referencia/auditoría sin flujo de usuario, o URLs que no son flujo navegable): INDEX×2, MISSING_GUIDES, REPORTES_TESTS, AUDITORIA_WCAG, COEDITING, COLLISION, COLLISION_LOCKS, embed-widget, DEPLOY, SSL_SETUP, SERVER_SETTINGS, UPDATES, VIEWS, GENERAL_SETUP, CROSSPOST, CONTENT_TEMPLATES, LICENSE_MANAGEMENT, manuals/LXC2007_REFERENCE_MANUAL.
- Deep links válidos URL-only (no están en el menú lateral): `/admin/deploy`, `/admin/video-projects`, `/admin/drafts/new`, `/admin/media/upload`, `/admin/content-templates`, `/admin/grammar-config`, `/admin/wizard/grammar`, `/admin/license`, `/admin/audit-logs`, `/admin/profile`, `/admin/server-settings`, `/admin/settings/content-providers`, `/admin/ops/releases`.
<!-- SECTION:DESCRIPTION:END -->
