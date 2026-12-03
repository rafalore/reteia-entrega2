---
title: Agentes IA
description: El módulo Agentes (/admin/agents) permite ejecutar tareas autónomas de investigación, generación de contenido, actualización del contexto RAG del sitio,…
audience: user
tags: [guides, ai, agents, agentes, ia]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Los agentes ejecutan tareas en segundo plano y nunca modifican archivos ni publican sin supervisión humana. Las tareas de tipo `plan` requieren aprobación explícita.

# 🤖 Agentes IA

El módulo **Agentes** (`/admin/agents`) permite ejecutar tareas autónomas de investigación, generación de contenido, actualización del contexto RAG del sitio, tests/build y planificación de implementaciones. Cada tarea se registra con logs y estado para auditarla.

## ¿Qué hace esta pantalla?

- Lista las últimas 50 tareas del usuario con estado (`pending`, `running`, `completed`, `error`, `cancelled`).
- Permite crear tareas de tipo `research`, `generate_content`, `refresh_site_context`, `run_tests`, `custom` o `plan`.
- Muestra logs en tiempo real y el resultado final.
- Para tareas `plan` ofrece un botón de **aprobación** antes de que cualquier cambio se proponga.
- Incluye controles de **memoria de desarrollo**: refrescar y consultar (`/admin/agents/memory/refresh`, `/admin/agents/memory/query`).

## ¿Por qué es útil?

Automatiza tareas repetitivas de investigación y producción de contenido sin perder el control: la IA genera borradores o planes, y un humano decide si aplicarlos.

## Requisitos previos

- Al menos un LLM configurado (ver [LLM_SETUP](/admin/docs/guides/LLM_SETUP.md)).
- Permiso `agents.view` para ver; `agents.manage` para crear/eliminar.
- Para `run_tests`: el comando `bun run build && bun test` debe funcionar en el servidor.

## Tipos de tarea

| Tipo | Resultado |
|---|---|
| `research` | Informe SOTA en `research/agent-research-{id}-{tema}.md` con plan de implementación. |
| `generate_content` | Post de LinkedIn + artículo de blog generados y guardados como borradores. |
| `refresh_site_context` | Reindexa el sitio web para el contexto RAG. |
| `run_tests` | Ejecuta `bun run build` y `bun test`. |
| `custom` | Respuesta libre del LLM, sin modificar archivos. |
| `plan` | Plan de implementación que requiere aprobación humana. |

## Paso a paso

### Crear una tarea

1. Andá a **Agentes → Agentes** (`/admin/agents`) en el menú.
2. Hacé clic en **Nueva tarea**.
3. Elegí el **tipo de tarea**.
4. Completá el **título** y el **prompt** con instrucciones claras.
5. Guardá. El sistema redirige a la pantalla de seguimiento.

### Monitorear una tarea

1. En `/admin/agents/task/:id` se muestra el estado y los logs.
2. Si es `running`, podés recargar la página para ver progreso.
3. Si falla, el error aparece en el campo **Mensaje de error**.

### Aprobar un plan

1. Cuando una tarea `plan` finaliza, aparece el botón **Aprobar plan**.
2. Hacé clic para marcarlo como aprobado. El plan queda disponible como referencia; los cambios no se aplican solos.
3. Si no querés usarlo, podés cancelar o eliminar la tarea.

### Refrescar la memoria de desarrollo

1. Desde `/admin/agents`, hacé clic en **Refrescar memoria ahora** (sección **Memoria de desarrollo**).
2. El sistema lee el código fuente relevante y lo guarda en memoria vectorial para consultas futuras.
3. Solo se actualiza si pasaron más de 24h; si no, indica que ya está actualizada.

### Consultar memoria

1. Usá la API `/admin/agents/memory/query?q=tu+consulta`.
2. Recibís los 5 fragmentos más relevantes de la memoria de desarrollo.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Tipo de tarea no soportado" | Se envió un tipo fuera de la lista permitida. | Usá uno de los tipos documentados. |
| La tarea queda en `error` | El LLM no respondió o falló el comando `run_tests`. | Revisá logs y la configuración de LLM. |
| No puedo aprobar el plan | La tarea no es de tipo `plan` o no es tuya. | Solo el creador puede aprobar sus tareas. |
| La memoria no se actualiza | El LLM no está disponible o faltan menos de 24h. | Verificá la conectividad o esperá el cooldown. |

## Guías relacionadas

- [LLM_SETUP](/admin/docs/guides/LLM_SETUP.md) — Configurar proveedores de lenguaje.
- [MASTER_PROMPT](/admin/docs/guides/MASTER_PROMPT.md) — Prompts maestros del sistema.
- [CAMPAIGNS](/admin/docs/guides/CAMPAIGNS.md) — Campañas editoriales que pueden generar agentes.
- [INDEX](/admin/docs/guides/INDEX.md) — Índice general.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
