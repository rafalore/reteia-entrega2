---
title: Skills & Memory — Contexto De Agentes Reteia
description: Este documento es el punto de entrada para entender qué skill/memoria leer primero antes de trabajar en Reteia. Centraliza los vínculos entre los skills de…
audience: internal
tags: [project, skills, memory, contexto, agentes, reteia]
last_verified: 2026-11-11
status: draft
---
> [!INFO]
> Mapa canónico de los archivos de contexto de agentes Kimi para el proyecto Reteia. Estos archivos viven en `panel/docs/project/` como única fuente de verdad; las copias originales en `.kimi/skills/` y `.kimi/mem/` ahora apuntan aquí.

# Skills & Memory — Contexto de agentes Reteia

## Purpose

Este documento es el punto de entrada para entender qué skill/memoria leer primero antes de trabajar en Reteia. Centraliza los vínculos entre los skills de Kimi, la memoria del proyecto y los planes de trabajo multi-agente para evitar duplicación y versiones desfasadas.

## When to use

- Al iniciar cualquier tarea en Reteia: leer primero [`MEMORY.md`](./MEMORY.md) y [`BACKLOG.md`](./BACKLOG.md).
- Antes de delegar trabajo en paralelo: consultar [`COWORK_PLANS.md`](./COWORK_PLANS.md) y [`SKILL-reteia-cowork.md`](./SKILL-reteia-cowork.md).
- Al documentar una feature o actualizar guías: consultar [`SKILL-reteia-docs.md`](./SKILL-reteia-docs.md).
- Al investigar APIs/competidores antes de una nueva integración: consultar [`SKILL-reteia-sota.md`](./SKILL-reteia-sota.md).
- Al retomar una sesión larga o recuperarse de un límite de cuota: consultar [`SKILL-reteia-watchdog.md`](./SKILL-reteia-watchdog.md).

## How to use

1. Lee este índice para ubicar el skill/memoria relevante.
2. Abre el archivo canónico correspondiente en `panel/docs/project/` (columna _Canonical guide_).
3. Si el archivo original en `.kimi/skills/` o `.kimi/mem/` aún contiene información más reciente, sincronízala en la copia de `panel/docs/project/` y actualiza el original para que solo apunte aquí.
4. Tras cualquier cambio significativo, actualiza [`MEMORY.md`](./MEMORY.md), [`BACKLOG.md`](./BACKLOG.md) y [`CHANGELOG.md`](./CHANGELOG.md).

## Kimi skills

| Skill | Propósito | Cuándo usarlo | Guía canónica |
|---|---|---|---|
| `reteia-project` | Contexto maestro del proyecto: paths, stack, reglas, onboarding, estado actual. | Antes de cualquier tarea en Reteia. | [`SKILL-reteia-project.md`](./SKILL-reteia-project.md) |
| `reteia-cowork` | Protocolo de trabajo multi-agente en paralelo: roles, prompts, anti-colisiones. | Para tareas grandes que requieren agentes especializados. | [`SKILL-reteia-cowork.md`](./SKILL-reteia-cowork.md) |
| `reteia-watchdog` | Persistencia de estado, monitoreo y recuperación ante rate limits o caídas. | En sesiones largas o cuando se reanuda trabajo. | [`SKILL-reteia-watchdog.md`](./SKILL-reteia-watchdog.md) |
| `reteia-test` | QA: capas de test, comandos, criterios de aceptación, accesibilidad y performance. | Antes de integrar o declarar una tarea terminada. | [`SKILL-reteia-test.md`](./SKILL-reteia-test.md) |
| `reteia-docs` | Workflow de documentación: tipos de docs, convenciones, checklist de calidad. | Al crear o actualizar guías y manuales. | [`SKILL-reteia-docs.md`](./SKILL-reteia-docs.md) |
| `reteia-sota` | Investigación state-of-the-art: APIs, competidores, mejores prácticas, tecnología de frontera. | Antes de diseñar una nueva feature o integración. | [`SKILL-reteia-sota.md`](./SKILL-reteia-sota.md) |
| `reteia-pwa` | Estrategia PWA y app-nativa: responsive, service worker, manifest, futuro Capacitor. | Para trabajo de UI/UX móvil o instalación. | [`SKILL-reteia-pwa.md`](./SKILL-reteia-pwa.md) |
| `design-system` | Sistema de diseño del panel: tokens, temas claro/oscuro, accesibilidad WCAG AA, microcopy, reglas de componentes. **Obligatorio antes de cualquier trabajo de UI.** | Antes de cualquier tarea de UI/estilos en el panel. | [`SKILL-design-system.md`](./SKILL-design-system.md) |
| `reteia-quality-guardrails` | Arquitectura de guardrails de calidad para contenido generado por IA: opciones por prompt, inyección en system prompts y escáner de frases genéricas. | Al agregar/modificar opciones de calidad, mantener el escáner o integrar guardrails en prompts. | [`SKILL-reteia-quality-guardrails.md`](./SKILL-reteia-quality-guardrails.md) |
| `reteia-auto-dev` | "Ahora desarrolla" trigger: auto-load rules, backlog and state before writing code. | When the user says "ahora desarrolla" or asks to continue/implement a feature. | [`SKILL-reteia-auto-dev.md`](./SKILL-reteia-auto-dev.md) |

