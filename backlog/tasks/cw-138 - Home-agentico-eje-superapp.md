---
id: CW-138
title: 'Home agéntico — el eje unificador que convierte a Reteia en superapp (pieza 2 del brainstorming superapp 2026-09-26)'
status: To Do
assignee: []
created_date: '2026-09-26 14:30'
labels:
  - agents
  - ux-ui
  - wizard
  - docs
  - testing
  - superapp
milestone: m-0
dependencies: []
ordinal: 138000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Brainstorming aprobado por owner (2026-09-26): de las 3 piezas que faltan para que Reteia sea superapp estrictu sensu, se desarrolla SOLO la pieza 2 — **home agéntico** (el eje unificador). Las piezas 1 (app registry de terceros) y 3 (créditos unificados) quedan explícitamente fuera de scope (posponerlas no bloquea nada de esto).

### Concepto
Hoy el dashboard (`src/views.ts` `dashboardPage`, ruta `/admin`) muestra KPIs y alertas, y el runtime agéntico (orchestrator-v2, goal-runner, triggers) opera por detrás pero **no tiene cara única**: cada módulo vive paralelo y el usuario navega a cada uno a mano. El home agéntico convierte al asistente en el eje de uso diario:

- **Chat embebido con el orchestrator del tenant**, con scope de tools filtrado por los módulos que el tenant tiene activos (progressive activation ya existente: `feature_overrides` + deny-list core de CW-106).
- **Brief proactivo** (mañanero o al entrar): alertas, pendientes de inbox, próximas publicaciones del calendario, leads nuevos del CRM, estado de cuentas de redes — una tarjeta por dimensión, cada una accionable (link al módulo o acción vía asistente).
- Todo sego lo hereda del sistema: **OFF por default**, activación por wizard con tutorial embebido, help assistant actualizado, sin sesgo Comway (copy genérico para cualquier empresa), ds-tokens sin look nuevo (paridad skill `reteia-design-parity`).

### Por qué es 1-2 semanas y no más
El 80% del motor ya existe: runtime agéntico (orchestrator-v2, planner/supervisor), eventos AG-UI + monitor (CW-134), tools MCP-style con guardrails (patrón `service-tools.ts` CW-106: deny-list core, propuestas HITL, scoping por tenant, audit), rate-limit por tenant (CW-131), trigger-engine (para el brief), time-context (fecha/hora/zona en prompts), wizard infra, help assistant. Lo nuevo es: scope cross-módulo dinámico, la vista home, el brief y el wizard de activación.

## Diseño técnico

### H1 — Scope de tools cross-módulo (backend, núcleo)
- Catálogo dinámico: el orchestrator resuelve sus tools disponibles filtrando un **registro único** por los módulos activos del tenant. Mismo mecanismo que leen los toggles manuales (`feature_overrides` vía `setFeatureOverride`): no hay sistema paralelo (ley de service-tools).
- Registro en forma de wrappers finos sobre servicios existentes (cero lógica de negocio nueva). Tools iniciales (read-only salvo indicación):
  - `resumen_hoy` — KPIs del día (métricas ya calculadas para el dashboard).
  - `estado_cuentas_redes` — health check de cuentas (unified social accounts ya existe).
  - `inbox_pendientes` — conteo + últimos items del Social Inbox.
  - `proximas_publicaciones` — próximas N del calendario.
  - `leads_nuevos` — últimos leads del CRM genérico (CW-81 canonical model).
  - `crear_borrador` — borrador de publicación/post → **write: frena en gate HITL** (bandeja `/admin/agentic/approvals`, patrón `applyServiceProposal`).
- Guardrails (mismas cualidades que CW-106, obligatorias): deny-list dura para servicios core; cualquier write = propuesta HITL; corrida de tenant no-owner solo propone; nunca exponer credenciales/tokens crudos en la salida de una tool; RLS y aislamiento por tenant inalterados (gauntlet `harness-isolation` debe seguir verde); todo cambio logueado con actor.
- Injection de contexto: system prompt del home incluye fecha/hora/segundos/zona del tenant (time-context, ley del owner) y la temperatura/config efectiva del LLM elegido (bug-class "config solo en pantalla" — verificar propagación real, no asumir).

### H2 — Endpoint de chat home (backend)
- `POST /admin/home/chat` (SSE) reutilizando el runtime v2 y los eventos AG-UI existentes (`agui-events.ts`); el monitor AG-UI (CW-134) queda disponible para ver el plan en vivo.
- Rate limit por tenant (patrón CW-131: ventana móvil); audit de cada corrida (quién, goal, tools invocadas, resultado) en la misma tabla de auditoría que usa el runtime.
- Presupuesto/anti-DoW: tope de tools por corrida y de corridas por hora, configurables por UI.

### H3 — Vista Home (UI/UX)
- Nueva ruta `/admin/home` (o home del dashboard, decisión en implementación — la existente NO se rompe; conviven con redirect opt-in).
- Layout sobre ds-tokens (`design-tokens.css`): saludo + brief (cards de alertas/pendientes/próximas/leads, cada card con link al módulo correspondiente y opción "preguntar al asistente" que pre-carga el chat) + chat embebido con render AG-UI (estados plan/ejecutando/tool/HITL) + accesos rápidos a módulos activos.
- Paridad skill `reteia-design-parity`: ventanas reales, responsive, accesibilidad axe WCAG 2.1 AA, sin look nuevo, iconos del set existente, logo blanco en nav (convención vigente).
- Estados vacíos amables (tenant sin módulos activos → sugiere wizard de módulos; sin cuentas conectadas → sugiere wizard correspondiente).

