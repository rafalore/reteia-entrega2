---
id: CW-98
title: Deploy GoDaddy post-CW97 — backup, merge a main, image_master
status: Done
assignee: []
created_date: '2026-09-16 22:10'
updated_date: '2026-09-16 22:10'
labels:
  - deploy
  - production
milestone: in-progress
dependencies: []
ordinal: 97000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Tarea aprobada por el owner (backup + deploy + regeneración de image_master).

**Backup previo (~/backups/, timestamp 20260916-2159):**
- `comway-FINAL-pre-deploy-CW97-20260916-2159.tar.gz` (561 MB) — repo completo sin `node_modules` raíz, `dist`, `.astro`, `dist-final-*`; INCLUYE `panel/node_modules` y `.git` (restaurable tal cual).
- `panel-db-predump-image_master-20260916-2159.sql` (.dump completo) y `.db` (copia binaria) de `panel/database/panel.db` antes del UPDATE.
- `update-image-master-cw97-20260916.sql` — SQL exacto ejecutado.

**Merge a main:** fast-forward `c98a9ab..aad2992` (main quedó en aad2992, igual que feature/design-system-overhaul). Push a origin de main y feature. `panel/docs/chat-feedback.json` sigue sin commitear (regla del owner), preservado vía stash durante el merge.

**Deploy GoDaddy (scripts/deploy.sh + rsync reteia):**
- AR → public_html/ y PY → public_html/comway.com.py/ vía deploy.sh (DEPLOY_SSH_KEY=~/.ssh/godaddy_comway, DEPLOY_SSH_HOST=dfofzs4xipny@comway).
- Landing: `dist/reteia/` → `public_html/reteia/` (incluye contenido actualizado CW del agente + aprobaciones humanas + conectores, ES y EN).
- Verificación: 200 en comway.com.ar, comway.com.py, /reteia/ y /reteia/en/; contenido nuevo en vivo ("agentes de IA" ×2 en ES, "AI agents" ×2 en EN); screenshots responsive sin roturas de layout (overflow 384px en mobile = marquee preexistente, idéntico a producción previa).

**image_master (DB producción, fila id=3):**
- Antes: contenido con `{{company_name}}` pero identidad telco/Comway hardcodeada ("líneas de fibra óptica", "radioenlaces", "paneles solares").
- Después: seed multi-tenant canónico de `panel/scripts/migrate.ts` (CW-95 P4), con `{{company_name}}`, `{{primary_color}}`, `{{accent_color}}`, `{{text_color}}`, `{{muted_color}}`. 0 referencias a "fibra"/"Comway" en el prompt.

**Restart del servicio (2026-09-16, aprobado por el owner — ronda 2):**
- `systemctl --user restart comway-panel.service` ejecutado. Estado previo: active desde el 6-sep (código pre CW-89..99). El servicio quedó corriendo el código actual (incluye CW-89..CW-99).
- Verificación post-restart: `is-active` → active (PID nuevo 2691188); `GET /health` → 200; `GET /admin/login` → 200; `GET /admin` → 302 a login. Ningún flag nuevo activado.

**Pendiente fuera de scope (no aprobado):** ~~el servicio sigue corriendo código del 6-sep~~ — resuelto arriba. Activar el runtime agéntico (módulo `agentic_runtime`, OFF por default) sigue siendo decisión del owner.
<!-- SECTION:DESCRIPTION:END -->
