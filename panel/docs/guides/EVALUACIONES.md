---
title: Evaluaciones de IA (golden set + juez automático)
description: Medí la calidad de los textos que genera la IA con casos de prueba y un juez automático.
audience: user
tags: [guides, evals, evaluaciones, ia, calidad, golden-set]
last_verified: 2026-11-12
status: draft
---
# 🧪 Evaluaciones de IA

Medí la calidad de los textos que genera la IA con casos de prueba y un "juez" automático.

> [!TIP]
> Las evaluaciones vienen **apagadas de fábrica**. Activá el módulo "Evaluaciones de IA" en **Configurar → Módulos** (grupo Inteligencia artificial) antes de usar esta sección.

## Qué hace

Cargás **casos de prueba**: un pedido típico de contenido (como lo harías en "Generar") más lo que esperás de la respuesta. Al ejecutar la evaluación, el panel:

1. Genera varias respuestas por caso con la IA.
2. Un juez automático puntúa cada respuesta de **0 a 1** contra tus expectativas, con veredicto **PASS/FAIL** y una justificación corta.
3. Guarda cada corrida para que puedas comparar en el tiempo.

Un caso aprueba solo si sale bien en **todas** las corridas (criterio **pass^k**): con una sola falla, el caso no pasa. Así detectás respuestas que "a veces" salen mal, que son las más difíciles de encontrar a mano.

## Cuándo usar

- Antes de cambiar el proveedor de IA o el modelo, para confirmar que la calidad no cae.
- Después de ajustar las instrucciones o el conocimiento de marca, para verificar que mejora.
- Cuando un cliente dice "a veces escribe cosas raras": cargá el pedido que falló como caso y mirá las razones del juez.

## Requisitos previos

- Módulo **Evaluaciones de IA** activo en Módulos.
- Al menos un proveedor de IA configurado ([[LLM_SETUP]]).

## Paso a paso

1. Andá a **Revisar y publicar → Evaluaciones** (`/admin/evals`).
2. Creá un caso de prueba con **Crear caso de prueba**:
   - **Canal**: la red o medio del pedido (lista cerrada).
   - **Pedido**: qué querés que escriba la IA (ej: "Post de Instagram para anunciar que llegamos a 1000 clientes").
   - **Expectativas** (opcional, una por línea): lo que la respuesta debería cumplir (ej: "Menciona el servicio de fibra", "Tono cordial").
3. Repetí para cada situación que quieras controlar (5-10 casos dan una buena foto).
4. Tocá **Ejecutar evaluación** y elegí:
   - **Cantidad de corridas por caso (k)**: 1 para probar rápido, 3 equilibrada, 5 estándar (recomendada). Más corridas = más confianza en el resultado.
   - **Canal**: todos o uno solo.
5. La evaluación corre en segundo plano: podés seguir usando el panel. Actualizá la página en unos segundos para ver los resultados.
6. Revisá la tabla: cada caso muestra su último **puntaje**, el **veredicto** y cuántas corridas hizo. Si un caso falla, leé las razones del juez y ajustá las instrucciones o el conocimiento de marca.

## Cómo leer los resultados

- **PASS**: la respuesta cumplió las expectativas del caso.
- **FAIL**: no las cumplió; el puntaje indica qué tan lejos quedó (0 % = no sirve, 100 % = cumple todo).
- **pass^k**: el caso aprueba solo si *todas* las corridas dieron PASS. Una sola FAIL hunde el caso: es el criterio más exigente y el que mejor anticipa problemas en producción.
- Cada empresa (tenant) ve y corre solo sus propios casos: los datos quedan aislados.

## Buenas prácticas

- Escribí expectativas concretas y verificables ("menciona fibra óptica", "menos de 100 palabras") en vez de generales ("que sea bueno").
- Ejecutá con k=5 antes de cambios grandes y con k=1 mientras ajustás.
- Borrá los casos de prueba que ya no representen pedidos reales para mantener el golden set útil.
