---
id: CW-105
title: 'Docs módulos y funciones on/off: MODULOS.md + SERVICIOS_MINIMOS.md + sweep licencias'
status: Done
assignee: []
created_date: '2026-09-17 07:20'
updated_date: '2026-09-17 07:20'
labels:
  - docs
  - modules
milestone: in-progress
dependencies: []
ordinal: 105000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Auditoría y documentación del sistema de funciones on/off del panel tras la eliminación del subsistema de licencias (todo opt-in con wizard, toggles OFF por default, sin gates de plan).

**Inventario verificado contra `panel/src/modules.ts`:**
- 8 módulos core (auth, brand, knowledge, composer, calendar, blog, docs, license-stub) — siempre activos, sin toggle.
- 27 funciones toggleables en 7 grupos: redes (3), IA (9), contenido (9), engagement (5), integraciones (6 incl. api_access), analítica (4), comercial (1). Suma total: 35 features.
- `DEFAULT_OFF_FEATURES`: `agentic_runtime` + 4 triggers (webhook/schedule/inbox/rss) — ningún preset los prende (applyPreset borra el override y el default es OFF).
- `PRESETS` exactos: esencial=[], estándar=[social_inbox, rss_feeds, reports, utm_builder, telegram, reddit, twitch], avanzado=estándar+[campaigns, ab_testing, bulk_scheduling, social_listening, agent_workflows, webhooks], total=todas las toggleables.
- premium=true es solo metadata descriptiva post-eliminación de licencias; no bloquea nada.

**Docs creadas/actualizadas (ley nav-path, mapa autoritativo `panel/src/views.ts`):**
- `panel/docs/guides/MODULOS.md` (reescrita): last_verified 2026-09-17, nav "Configurar → Módulos" (`/admin/modules`), tabla presets 1:1 con PRESETS reales, lista core de 8 exacta, nota de código `src/modules.ts`, TIP cross-link a SERVICIOS_MINIMOS.
- `panel/docs/guides/SERVICIOS_MINIMOS.md` (nueva): núcleo de 8 en tabla, wizard Configurar→Asistentes (`/admin/wizards`) + `/admin/wizard/modules`, orden progresivo de activación, sección de gestión por agentes con guardrails (ver CW-106) y bandeja Agentes→Aprobaciones (`/admin/agentic/approvals`).
- `panel/docs/INDEX.md`: 2 bullets en zona "⚙️ Panel de control" tras GENERAL_SETUP.
- `panel/docs/guides/ROUTE_MAP.md`: fila `/admin/modules` → MODULOS.md + SERVICIOS_MINIMOS.md, help topic `modules`.
- Sweep obsoleto: AGENTIC_RUNTIME.md (requisito "premium/licencia" reemplazado por activación default-OFF explícita; "Configuración →" → "Configurar →" x2; FAQ de licencia reescrita; bullet CW-106 de cambios de funciones en bandeja; last_verified 2026-09-17) y MANUAL_USUARIO.md (mismo fix x2 + last_verified).

**Verificación:** `bun run docs:validate` — links y mermaid OK; único error preexistente de baseline (BRAINSTORM-agentic-product.md sin last_verified, deuda Fase 1, no introducida acá).
<!-- SECTION:DESCRIPTION:END -->
