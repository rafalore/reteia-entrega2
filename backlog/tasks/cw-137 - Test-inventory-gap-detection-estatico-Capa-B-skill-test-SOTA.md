---
id: CW-137
title: 'Test inventory + gap detection estático (Capa B del skill de test SOTA)'
status: To Do
assignee: []
created_date: '2026-09-26 05:30'
labels:
  - testing
  - sota
  - planning
milestone: m-0
dependencies: []
ordinal: 137000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Plan (brainstorming aprobado por owner el 2026-09-26) para un script estático `scripts/test-inventory.ts` que automatice el discovery del sistema y el gap analysis SIN LLM — la Capa B del skill `comway-panel-test`. Hoy esa auditoría se hace a mano (fue así como se detectaron los 6 settings huérfanos de CW-136); la máquina debe detectarla la próxima vez.

### Objetivo
1. Inventario: endpoints (rutas en `src/index.ts` + routers), agentes LLM (usos de buildSystemPrompt/routeAndGenerate), configs de UI (app_settings keys escritas por wizards/admin) vs consumidores (quién las lee), tablas DB (db.ts vs migrate.ts), funciones exportadas.
2. Gap analysis: qué endpoint/agente/config no tiene test que lo cubra; qué config de UI no tiene consumidor en código (detección de "solo en pantalla"); drift db.ts vs migrate.ts.
3. Salida: reporte Markdown + JSON en `docs/project/` (ej. `test-inventory-report.md`), con severidad, actualizable en cada corrida (`bun run scripts/test-inventory.ts`).

### Diseño (estático, parseo de fuentes — sin ejecutar el server)
- Endpoints: regex/grep sobre `src/index.ts` y routers por patrones de ruta (`.get(`, `.post(` + literals de path). Cross-check contra tests que contengan el path o el nombre del handler.
- Configs: inventario de keys de `app_settings` escritas (setAppSetting/applyWizardSave) y leídas (getAppSetting); una key escrita sin lectura = gap "solo en pantalla" (severidad HIGH, el bug-class de CW-136).
- DB: parsear CREATE TABLE/ALTER TABLE de `src/db.ts` y `scripts/migrate.ts`; diff de columnas por tabla = drift (bug-class users.email).
- LLM: rutas que llaman routeAndGenerate/generateWithOllama/callByokProvider; cruzar con tests que mockean o tocan esas rutas.
- Tests existentes: reutilizar `scripts/test-sectors.ts` (ya tiene la noción de sector) — el inventory NO duplica sector map, lo consume.
- Sin LLM, sin red, sin server corriendo: corre en <5s en frío. Sin dependencias nuevas (solo Bun stdlib + fs).

### Fases
- **B1 — inventario + reporte**: lo de arriba, salida Markdown/JSON, sin gate (informativo).
- **B2 — gate en test-state**: `src/test-state.test.ts` incorpora los gaps críticos (config escrita sin consumidor = fail) para que la suite lo atrape en CI.
- **B3 — golden snapshots de prompts** (P0 del skill): hashes de system prompt final por ruta; drift = fail. Requiere factor mínimo de testabilidad en builders si no existe.
- **B4 (opcional, con OK) — generación asistida por LLM (Ollama)** para tests de gaps detectados (Capa C). Nunca auto-merge.

### Criterios de aceptación
- [ ] `bun run scripts/test-inventory.ts` corre en <5s, sin red, sin server, sin deps nuevas.
- [ ] Detecta los 6 settings de CW-136 como "escritos pero sin consumidor" en el reporte (validación retrospectiva).
- [ ] Reporte legible por no técnico en la sección de resumen (🧑‍🤝‍🧑 severidades explicadas en lenguaje llano).
- [ ] B2: un test fixture con una config huérfana sintética hace fallar test-state.
- [ ] Sector map sin rotura: si el script agrega tests, se registran en `scripts/test-sectors.ts` + conteo en test-state (regla de oro).
- [ ] Suite completa verde (fail permitido único: flaky `Apply and rollback`).

### Restricciones
- No commit/push sin OK del owner. No deploy. Respetar skills: comway-panel (dev-contract), comway-panel-docs (doc 1:1), ux/ui donde toque UI.
- KISS: parseo estático con regex/heurísticas, cero AST parser pesado salvo que B1 lo justifique.

### Estado
Plan aprobado en brainstorming; esperando OK del owner para implementar B1.
<!-- SECTION:DESCRIPTION:END -->
