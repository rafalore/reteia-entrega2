---
title: Benchmarking De Competidores
description: El panel Reteia incluye un módulo de Competitor Benchmarking para registrar competidores, trackear sus publicaciones y comparar sus métricas contra las propias.
audience: user
tags: [guides, competitor, benchmark, benchmarking, competidores]
last_verified: 2026-11-12
status: draft
---
# Benchmarking de competidores

El panel Reteia incluye un módulo de **Competitor Benchmarking** para registrar competidores, trackear sus publicaciones y comparar sus métricas contra las propias.

> [!TIP]
> Si el competidor publica un feed RSS, cargalo en su perfil: el fetch automático lo usa para detectar publicaciones nuevas sin intervención manual.

## Tabla de contenidos

- [Conceptos](#conceptos)
- [Permisos](#permisos)
- [ABM de competidores](#abm-de-competidores)
- [Tracking de publicaciones](#tracking-de-publicaciones)
- [Análisis de un competidor](#análisis-de-un-competidor)
- [Reporte comparativo](#reporte-comparativo)
- [Configuración del fetch automático](#configuración-del-fetch-automático)
- [Consideraciones técnicas](#consideraciones-técnicas)

## Conceptos

- **Competidor**: perfil con nombre, website, feed RSS opcional, redes/handles en JSON, keywords de seguimiento, notas y estado activo/inactivo.
- **Post de competidor**: publicación trackeada con título, contenido, URL externa, red, fecha de publicación, engagement estimado y hashtags.
- **Análisis**: métricas agregadas, hashtags y temas frecuentes, mejores posts y frecuencia de publicación.
- **Reporte comparativo**: contraste entre competidores seleccionados y las publicaciones/drafts propios, con brechas de contenido y sugerencias de temas.

## Permisos

| Permiso | Rol típico | Descripción |
|---|---|---|
| `competitors.view` | admin, editor, viewer, developer | Ver competidores, análisis y reportes. |
| `competitors.manage` | admin, developer | Crear, editar, eliminar competidores y ejecutar fetch manual. |

Todas las acciones de escritura y fetch se registran en los **audit logs**.

## ABM de competidores

Rutas disponibles en el panel:

- **Redes sociales → Competidores** (`/admin/competitors`) - Listado, con formulario inline de alta ("Nuevo competidor").
- `POST /admin/competitors/create` - Crear un nuevo competidor (formulario inline en el listado).
- `POST /admin/competitors/:id/edit` - Editar competidor (formulario inline en el detalle).
- `POST /admin/competitors/:id/delete` - Eliminar competidor y sus posts.

Campos del formulario:

- **Nombre** (obligatorio)
- **Website**
- **URL RSS / feed** - si se carga, se usará para fetch automático o manual.
- **Redes / handles (JSON)** - ejemplo: `{"twitter":"@marca","linkedin":"company/marca"}`
- **Keywords de seguimiento** - separadas por comas.
- **Notas**
- **Activo**

## Tracking de publicaciones

Hay dos formas de cargar posts:

1. **Automático por RSS**: botón *Fetch RSS* en el detalle del competidor o scheduler diario (ver [configuración](#configuración-del-fetch-automático)).
2. **Manual**: formulario en el detalle del competidor. Útil para redes sin feed público.

La URL del feed debe ser pública y accesible desde el servidor. El módulo reutiliza el parser RSS existente (`src/rss.ts`) con protección SSRF.

## Análisis de un competidor

Desde el detalle de un competidor (**Redes sociales → Competidores** — `/admin/competitors/:id/analyze`) se muestra:

- Total de posts trackeados.
- Engagement estimado promedio.
- Hashtags más usados.
- Temas frecuentes extraídos del texto.
- Mejores posts por engagement.
- Frecuencia estimada de publicación (posts/semana).
- Insights locales e, opcionalmente, insights generados por IA.

## Reporte comparativo

El reporte comparativo (**Redes sociales → Competidores** — `/admin/competitors/report`) permite seleccionar uno o varios competidores y generar un reporte comparativo que incluye:

- Volumen de posts propios vs competencia.
- Engagement promedio.
- Top hashtags y temas de cada lado.
- **Brechas de contenido**: temas que la competencia cubre y nosotros no.
- **Sugerencias de temas** accionables.

Si no se selecciona ningún competidor, el reporte usa todos los competidores activos.

## Configuración del fetch automático

El fetch automático de feeds de competidores está **OFF por defecto**. Para activarlo:

```bash
COMPETITOR_FETCH_ENABLED=true
```

Cuando está habilitado, el scheduler ejecuta un fetch diario de todos los competidores activos que tengan `rss_url` configurado.

## Consideraciones técnicas

- Tablas: `competitors` y `competitor_posts`.
- Módulo principal: `src/competitor-benchmark.ts`.
- Tests: `src/competitor-benchmark.test.ts`.
- Scheduler: agregado en `src/index.ts` bajo la variable `COMPETITOR_FETCH_ENABLED`.
- OFF-by-default: ningún fetch externo se ejecuta sin habilitación explícita.
- HITL por defecto: el fetch automático solo persiste posts; cualquier acción de escritura derivada requiere aprobación humana.