## Formal skills loader (SOTA phase 4.2 — 2026-11-11)

Los `SKILL*.md` de esta carpeta tienen **anatomía formal** y un cargador en código (`src/skills-loader.ts`, SOTA fase 4.2):

- **Frontmatter YAML obligatorio** en cada `SKILL*.md`: `name`, `description`, `version`. Opcionales: `triggers` (lista), `tools` (lista). El loader recorre `docs/project/` (`DEFAULT_SKILLS_DIR`), matchea `SKILL*.md` y es fail-safe por archivo (try/catch: un archivo roto no tumba al resto).
- **Progressive disclosure**: `skillIndexForPrompt()` inyecta solo `name + description + version` al contexto del agente; el cuerpo completo se lee lazy vía `activateSkill(name)`, solo cuando el agente declara el skill activo. Así el contexto no se infla con skills que no se usan.
- **Contrato de mantenimiento**: al crear o editar un skill, mantené el frontmatter completo y válido — un skill sin `name`/`description`/`version` no carga. Los campos doc (`title`, `audience`, `tags`, `last_verified`, `status`) conviven con los del loader.
- Tests: `src/skills-loader.test.ts` (11 casos: parseo, campos requeridos, disclosure progresivo, degradación graceful).

## Kimi memory

| Archivo | Propósito | Guía canónica |
|---|---|---|
| `MEMORY-reteia-project.md` | Memoria de proyecto: brand, audiencia, políticas de LLM, work streams, estado UI/UX, licencias y PWA. | [`MEMORY-reteia-project.md`](./MEMORY-reteia-project.md) |
| `MEMORY-panel.md` | Memoria técnica del panel: arquitectura, stack, decisiones, features implementadas, convenciones y bloqueadores. | [`MEMORY-panel.md`](./MEMORY-panel.md) |

## Backlogs

| Archivo | Propósito | Guía canónica |
|---|---|---|
| `BACKLOG-reteia.md` | Backlog de proyecto: work streams, estado de features comerciales y técnicas. | [`BACKLOG-reteia.md`](./BACKLOG-reteia.md) |
| `BACKLOG-panel.md` | Backlog técnico detallado del panel: tareas recientes, bloqueadores, prioridades. | [`BACKLOG-panel.md`](./BACKLOG-panel.md) |

## Active backlogs and plans

- [`BACKLOG.md`](./BACKLOG.md) — punto de entrada a los backlogs activos.
- [`COWORK_PLANS.md`](./COWORK_PLANS.md) — planes de trabajo multi-agente vigentes.
- [`CHANGELOG.md`](./CHANGELOG.md) — historial de cambios en la documentación unificada.
- [`RULES.md`](./RULES.md) — reglas de desarrollo inmutables; se aplican siempre.

## Cowork conventions

> **Invariant rules — always apply. Full text and priority order in [`RULES.md`](./RULES.md): token saving > backlog tracking > docs/tests after dev.**

- Todo trabajo no trivial usa el protocolo `reteia-cowork` con agentes especializados en paralelo.
- Los contratos anti-colisión son obligatorios: nombres de tablas permitidas, archivos editables por cada agente, nuevos archivos `src/<feature>-views.ts` / `src/<feature>-routes.ts`.
- **Token saving — always applies (priority #1):** prefer scripts, local file reads and Ollama first; after 2 failed attempts fall back to the main assistant.
- **Backlog state tracking — always applies (priority #2):** every task must be recorded in the canonical backlog with status before work starts. Critical hotfixes may be recorded right after the first recovery action.
- **Development first, then docs/tests — always applies (priority #3):** finish implementation before running full QA or writing docs. Focused unit tests before a small function (TDD) are allowed.
- Los tests y la documentación son parte de "done"; una slice sin ellos no está completa.
- Al alcanzar ~70 % de uso de contexto, pausar para actualizar [`MEMORY.md`](./MEMORY.md), [`BACKLOG.md`](./BACKLOG.md) y los skills relevantes, luego compactar/resumir.
- No deploy en GoDaddy ni mutaciones de git sin confirmación explícita del usuario.

## Developer docs

Después de la memoria y el backlog, un desarrollador nuevo debe leer:

1. [`panel/docs/developer/MANUAL.md`](../../docs/developer/MANUAL.md) — manual del programador.
2. [`panel/docs/developer/DATABASE_SCHEMA.md`](../../docs/developer/DATABASE_SCHEMA.md) — esquema de base de datos.
3. [`panel/docs/developer/SECURITY_ARCHITECTURE.md`](../../docs/developer/SECURITY_ARCHITECTURE.md) — arquitectura de seguridad.
4. [`panel/docs/developer/MCP_INTEGRATION.md`](../../docs/developer/MCP_INTEGRATION.md) — integración MCP/SgChat.
5. [`panel/docs/reference/ROUTE_MAP.md`](../../docs/reference/ROUTE_MAP.md) — mapeo de rutas UI ↔ guías.

## Canonical location

> Todas las guías canónicas viven en `panel/docs/project/`. Los archivos originales en `.kimi/skills/` y `.kimi/mem/` son punteros funcionales hacia esta ubicación.