### H4 — Brief proactivo
- Trigger-engine (existente) genera el brief diario por tenant (cron configurable por UI, OFF por default): métricas del día anterior + pendientes + 2-3 acciones sugeridas. Cacheado por día; regenerable a pedido ("regenerar brief").
- Copy 100% genérico (cualquier rubro/ámbito; prohibido sesgo ISP/telco/Comway — ley del owner).

### H5 — Activación progresiva + wizard + help
- Feature flag `home_agentico` OFF por default, toggle en Configurar → Módulos (mismo mecanismo `feature_overrides`).
- Wizard `/admin/wizard/home-agentico`: pasos = activar → conectar primer canal/sistema (deep-link a wizards existentes) → probar el chat (mensaje de ejemplo) → ver el brief → finalizar con el sistema ANDANDO (ley del owner: al terminar el wizard el sistema tiene que quedar funcionando).
- Tutorial embebido con capturas de ventanas reales del sistema (ley vigente); help assistant con guía `HOME_AGENTICO.md` nueva y navegable desde el panel de docs.
- Wizard general/first-run actualizado para ofrecer el home agéntico como paso opt-in (sin forzar).

### H6 — Tests (skill comway-panel-test, obligatorio íntegro)
- Unit: resolución de scope por tenant (módulo OFF → tool ausente; deny core; write → propuesta HITL no efecto directo; tenant aislado de foreign runs).
- Gauntlet: extendido cross-tenant sobre las nuevas tools (patrón `harness-isolation` + red-team).
- e2e: chat home (happy path, tool invocation visible, gate HITL, rate limit).
- Visual: baselines nuevas `home-desktop.png` / `home-mobile.png` en `test-visual-baselines/` (vía `test:visual:update`, promoción intencional); determinismo de captura respetado (neutralizar animaciones/partículas).
- Reglas de oro: tests nuevos bajo `src/` (trampa del discovery, 2026-09-26), registrar en `scripts/test-sectors.ts` (sector `agents` o nuevo `home` — decisión en implementación), incrementar conteo en `src/test-state.test.ts`, marcas hash al cierre.
- 429/refusals/422 = PASS (contrato con LLMs reales).

### H7 — Docs 1:1
- `panel/docs/guides/HOME_AGENTICO.md` (presente, navegable en `/admin/docs`, lenguaje llano para no técnicos).
- Tutorial embebido del wizard (ventanas reales, auto-actualizado al cambiar la UI — mismo sistema que tutoriales existentes).
- CHANGELOG + BACKLOG (status Done con fecha) + MEMORY.md (panel y ~/.kimi/mem) + TEST_REPORT.md al cierre.
- Doc de seguridad: qué puede y qué no puede hacer el asistente del home (deny-list, HITL, presupuestos) — en lenguaje llano.

### H8 — Paridad y normalización (Veneia/mailbox)
- Vocablos y convenciones alineados con Veneia (2010) vía mailbox si surge contrato nuevo; eventos AG-UI FROZEN@1.0.0 — cambios aditivos solamente.
- No romper paridad de tokens ds.css ni los skills de UX/doc/test.

## Ejecución (una sola fase, sin parar)
H1 → H2 → H3 → H4 → H5 → H6 → H7 → H8, en ese orden, con el watchdog/flujo cowork habitual. Si un test frena: pausa ese paquete, fixer corrige, se sigue con el siguiente; al arreglarse se re-testea (loop orquestador↔fixer, §4.7 del skill). Estimación total: 1-2 semanas (H1-H2 ~40%, H3 ~25%, H4-H5 ~20%, H6-H8 ~15%).

## Criterios de aceptación
- [ ] Chat del home responde vía orchestrator con tools acotadas a los módulos activos del tenant; módulo apagado = tool ausente (test unitario + e2e).
- [ ] Todo write pasa por gate HITL; el asistente no puede aplicar efectos directos ni tocar servicios core (test + doc de seguridad).
- [ ] Aislamiento cross-tenant intacto: gauntlet `harness-isolation` + red-team verdes.
- [ ] Feature flag OFF por default; wizard de activación con tutorial embebido deja el sistema funcionando al terminar.
- [ ] Brief proactivo generable, cacheado, regenerable, OFF por default, copy genérico.
- [ ] `bun run test` verde (fail aceptable único: flaky allowlist); conteo actualizado; marcas hash 100% FRESH al cierre; `test:visual` con baselines del home promovidas intencionalmente.
- [ ] Docs 1:1: guía nueva, tutorial del wizard, CHANGELOG/BACKLOG/MEMORY/TEST_REPORT, doc de seguridad en lenguaje llano.
- [ ] Sin sesgo Comway en copy/prompts/ejemplos; contexto temporal (fecha+hora+segundos+zona) y config LLM efectiva presentes en los prompts del home.
- [ ] Sin commit ni deploy sin OK explícito del owner.
