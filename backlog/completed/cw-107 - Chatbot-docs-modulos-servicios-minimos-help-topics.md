---
id: CW-107
title: 'Chatbot de docs descubre módulos/servicios mínimos: help topics + contextual + tests'
status: Done
assignee: []
created_date: '2026-09-17 07:25'
updated_date: '2026-09-17 07:25'
labels:
  - docs
  - chatbot
  - help
milestone: in-progress
dependencies:
  - CW-105
ordinal: 107000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
El chatbot de documentación y la ayuda contextual cubren las guías nuevas de CW-105 (módulos y servicios mínimos) y los temas agentic que aún no tenían topic.

**`panel/src/help.ts`:**
- 4 topics nuevos en HELP_TOPICS (sección Configuración / IA, cross-related entre sí y con wizards/settings): `modules`, `agentic-runtime`, `agentic-approvals`, `goals`.
- CONTEXTUAL_HELP: `/admin/modules`→`modules`, `/admin/agentic`→`goals`, `/admin/agentic/new`→`goals`, `/admin/agentic/approvals`→`agentic-approvals`, `/admin/agentic/triggers`→`agentic-runtime`.
- Checklist 'advanced': item "Elegir funciones con el wizard de módulos" con `actionUrl:'/admin/wizard/modules'`.

**Tests chatbot (`panel/src/docs-chat.test.ts`, describe nuevo CW-107, 5 tests):**
- Índice contiene `guides/SERVICIOS_MINIMOS.md` y `guides/MODULOS.md` (buildChunkIndex lazy sobre docs/ reales).
- "¿cómo activo funciones del panel?" rankea MODULOS/SERVICIOS_MINIMOS en top 5.
- "¿qué es la bandeja de aprobaciones?" rankea AGENTIC_RUNTIME (heading presente).
- "¿cómo empiezo con lo mínimo?" rankea SERVICIOS_MINIMOS.
- buildFallbackAnswer enlaza `/admin/docs/guides/MODULOS|SERVICIOS_MINIMOS.md`.

**Verificación:** `bun test src/docs-chat.test.ts` 28 pass / 0 fail; suite completa 1792 pass / 0 fail (baseline 1768 + 19 service-tools CW-106 + 5 CW-107); `bunx tsc --noEmit` 0 errores; `bun run docs:validate` sin errores nuevos (solo deuda de baseline conocida).
<!-- SECTION:DESCRIPTION:END -->
