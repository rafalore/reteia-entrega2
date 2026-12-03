---
title: Inteligencia Social (AI Advisor)
description: El módulo de inteligencia social analiza el rendimiento histórico de las publicaciones y genera insights, recomendaciones y rankings de creativos. Se accede…
audience: internal
tags: [inteligencia, social, ai, advisor]
last_verified: 2026-09-04
status: draft
---
# Inteligencia social (AI Advisor)

El módulo de inteligencia social analiza el rendimiento histórico de las publicaciones y genera insights, recomendaciones y rankings de creativos. Se accede desde `/admin/social/intel`.

## Cómo generar insights

1. Ir a `/admin/social/intel`.
2. Hacer clic en **Refrescar inteligencia**.
3. El panel ejecuta en segundo plano:
   - resumen semanal de métricas,
   - detección de tendencias,
   - generación de recomendaciones accionables,
   - ranking de creativos.
4. Los nuevos insights aparecen en la lista. El badge indica el tipo:
   - `weekly_summary`
   - `trend`
   - `recommendation`
   - `creative_rank`
   - `prediction`

También se puede refrescar vía API:

```bash
curl -X POST -H "Cookie: session=..." https://<PANEL_URL>/admin/api/social-intel/refresh
```

Requiere el permiso `social_intel.refresh`.

## Cómo interpretar recomendaciones

Cada recomendación incluye:

- **Título:** qué acción sugiere.
- **Descripción:** contexto y justificación.
- **Canal:** red social a la que aplica.
- **Acción sugerida:** tipo de acción (`publish`, `format`, `topic`, `time`, etc.).
- **Ejemplo:** publicación o formato de ejemplo.

### Ejemplos de interpretación

| Recomendación | Interpretación |
|---------------|----------------|
| "Publicar sobre marketing de temporada los martes a las 10:00" | El historial muestra mejor engagement con ese tema y horario. |
| "Usar imágenes con personas en LinkedIn" | Los creativos con personas tienen mayor score. |
| "Reducir longitud en X" | Los posts cortos tuvieron más interacciones. |
| "Replicar el formato del creativo #123" | Ese creativo fue el mejor rankeado. |

Las recomendaciones no reemplazan el criterio humano; sirven como punto de partida.

## Ranking de creativos

La sección **Creativos** muestra los assets de imagen/video ordenados por un score calculado a partir de:

- engagement rate histórico,
- alcance,
- clicks,
- conversiones (si están disponibles).

Se pueden ver tres vistas:

1. **General:** todos los creativos.
2. **Por estilo:** agrupados por estilo visual detectado.
3. **Por ratio:** agrupados por proporción de imagen.

Para ver los datos vía API:

```bash
curl -H "Cookie: session=..." https://<PANEL_URL>/admin/api/social-intel/creatives
```

## Predicción de performance

Antes de publicar se puede predecir el engagement de un borrador en un canal específico:

```bash
curl -H "Cookie: session=..." "https://<PANEL_URL>/admin/api/social-intel/predict?draft_id=123&channel=linkedin_personal"
```

La respuesta incluye:

- `score`: número entre 0 y 100.
- `justification`: texto explicativo.
- `factors`: factores que pesaron (networkFactor, contentFactor, etc.).

Requiere el permiso `social_intel.view`.

## Mejores horarios para publicar

El panel analiza las publicaciones históricas y sugiere franjas horarias con mayor engagement:

```bash
curl -H "Cookie: session=..." "https://<PANEL_URL>/admin/api/social-intel/best-times?channel=twitter"
```

## Métricas de redes

Para ver el rendimiento por red:

```bash
curl -H "Cookie: session=..." https://<PANEL_URL>/admin/api/social-intel/networks
```

## Descartar insights

Si un insight no es relevante, se puede descartar desde la UI o vía API:

```bash
curl -X POST -H "Cookie: session=..." https://<PANEL_URL>/admin/api/social-intel/insights/42/dismiss
```

## Permisos

- `social_intel.view`: ver insights, creativos, predicciones y métricas.
- `social_intel.refresh`: generar nuevos insights.
