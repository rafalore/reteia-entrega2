---
title: Guardrails De Calidad
description: Los guardrails de calidad son opciones configurables por prompt que le indican al modelo de lenguaje cómo evitar textos genéricos, repetidos o de bajo valor. A…
audience: internal
tags: [quality, guardrails, calidad]
last_verified: 2026-10-16
status: active
---
> [!INFO]
> Esta guía explica los **guardrails de calidad** del panel: reglas opcionales que se inyectan en los prompts de IA para reducir contenido genérico o "AI slop".

# 🛡️ Guardrails de calidad

Los guardrails de calidad son opciones configurables por prompt que le indican al modelo de lenguaje cómo evitar textos genéricos, repetidos o de bajo valor. A diferencia de los [guardrails de seguridad](./guides/GUARDRAILS.md), que bloquean prompts maliciosos, los guardrails de calidad mejoran el *contenido generado*.

## ¿Por qué importan?

- **LinkedIn** confirmó que suprime el alcance de posts con frases genéricas de IA; su feed prioriza el "depth score" (tiempo de lectura, guardados, comentarios de calidad).
- **Instagram/Meta** no penaliza el origen de IA, pero sí demotea contenido poco original o spam.
- **YouTube** penaliza en monetización contenido masivamente generado por IA sin valor añadido.
- **TikTok** exige etiquetado de contenido sintético realista.

Aplicar guardrails de calidad ayuda a que cada pieza suene más humana, específica y adaptada a la red social objetivo.

---

## Dónde se configuran

### Por prompt

1. Andá a **Prompts** (`/admin/prompts`).
2. Editá el prompt que querés configurar (la ruta de edición es `/admin/prompts/:id`).
3. En la sección **Guardrails de calidad**, marcá las opciones que querés activar.
4. Guardá los cambios.

> ![Editor de prompt con la sección Guardrails de calidad](./screenshots/quality-guardrails-prompt-editor.png)
> *Ruta: Prompts > editar prompt > Guardrails de calidad*

### Globales

1. Andá a **Configuración > Guardrails** (`/admin/settings/guardrails`).
2. Ahí se configuran los guardrails globales de seguridad y calidad que aplican a todo el sistema.
3. La sección tiene botón de **test** para probar la configuración sin guardar.

> ![Configuración global de guardrails](./screenshots/guardrails-settings.png)
> *Ruta: Configuración > Guardrails*

### Frases a evitar

1. Andá a **Configuración > Frases a evitar** (`/admin/phrases-to-avoid`).
2. Agregá, editá o eliminá frases que el escáner heurístico debe detectar.
3. Las frases se almacenan en la tabla `phrases_to_avoid`.

> ![Pantalla de configuración de frases a evitar](./screenshots/phrases-to-avoid-settings.png)
> *Ruta: Configuración > Frases a evitar*

---

## Opciones disponibles

| # | Opción | Qué hace |
|---|---|---|
| 1 | **Evitar frases genéricas de IA** | Prohíbe expresiones vacías como "en el mundo actual", "transformación digital", "data driven", "sinergia", etc. |
| 2 | **Exigir historia, caso o dato concreto** | Obliga a incluir una anécdota real, caso de cliente, lección aprendida o dato numérico. |
| 3 | **Exigir aprendizaje práctico** | Cada pieza debe dejar al lector una acción, criterio o pregunta aplicable. |
| 4 | **Priorizar voz humana y auténtica** | El texto debe sonar escrito por una persona real, no por un comité o modelo de IA. |
| 5 | **Prohibir metatexto** | Elimina "aquí tienes", "espero que te sirva", "a continuación" y similares. |
| 6 | **Evitar engagement bait** | Prohíbe "comentá SI", "doble tap si estás de acuerdo", "compartí si...", "etiquetá a un amigo". |
| 7 | **Adaptar por red social** | Refuerza reglas de formato y tono para LinkedIn, X, Instagram, TikTok, Facebook, YouTube, Pinterest y blog. |
| 8 | **Recordar etiquetado de contenido AI realista** | YouTube y TikTok exigen disclosure cuando el contenido sintético puede confundirse con realidad. |
| 9 | **Evitar imágenes stock/genéricas** | Prioriza material propio o específico de la empresa sobre visuales de stock. |
| 10 | **Evitar publicar idéntico en todas las redes** | Prohíbe el cross-posting idéntico; cada red necesita adaptación. |

