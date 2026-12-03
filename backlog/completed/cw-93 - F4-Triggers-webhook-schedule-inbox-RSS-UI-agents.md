---
id: CW-93
title: 'F4: Triggers (webhook/schedule/inbox/RSS) + UI agents'
status: Done
assignee: []
created_date: '2026-09-15 22:27'
updated_date: '2026-09-16 04:42'
labels:
  - agents
milestone: in-progress
dependencies:
  - CW-89
ordinal: 92000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Event bus + triggers: webhook entrante, schedule (cron por tenant), inbox SgChat, RSS. Cada trigger = feature flag. Niveles de autonomia 0-2 en UI (v1: max Nivel 1; Nivel 2 solo acciones internas, opt-in explicito). Auto-aprobar por guardrail. Deny-list de acciones. Presupuestos ya de F1.
<!-- SECTION:DESCRIPTION:END -->
