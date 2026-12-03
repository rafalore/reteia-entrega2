---
id: CW-53
title: DS post-F3 follow-ups (design debt)
status: Done
assignee: []
created_date: '2026-09-08 23:47'
labels:
  - tech-debt
milestone: m-2
dependencies: []
ordinal: 52000
---

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Reemplazar confirm() nativo por el dialogo del design system en el resto del panel (hoy solo /admin/community) — ✅ 2026-09-21: componente global `cds-*` (`src/confirm-dialog.ts`), 0 confirm() nativos restantes en panel/src
- [ ] #2 deleteLayer del image editor sin confirmacion
- [ ] #3 Wizard de onboarding (wizardButton) sin redisenar
- [ ] #4 Hex hardcodeados de fallback en wizard-card (index.ts)
- [ ] #5 Mensajes flash err.message crudos en rutas no auditadas
- [ ] #6 2 violaciones ARIA preexistentes en /admin/social/calendar (grid sin role=row)
<!-- AC:END -->