---

## Cómo se almacenan

Las opciones se guardan como JSON en la columna `quality_options` de la tabla `prompts`:

```json
{
  "avoid_generic_phrases": true,
  "require_story_or_data": false,
  "require_takeaway": true,
  "human_voice_first": false,
  "ban_meta_text": true,
  "no_engagement_bait": false,
  "platform_specific_adaptation": true,
  "disclosure_when_ai_realistic": false,
  "original_visuals": false,
  "avoid_cross_posting_identical": false
}
```

La columna se crea automáticamente con `DEFAULT '{}'` y la migración correspondiente es idempotente.

---

## Cómo se inyectan en los prompts

El módulo `src/quality-guardrails.ts` exporta `buildQualityPrompt(options)`. Cuando se arma el system prompt en `src/llm.ts`, se normalizan las opciones con `normalizeQualityOptions()` y se concatena el bloque de guardrails si al menos una opción está activa.

Ejemplo del bloque generado:

```text
--- GUARDRAILS DE CALIDAD (activados por el administrador) ---

Regla de calidad - EVITAR FRASES GENÉRICAS DE IA:
- NO uses frases hechas, abstractas o que suenen a contenido de IA genérica.
...
```

Si ninguna opción está activa, `buildQualityPrompt` devuelve una cadena vacía y no se modifica el prompt.

---

## Escáner heurístico de frases genéricas

El módulo también expone `detectGenericPhrases(text)`, que busca frases conocidas en el texto generado. Es una herramienta de *advertencia*, no de bloqueo: devuelve la lista de frases detectadas para que el editor pueda decidir si reescribir.

Las frases por defecto incluyen:

- "en el mundo actual", "en la era digital", "la transformación digital"
- "el verdadero valor reside en", "la clave está en", "sinergia"
- "data driven", "customer centric", "best in class", "game changer"
- "aquí tienes", "espero que te sirva", "a continuación"
- "comentá si", "doble tap", "etiqueta a un amigo"

Las frases administradas desde la UI se guardan en la tabla `phrases_to_avoid`:

```sql
CREATE TABLE IF NOT EXISTS phrases_to_avoid (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phrase TEXT UNIQUE NOT NULL,
  category TEXT DEFAULT 'generic',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

El escáner compara en minúsculas y devuelve coincidencias únicas.

---

## Archivos relacionados

- `src/quality-guardrails.ts` — definiciones de opciones, normalización, ensamblado y escáner.
- `src/llm.ts` — inyección del bloque de calidad en system prompts.
- `src/views.ts` — checkboxes de guardrails en el formulario de prompts.
- `src/index.ts` — rutas para guardar opciones y administrar frases a evitar.
- `scripts/migrate.ts` — creación de la columna `prompts.quality_options` y tabla `phrases_to_avoid`.
- `src/quality-guardrails.test.ts` — tests unitarios del módulo.

---

## Buenas prácticas

1. **No actives todas las opciones en todos los prompts.** Elegí las reglas que tengan sentido para el objetivo del prompt (por ejemplo, "adaptar por red social" para prompts de publicación social).
2. **Revisá las advertencias del escáner.** Si el texto generado contiene frases genéricas, agregá una historia, dato o punto de vista personal.
3. **Mantené actualizada la lista de frases a evitar.** Las tendencias de lenguaje de IA cambian; la UI permite agregar nuevas frases sin tocar código.
4. **Combiná con brand voice.** Los guardrails de calidad funcionan mejor junto con el perfil de voz de marca (`/admin/brand-voice`).
