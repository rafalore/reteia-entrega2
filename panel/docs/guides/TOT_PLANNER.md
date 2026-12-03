---
title: Planificación con alternativas (árbol de planes)
description: Activá el módulo para que el planificador de goals compare varias alternativas con una regla fija de costo y riesgo antes de elegir el plan.
audience: user
tags: [guides, tot-planner, planner, planificacion, alternativas, agentes, ia]
last_verified: 2026-11-12
status: draft
---
# 🌳 Planificación con alternativas (árbol de planes)

Hacé que el planificador de goals **compare varias opciones antes de elegir**: en lugar de pedirle un único plan a la IA, le pide varias alternativas completas, las puntúa con una regla fija, descarta las débiles y se queda con la mejor.

> [!TIP]
> La planificación con alternativas viene **apagada de fábrica**. Activá el módulo **Planificación con alternativas (árbol de planes)** en **Configurar → Módulos** (grupo Inteligencia artificial) antes de usarlo.

## Qué hace

Cuando pedís **generar el plan de un goal con IA**, el planificador:

1. **Pide 3 alternativas completas y distintas** al modelo (por ejemplo una conservadora, una intermedia y una más audaz).
2. **Valida cada una** contra las reglas del sistema: el plan tiene que ser para ese goal y, si el goal declara canales, tiene que terminar en un paso `publish` (la publicación siempre frena en una persona, igual que antes).
3. **Les pone un puntaje con una regla fija y transparente**: menos pasos, menor costo estimado y menor riesgo puntúan mejor. Las alternativas que quedan bajo el umbral se descartan; si todas quedan abajo, gana la de mayor puntaje (nunca se queda sin plan).
4. **Profundiza solo en la mejor rama**: pide variantes mejoradas de esa alternativa y solo la adopta si puntúa mejor que el ganador actual. Profundizar nunca empeora el plan.
5. **Si algo falla** (el modelo responde mal o rompe el formato), vuelve al planificador de siempre automáticamente: el goal no se pierde y no ves ningún error.

## Cuándo usar

- Cuando los goals generan planes muy largos o con pasos que no aportan: la regla de puntaje favorece planes más cortos y baratos.
- Si querés que la IA explore más de un enfoque antes de comprometerse con un plan, sin perder el control ni la edición a mano.

## Requisitos previos

- Módulo **Planificación con alternativas (árbol de planes)** activo en Módulos.
- Módulo **Modo agentes autónomos** activo: este módulo solo actúa cuando se genera el plan de un goal, y esa pantalla solo existe con el modo autónomo prendido ([[AGENTIC_RUNTIME]]). Sin modo autónomo no hay planificador que mejorar.
- Al menos un proveedor de IA configurado ([[LLM_SETUP]]).

## Paso a paso

1. Andá a **Configurar → Módulos** y activá **Planificación con alternativas (árbol de planes)** (grupo Inteligencia artificial).
2. Asegurate de que el **Modo agentes autónomos** también esté activo.
3. Andá a **Agentes → Goals autónomos** (`/admin/agentic`) y creá un goal; respondé al supervisor si te pregunta.
4. En la ficha del goal, tocá **Regenerar plan con IA**: el plan nuevo pasa por las alternativas y la poda sin que tengas que hacer nada distinto.
5. Revisá el plan como siempre: seguís pudiendo editarlo a mano o regenerarlo antes de ejecutar.

## Qué ver cuando funciona

- **La pantalla es exactamente la misma de siempre**: al terminar ves el plan en la ficha del goal con el aviso *"Plan generado. Revisalo y editalo a mano si queres antes de ejecutar."* No aparece ninguna pantalla nueva.
- **No hay visor de alternativas**: hoy el panel no muestra las opciones descartadas ni sus puntajes; la diferencia está en cómo se eligió el plan, no en lo que ves.
- **Si el modelo falla, no te enterás de nada malo**: el planificador clásico toma el control y genera el plan igual, sin errores en pantalla.

## Qué NO hace

- **No ejecuta nada por su cuenta**: solo interviene en el momento de generar el plan; la corrida solo arranca cuando vos tocás **Ejecutar goal**.
- **No toca los planes que ya están guardados**: solo actúa al generar uno nuevo.
- **No cambia las reglas de seguridad**: la publicación sigue frenando en humano y los planes se validan igual que antes.
- Con el módulo apagado, el planificador queda exactamente como siempre: un único plan con reintento.

## Buenas prácticas

- Si el plan que te devuelve te sigue sin convencer, editá el JSON a mano o regeneralo: las alternativas son un punto de partida, no una decisión final.
- Cruzalo con [[OBSERVABILIDAD]] para ver cuánto tarda y cuánto gasta la generación de planes con alternativas.
- Si notás que la generación del plan tarda más que antes, es esperable: se le piden más opciones al modelo antes de elegir. Si algo falla, el planificador clásico cubre.

## Véase también

- [[AGENTIC_RUNTIME]] — los goals autónomos, el planificador y la edición a mano del plan.
- [[REFLEXION]] — el revisor que evalúa las piezas del plan con lecciones aprendidas.
- [[OBSERVABILIDAD]] — medir tiempos y costo de la generación de planes.
