---
title: Asesor De Investigación IA (AI Research Advisor)
description: El AI Research Advisor investiga automáticamente temas de frontera (SOTA) y propone mejoras concretas para el panel. Ninguna acción se ejecuta sin aprobación…
audience: internal
tags: [research, advisor, asesor, investigacion, ia, ai]
last_verified: 2026-09-04
status: draft
---
# Asesor de investigación IA (AI Research Advisor)

El **AI Research Advisor** investiga automáticamente temas de frontera (SOTA) y propone mejoras concretas para el panel. **Ninguna acción se ejecuta sin aprobación humana**: las propuestas aprobadas solo se marcan como pendientes de ejecución.

## ¿Qué hace?

1. Tomá un tema y un alcance.
2. El sistema consulta el modelo LLM configurado.
3. Genera un informe en Markdown con:
   - Resumen ejecutivo.
   - Fuentes relevantes (reales o simuladas).
   - Propuestas de acción con prioridad (alta/media/baja) y riesgo.
4. Podés aprobar o rechazar cada propuesta individualmente.

## Permisos

- `research.view`: ver listado y detalle de investigaciones.
- `research.manage`: crear, ejecutar, aprobar y rechazar investigaciones.

Por defecto, ambos permisos se asignan a los roles **admin** y **developer**.

## Cómo usarlo

1. Andá a **Crear → Asesor IA** en el menú lateral.
2. Completá el **Tema** y el **Alcance**.
3. Guardá la investigación.
4. En el detalle, hacé clic en **Ejecutar investigación**.
5. Esperá a que el estado pase a **Completada**.
6. Revisá el informe y las propuestas.
7. Aprobá las propuestas que quieras implementar más tarde, o rechazá la investigación completa.

> [!IMPORTANT]
> Aprobar una propuesta **no modifica código ni configuración**. Solo la marca como aprobada para que un usuario o un agente posterior la ejecute manualmente.

## Rutas

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/admin/research-advisor` | Listado de investigaciones. |
| GET | `/admin/research-advisor/new` | Formulario para crear una investigación. |
| POST | `/admin/research-advisor` | Crea la investigación. |
| GET | `/admin/research-advisor/:id` | Detalle con informe y propuestas. |
| POST | `/admin/api/research-advisor/:id/run` | Ejecuta la investigación con LLM. |
| POST | `/admin/api/research-advisor/:id/approve/:idx` | Aprueba una propuesta. |
| POST | `/admin/api/research-advisor/:id/reject` | Rechaza toda la investigación. |

## Base de datos

Tabla: `research_requests`

- `id`, `topic`, `scope`
- `status`: `pending` | `researching` | `completed` | `rejected`
- `report`: informe en Markdown.
- `proposed_actions`: array JSON con las propuestas.
- `approved_actions`: array JSON con las propuestas aprobadas.
- `created_by`, `created_at`, `updated_at`

## Archivos principales

- `src/research-advisor.ts`: lógica de investigación, extracción de propuestas y aprobación.
- `src/db.ts`: CRUD y tipos de `research_requests`.
- `src/index.ts`: rutas del panel.
- `src/views.ts`: interfaces de usuario.
- `src/research-advisor.test.ts`: tests unitarios.
