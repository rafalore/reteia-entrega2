---
title: Voz De Marca (Brand Voice)
description: La voz de marca es un conjunto de reglas de estilo, tono, palabras permitidas/prohibidas y ejemplos que guían a los modelos de IA al crear contenido. Reteia…
audience: user
tags: [guides, brand, voice, voz, marca]
last_verified: 2026-11-12
status: draft
---
# Voz de marca (Brand Voice)

> Configurá perfiles de tono que se inyectan automáticamente en los prompts maestros para que toda la generación de contenido respete la identidad de marca.

> [!TIP]
> Solo un perfil puede estar activo a la vez: creá perfiles separados por contexto (ventas, soporte, novedades) y activá el que necesites antes de generar contenido.

## Qué es

La **voz de marca** es un conjunto de reglas de estilo, tono, palabras permitidas/prohibidas y ejemplos que guían a los modelos de IA al crear contenido. Reteia permite crear varios perfiles y activar uno a la vez.

## Requisitos

- Tener al menos un proveedor LLM configurado (ver [LLM_SETUP](/admin/docs/guides/LLM_SETUP.md)).
- Tener borradores aprobados o publicados para usar como ejemplos.
- Estar autenticado: las rutas de voz de marca no piden un permiso adicional, pero el acceso directo está en el menú **Configurar → Marca → Voz de marca**, que solo se muestra a roles con `brand.view`.

## Paso a paso

### 1. Crear un perfil

1. Andá a **Configurar → Marca → Voz de marca** (`/admin/brand-voice`).
2. Hacé clic en **Nuevo perfil**.
3. Completá:
   - **Nombre**: identificación del perfil, ej. "Corporativo".
   - **Descripción**: para qué situación se usa.
   - **Palabras de tono**: una por línea, ej. `profesional`, `directo`, `cercano`.
   - **Palabras prohibidas**: expresiones a evitar, ej. `jerga`, `lunfardo`, `metatexto`.
   - **Frases de ejemplo**: frases representativas de la marca.
   - **Términos slop adicionales** (opcional): frases hechas de IA propias que querés detectar en los captions, una por línea. Se guardan en la columna `slop_terms` del perfil (JSON, lista vacía por defecto) y cumplen dos funciones: se suman a la lista base del linter de captions y se inyectan en el prompt de voz de marca. Si no cargás ninguno, el prompt no cambia: la línea de slop solo aparece cuando el perfil aporta al menos un término.

### 2. Seleccionar borradores de ejemplo

En el formulario de edición, seleccioná uno o más borradores aprobados/publicados del listado. Estos sirven como referencia concreta para el análisis.

### 3. Analizar ejemplos con IA

Hacé clic en **Analizar ejemplos**. Reteia envía los borradores al LLM configurado y genera:

- una lista refinada de palabras de tono,
- palabras o expresiones a evitar,
- frases representativas,
- un bloque de **reglas generadas** en lenguaje natural.

> El análisis también busca ejemplos similares en la memoria vectorial para enriquecer la extracción.

### 4. Previsualizar el prompt inyectado

En la misma pantalla de edición se muestra una vista previa del texto que se agregará al final del system prompt de todas las generaciones. Revisalo y ajustá manualmente lo que necesites.

### 5. Activar el perfil

Desde el listado principal, usá el botón **Activar**. Solo un perfil puede estar activo por marca; al activar uno, los demás se desactivan automáticamente.

Cuando un perfil está activo, `buildSystemPrompt()` lo inyecta al final del prompt. Si no hay perfiles activos, el comportamiento es idéntico al anterior.

### 6. Desactivar o eliminar

- **Desactivar**: deja de inyectarse pero conserva el perfil para usarlo después.
- **Eliminar**: borra el perfil definitivamente.

## Buenas prácticas

- Empezá con 3–5 borradores que consideres representativos.
- Revisá las reglas generadas antes de activar el perfil.
- Mantené las palabras prohibidas cortas y concretas.
- Usá frases de ejemplo reales de la marca, no genéricas.
- Si cambia la estrategia de marca, actualizá o reemplazá el perfil activo.

## Solución de problemas

| Síntoma | Posible causa | Solución |
|---|---|---|
| El análisis falla | No hay LLM configurado o fallan todos los proveedores | Revisá `/admin/settings/llm` y el estado de los proveedores. |
| No aparecen borradores | No hay borradores aprobados/publicados | Aprobá al menos un borrador en `/admin/review`. |
| El prompt no cambia | Ningún perfil activo | Activá un perfil desde `/admin/brand-voice`. |
| El resultado suena igual | Las reglas son muy genéricas | Agregá más ejemplos y palabras prohibidas específicas. |

## Véase también

- [MASTER_PROMPT](/admin/docs/guides/MASTER_PROMPT.md) — edición de prompts maestros.
- [LLM_SETUP](/admin/docs/guides/LLM_SETUP.md) — configuración de proveedores de IA.
- [REVIEW_WORKFLOW](/admin/docs/guides/REVIEW_WORKFLOW.md) — flujo de aprobación de borradores.
