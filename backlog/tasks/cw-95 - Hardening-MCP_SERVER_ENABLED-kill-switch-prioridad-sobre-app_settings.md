---
id: CW-95
title: 'Hardening: MCP_SERVER_ENABLED como kill-switch con prioridad sobre app_settings'
status: Done
assignee: []
created_date: '2026-10-15 23:30'
labels:
  - security
  - hardening
  - mcp
milestone: m-0
dependencies: []
ordinal: 9500
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Hallazgo post red-team con CT 1013 (octubre 2026): `reloadConfigFromDb()` en
`panel/src/config.ts` pisaba `config.mcp.enabled` con el valor de
`app_settings.mcp_server_enabled` siempre, anulando el env var
`MCP_SERVER_ENABLED`. Ese env var era el kill-switch del perímetro MCP usado en
el engagement; un write a `app_settings` (admin comprometido o atacante con
write a settings) podía apagar el perímetro sin tocar el entorno.

### Fix (mínimo, cw-95)
- `reloadConfigFromDb()` solo aplica `mcp_server_enabled` de la DB cuando
  `process.env.MCP_SERVER_ENABLED` NO está definido. La comprobación se hace en
  tiempo de llamada (no en import), así el kill-switch es efectivo aunque el
  env var se inyecte después del arranque.
- Comentario en `panel/src/config.ts` documentando la semántica.

### Consecuencia operativa conocida
El toggle MCP de la UI admin (`POST` que hace `setAppSetting('mcp_server_enabled', ...)`)
queda sin efecto en runtime cuando el env var está definido: el valor se guarda
en DB pero no se aplica hasta que se retire el env var. Es el comportamiento
deseado del kill-switch; documentado aquí para evitar confusión futura.

### Tests
- `panel/src/config-mcp-env-override.test.ts`: 5 casos (env false/true gana
  sobre DB true/false; DB aplica cuando no hay env; sin env ni DB no toca nada).
- Regresión sobre tests existentes que importan `./config` (57 pass).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
<!-- SECTION:NOTES:END -->
