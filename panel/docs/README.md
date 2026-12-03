---
title: Panel/Docs/ — Layout De Documentación
description: Todos los enlaces internos entre documentos usan la ruta pública del panel:
audience: internal
tags: [readme, panel, docs, layout, documentacion]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Esta carpeta (`panel/docs/`) es la **única fuente de verdad** de toda la documentación de Reteia. Se sirve dentro del panel a través de `/admin/help/<ruta-relativa>`.

# panel/docs/ — Layout de documentación

```text
panel/docs/
├── INDEX.md                      # Índice maestro (este documento lo enlaza)
├── README.md                     # Explicación del layout de carpetas
├── guides/                       # Guías de usuario en español (paso a paso)
├── developer/                    # Documentación técnica para programadores/DevOps
├── reference/                    # Mapas de rutas, referencia de API y variables de entorno
├── project/                      # Memoria del proyecto, backlog, planes y skills
├── browser-extension/            # Docs de la extensión de navegador
└── workflows/                    # Protocolos y workflows de desarrollo multi-agente
```

## guides/
Documentación orientada al usuario final: community managers, administradores y editores. Están escritas en español, con pasos concretos, emojis, tablas y enlaces oficiales. Se acceden desde `/admin/help/guides/<archivo>.md`.

## developer/
Documentación técnica en inglés para desarrolladores senior que se suman al proyecto:

- `MANUAL.md` — manual exhaustivo de arquitectura, stack, pipelines, deployment.
- `DATABASE_SCHEMA.md` — referencia completa del esquema SQLite.
- `SECURITY_ARCHITECTURE.md` — threat model, controles y checklist de auditoría.
- `MCP_INTEGRATION.md` — referencia del servidor MCP, herramientas, auth y HITL.

## reference/
Material de referencia rápida:

- `ROUTE_MAP.md` — mapeo 1:1 de rutas del panel a guías de usuario.
- `MISSING_GUIDES.md` — rutas que aún no tienen guía dedicada.
- `ENV_VARS.md` — tabla de variables de entorno del panel.

## project/
Contexto del proyecto, memoria, backlog y coordinación de agentes:

- `MEMORY.md` — resumen del estado actual del proyecto.
- `BACKLOG.md` — resumen del backlog técnico y de producto.
- `SKILLS_AND_MEMORY.md` — mapa de archivos `.kimi/skills/` y `.kimi/mem/`.
- `COWORK_PLANS.md` — planes de trabajo multi-agente.

## browser-extension/
Documentación de la extensión de navegador para clip + quick post.

## workflows/
Protocolos y planes de trabajo para ejecución multi-agente (cowork).

---

## Convenciones de enlaces

Todos los enlaces internos entre documentos usan la ruta pública del panel:

```markdown
[Texto](/admin/help/<carpeta>/ARCHIVO.md)
```

Ejemplos:

- Desde `developer/MANUAL.md` a `developer/SECURITY_ARCHITECTURE.md`:
  `[Security Architecture](/admin/help/developer/SECURITY_ARCHITECTURE.md)`
- Desde `developer/MANUAL.md` a `guides/INSTALLATION.md`:
  `[Instalación](/admin/help/guides/INSTALLATION.md)`

Las rutas se resuelven contra `panel/docs/`; el viewer interno valida que el archivo esté dentro de esa carpeta.
