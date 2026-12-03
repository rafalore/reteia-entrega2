---
title: Reteia Quality Guardrails Skill
name: reteia-quality-guardrails
description: Documentar la arquitectura, APIs y convenciones del sistema de guardrails de calidad para contenido generado por IA en el panel Reteia.
version: 1.0.0
audience: internal
tags: [project, skill, reteia, quality, guardrails]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Skill técnico para trabajar con los guardrails de calidad del panel Reteia. Guía de usuario completa en [`docs/quality-guardrails.md`](../../docs/quality-guardrails.md).

# Reteia Quality Guardrails Skill

## Purpose

Documentar la arquitectura, APIs y convenciones del sistema de guardrails de calidad para contenido generado por IA en el panel Reteia.

## When to use

- Al agregar, modificar o quitar una opción de calidad en `src/quality-guardrails.ts`.
- Al cambiar cómo se inyectan los guardrails en los system prompts (`src/llm.ts`).
- Al modificar la UI de selección de guardrails (`src/views.ts`) o las rutas de administración (`src/index.ts`).
- Al actualizar la tabla `phrases_to_avoid` o el escáner heurístico.

## How to use

1. Leer la guía de usuario: `panel/docs/quality-guardrails.md`.
2. Leer el módulo principal: `panel/src/quality-guardrails.ts`.
3. Verificar la integración con prompts en `panel/src/llm.ts`.
4. Ejecutar tests: `bun test src/quality-guardrails.test.ts`.
5. Ejecutar build: `bun run build`.

## How to add a new quality option

1. Agregar la clave al tipo `PromptQualityOption` en `src/quality-guardrails.ts`.
2. Agregar la definición completa a `QUALITY_OPTION_DEFINITIONS`:
   - `key`: valor del tipo.
   - `label`: texto visible en la UI.
   - `description`: ayuda contextual.
   - `promptText`: instrucción completa que se inyectará en el system prompt.
3. `defaultQualityOptions()` y `normalizeQualityOptions()` se actualizan automáticamente porque iteran sobre `QUALITY_OPTION_DEFINITIONS`.
4. Agregar tests en `src/quality-guardrails.test.ts` para la nueva opción.
5. Actualizar `panel/docs/quality-guardrails.md` para documentar la nueva opción.

## How quality_options JSON is stored and injected

- **Storage:** columna `prompts.quality_options` de tipo `TEXT DEFAULT '{}'`.
- **Migration:** `scripts/migrate.ts` crea la columna idempotentemente y asegura la tabla `phrases_to_avoid`.
- **Read path:**
  1. El prompt se carga desde la base de datos.
  2. `normalizeQualityOptions(raw)` convierte el JSON (string u objeto) a un objeto con solo claves conocidas y valores booleanos.
  3. `buildQualityPrompt(options)` concatena los `promptText` de las opciones activas bajo el header `--- GUARDRAILS DE CALIDAD ---`.
  4. Si ninguna opción está activa, `buildQualityPrompt` devuelve `''`.
- **Injection point:** `src/llm.ts` (u otro ensamblador de system prompts) llama a `buildQualityPrompt(normalizeQualityOptions(prompt.quality_options))`.

## How phrases_to_avoid works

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

- `phrase`: frase que el escáner buscará en texto generado.
- `category`: permite agrupar frases (por ejemplo, `generic`, `engagement_bait`, `meta_text`).
- `is_active`: permite desactivar frases sin borrarlas.
- El escáner `detectGenericPhrases(text)` compara en minúsculas y devuelve un array de coincidencias únicas.
- El resultado es una advertencia, no un bloqueo. La UI decide si mostrar el warning y/o sugerir reescritura.

## Default phrases

El módulo exporta `GENERIC_AI_PHRASES`, un array base de frases genéricas. La tabla `phrases_to_avoid` puede ampliar o reemplazar este set según la configuración del administrador.

## Related files

- `panel/src/quality-guardrails.ts`
- `panel/src/quality-guardrails.test.ts`
- `panel/src/llm.ts`
- `panel/src/views.ts`
- `panel/src/index.ts`
- `panel/scripts/migrate.ts`
- `panel/docs/quality-guardrails.md`

## Verification commands

```bash
bun test src/quality-guardrails.test.ts
bun run build
bunx tsc --noEmit
```
