---
title: Predicción De Engagement
description: El predictor de engagement estima el rendimiento probable de un borrador antes de publicarlo. Combina un modelo híbrido con reglas de canal, histórico de…
audience: user
tags: [guides, engagement, predictor, prediccion]
last_verified: 2026-11-12
status: draft
---
# Predicción de engagement

El predictor de engagement estima el rendimiento probable de un borrador antes de publicarlo. Combina un modelo híbrido con reglas de canal, histórico de publicaciones, similitud de embeddings con contenido top y opcionalmente una evaluación por modelo de lenguaje.

> [!TIP]
> Usá el score como guía y no como veredicto: un valor bajo señala qué ajustar (longitud, imagen, timing), pero no reemplaza tu criterio editorial.

## Cómo funciona

1. **Baseline por reglas**: pondera la red, la longitud del texto, la presencia de imagen hero, el timing y los temas de alto rendimiento.
2. **Regresión histórica**: busca borradores similares publicados en los últimos 90 días y ajusta el score según engagement e impresiones promedio.
3. **Similitud de embeddings**: genera embeddings del contenido y los compara con los posts del top 20% de engagement reciente.
4. **Scoring opcional por LLM**:
   - Si `predictor_ollama_enabled` es `true`, consulta un modelo local vía Ollama.
   - Si `predictor_openrouter_enabled` es `true` y Ollama no está disponible, usa un modelo pequeño de OpenRouter.
   - El resultado se mezcla con peso 0.2.

## Dónde se muestra

- **Composer** (**Revisar y publicar → Revisar** — `/admin/review/:id`): debajo del panel SEO aparece el badge de predicción y el top suggestion.
- **Tests A/B** (**Administrar → Tests A/B** — `/admin/ab-tests/:id`): cada variante incluye una columna "Predicción" con el score y una sugerencia.

## Interpretación

- **80-100**: alta probabilidad de buen engagement.
- **50-79**: rendimiento medio; revisá la sugerencia principal.
- **0-49**: factores desfavorables; considerá ajustar longitud, imagen o keywords.

## Configuración

Los siguientes valores se guardan en `app_settings`:

| Setting | Valor | Descripción |
|---|---|---|
| `predictor_ollama_enabled` | `true` / `false` | Activa scoring por LLM local. |
| `predictor_openrouter_enabled` | `true` / `false` | Activa fallback por OpenRouter. |

No requieren credenciales adicionales porque usan las configuraciones LLM ya definidas en **Configurar → Configuración** (`/admin/settings`).

## Peso del modelo

La tabla `predictor_models` permite almacenar pesos activos. Si no hay registros activos, se usan pesos hardcodeados:

```json
{
  "network": 0.2,
  "length": 0.18,
  "media": 0.12,
  "timing": 0.08,
  "topic": 0.12,
  "historical": 0.18,
  "similarity": 0.12
}
```

## Solución de problemas

- **Score siempre similar**: revisá que haya publicaciones históricas con métricas en los últimos 90 días.
- **Sugerencias vacías**: el predictor sincrónico usa sugerencias por reglas; las sugerencias del LLM requieren activar `predictor_ollama_enabled` u `predictor_openrouter_enabled`.
- **Permiso denegado**: el rol necesita `content.predict.view`.
