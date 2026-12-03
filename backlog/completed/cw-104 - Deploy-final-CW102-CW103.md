---
id: CW-104
title: 'Deploy final GoDaddy + restart servicio post CW-102/CW-103'
status: Done
assignee: []
created_date: '2026-09-17 06:45'
updated_date: '2026-09-17 06:45'
labels:
  - deploy
  - production
milestone: in-progress
dependencies:
  - CW-102
  - CW-103
ordinal: 104000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deploy final aprobado por el owner ("no dejes nada pendiente"). Ronda deployada: CW-102 (test-markers + ley nav-path) y CW-103 (validador determinista del planner, guardrails de piso del fallback Ollama, de-sesgo de image masters, menores SgChat). Suite pre-deploy: 1768 pass / 0 fail.

**Backup previo (~/backups/, timestamp 20260917-0638):**
- `comway-FINAL-post-cw103-deploy-20260917-0638.tar.gz` (353 MB) — repo completo sin `.git`, `node_modules`, `.astro`, `dist`, `dist-final-*`; INCLUYE `panel/node_modules` y `panel/database/panel.db` (estado exacto pre-deploy, con las filas de prompts ya corregidas por CW-103).

**Deploy estático GoDaddy (scripts/deploy.sh + rsync reteia):**
- AR → `public_html/` y PY → `public_html/comway.com.py/` vía deploy.sh (DEPLOY_SSH_KEY=~/.ssh/godaddy_comway, DEPLOY_SSH_HOST=dfofzs4xipny@comway). Build astro + restructure-urls.py sin errores, exit 0.
- Landing: `dist/reteia/` → `public_html/reteia/` — rsync sin cambios (CW-102/103 no tocaron la landing; contenido ES/EN ya estaba en vivo desde CW-98).
- Verificación en vivo: HTTP 200 en comway.com.ar, comway.com.py, /reteia/ y /reteia/en/.

**Restart del servicio (aprobado, ronda CW-101 en adelante):**
- `systemctl --user restart comway-panel.service` → `is-active` = active (PID nuevo 2736759). El servicio queda corriendo el código de CW-102/103 (incluye los fixes del peer-review de SgChat).
- Post-restart: `GET /health` → 200; `GET /admin/login` → 200; `GET /admin` → 302 a login; `GET /admin/agentic` sin sesión → 302 a login (gate del módulo habilitado; no 403/500).
- Flag `agentic_runtime` verificado ON (`feature_overrides`: única fila, enabled=1, como quedó en CW-101); los 4 triggers siguen sin override (default-OFF).

**Salvedades:**
- `panel/docs/chat-feedback.json` sigue modificado en el working tree y sin commitear (regla de la casa).
- El rsync de la landing fue no-op por diseño (nada cambió ahí); el deploy real de la ronda es el sitio AR/PY + el código del servicio.
<!-- SECTION:DESCRIPTION:END -->
