---
title: Cowork Plans
description: 1. Antes de lanzar agentes, lee SKILL-reteia-cowork.md para el protocolo completo. 2. Revisa MEMORY.md para el estado actual y decisiones arquitectónicas. 3.…
audience: internal
tags: [project, cowork, plans]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Planes de trabajo multi-agente activos para la documentación y evolución de Reteia. Antes de iniciar cualquier cowork lee [`SKILL-reteia-cowork.md`](./SKILL-reteia-cowork.md), [`MEMORY.md`](./MEMORY.md) y [`BACKLOG.md`](./BACKLOG.md).

# Cowork Plans

## Active plans

| Plan | File | Description | Status |
|---|---|---|---|
| Reteia Next Backlog v1.3 | `.reteia/cowork/plan.md` | Desarrollo de items no bloqueados: system console, WCAG audit, test reports dashboard, API reference, GDPR/LGPD checklist. | In progress |
| Documentación 1:1 + Manual del programador | `.reteia/cowork/plan-docs-programmer-manual.md` | Primera pasada de documentación exhaustiva: manual del programador, esquema de base de datos, arquitectura de seguridad, integración MCP y comentarios en código. | Completed |
| Documentación 1:1 — Fase 2 | `.reteia/cowork/plan-docs-1to1-phase2.md` | Unificación de `panel/docs/` como única fuente de verdad, índice maestro, guías faltantes, docs de license-server/browser-extension y sync final de skills/backlog. | Completed |
| Sincronización skills/memory | `panel/docs/project/CHANGELOG.md` | Unificación de skills y memoria bajo `panel/docs/project/`; actualización de originales en `.kimi/skills/` y `.kimi/mem/` para que apunten a la documentación canónica. | Completed |

## How to use

1. Antes de lanzar agentes, lee [`SKILL-reteia-cowork.md`](./SKILL-reteia-cowork.md) para el protocolo completo.
2. Revisa [`MEMORY.md`](./MEMORY.md) para el estado actual y decisiones arquitectónicas.
3. Revisa [`BACKLOG.md`](./BACKLOG.md) para saber qué está pendiente o bloqueado.
4. Crea o actualiza el plan en `.reteia/cowork/plan.md` y registra el estado en `.reteia/cowork/state.json`.
5. Lanza agentes especializados en paralelo; cada uno debe trabajar dentro de su contrato anti-colisión.
6. Al finalizar, actualiza [`MEMORY.md`](./MEMORY.md), [`BACKLOG.md`](./BACKLOG.md), [`CHANGELOG.md`](./CHANGELOG.md) y los skills afectados.

## Cowork conventions

> **Invariant rules — always apply. Full text and priority order in [`RULES.md`](./RULES.md): token saving > backlog tracking > docs/tests after dev.**

- **Anti-collision contracts are mandatory:** define allowed tables/files per agent before starting.
- **No shared hot files unless assigned:** evita tocar `src/index.ts`, `src/views.ts`, `src/help.ts`, `docs/guides/INDEX.md` sin asignación explícita.
- **New files pattern:** `src/<feature>-views.ts` / `src/<feature>-routes.ts`.
- **Tests + docs = done:** una slice sin tests ni docs no está completa.
- **Context checkpoint at ~70 %:** guarda estado, actualiza memoria/skills/backlog y compacta.
- **Max agents:** 2 coder + 1 explore/test en paralelo para controlar carga de RAM/contexto.
- **Token saving:** usar Ollama/scripts para resúmenes, drafts y verificaciones básicas; reservar asistente principal para arquitectura e integración final.

## Current non-blocked work streams (v1.3)

1. **System update/management console for deployed instances**
2. **WCAG 2.2 AA accessibility audit + fixes**
3. **Test reports and coverage dashboards**
4. **API reference auto-generation**
5. **GDPR / LGPD compliance checklist**

## Blocked work streams

- SgChat MCP E2E test (missing password/credentials).
- Meta/X/TikTok/Pinterest live OAuth (missing app credentials).
- LinkedIn Community Management API analytics approval.

## Related docs

- [`SKILL-reteia-cowork.md`](./SKILL-reteia-cowork.md)
- [`SKILL-reteia-watchdog.md`](./SKILL-reteia-watchdog.md)
- [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md)
- [`MEMORY.md`](./MEMORY.md)
- [`BACKLOG.md`](./BACKLOG.md)
- [`CHANGELOG.md`](./CHANGELOG.md)
- [`RULES.md`](./RULES.md)

## Last Updated

2026-08-23 — Added Reteia Next Backlog v1.3 plan; marked docs phases as completed.
