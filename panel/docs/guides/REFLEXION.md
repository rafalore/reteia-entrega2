---
title: Aprendizaje del revisor (reflexión)
description: Activá el módulo para que el revisor de contenido de los agentes autónomos recuerde en qué se equivocó antes y mejore con el uso.
audience: user
tags: [guides, reflexion, revisor, critic, aprendizaje, ia, agentes]
last_verified: 2026-11-12
status: draft
---
# 🧠 Aprendizaje del revisor (reflexión)

Hacé que el revisor de contenido de los agentes autónomos **recuerde en qué se equivocó antes**: cuando una pieza necesita correcciones, guarda una lección breve y la tiene en cuenta al revisar la próxima.

> [!TIP]
> El aprendizaje del revisor viene **apagado de fábrica**. Activá el módulo **Aprendizaje del revisor (reflexión)** en **Configurar → Módulos** (grupo Inteligencia artificial) antes de usarlo.

## Qué hace

En los goals autónomos hay un paso **revisor** (llamado `critic`): evalúa la pieza contra una checklist y responde **PASS** (sirve), **REVISE** (corregir y reevaluar) o **FAIL** (no sirve). Con este módulo activo:

- **Antes de evaluar**, el revisor recibe las lecciones aprendidas en ciclos anteriores del mismo cliente (como máximo las **5** más recientes) y las tiene en cuenta.
- **Cuando un ciclo cierra con algo que corregir**, el sistema guarda una lección breve y accionable, por ejemplo: *"el claim de velocidad requiere cita"* o *"no usar ese tono para ese canal"*.
- Las lecciones son **por cliente**: cada empresa ve solo las suyas, guardadas en el servidor del panel.

## Cuándo usar

- Cuando corrés goals con paso de revisión seguido y notás que el revisor repite las mismas observaciones: con el módulo activo, una vez corregido un punto deja de pedirlo.
- Si el estilo de tu marca tiene reglas concretas que el revisor debería aplicar siempre (citas obligatorias, tonos por canal, formatos).

## Requisitos previos

- Módulo **Aprendizaje del revisor (reflexión)** activo en Módulos.
- Módulo **Modo agentes autónomos** activo y goals que incluyan un paso de revisión (`critic` con checklist): sin corridas del revisor no hay nada de qué aprender ([[AGENTIC_RUNTIME]]).
- Al menos un proveedor de IA configurado ([[LLM_SETUP]]).

## Paso a paso

1. Andá a **Configurar → Módulos** y activá **Aprendizaje del revisor (reflexión)** (grupo Inteligencia artificial).
2. Asegurate de que el **Modo agentes autónomos** esté activo y de que tus goals incluyan un paso de revisión con checklist.
3. Ejecutá los goals normalmente (**Agentes → Goals autónomos** → abrí el goal → **Ejecutar goal**).
4. Dejá que el revisor trabaje: cada vez que una pieza necesita correcciones o falla con razones concretas, se guarda una lección sola. No tenés que hacer nada más.

## Qué ver cuando funciona

- **No hay una pantalla propia** ni una lista de lecciones para mirar: el módulo no agrega menús ni botones.
- Se manifiesta en las corridas: con el tiempo, el revisor deja de pedir dos veces la misma corrección porque ya la recuerda.
- Una pieza aprobada de entrada **no genera lección** (no hubo nada que corregir): ver que el módulo "no pasa nada" en esos casos es el comportamiento correcto.

## Qué NO hace

- **Nunca cambia un veredicto ya emitido**: solo informa las evaluaciones futuras.
- No aprende de piezas aprobadas de entrada ni de correcciones a medias (un REVISE que todavía no cerró).
- No se puede ver, editar ni borrar lecciones desde el panel: el sistema guarda solo las 5 más recientes y descarta las viejas automáticamente.
- Si el modelo que redacta la lección falla, **todo sigue funcionando igual que antes**: la evaluación no se interrumpe ni se guarda texto basura.
- Con el módulo apagado, el revisor queda exactamente como siempre: sin lecturas ni aprendizaje.

## Buenas prácticas

- Usá checklists de revisión concretas (3 a 6 ítems): las lecciones salen de las razones del veredicto, a más detalle, mejores lecciones.
- Si una lección quedó desactualizada, no hace falta borrarla: se descarta sola al llenarse el buffer de 5.
- Cruzalo con [[OBSERVABILIDAD]] para ver cuántas corridas y evaluaciones hace el revisor, y con [[EVALUACIONES]] para medir si la calidad de las piezas mejora.

## Véase también

- [[AGENTIC_RUNTIME]] — los goals autónomos y el paso de revisión donde actúa este módulo.
- [[EVALUACIONES]] — medir la calidad de lo que genera la IA.
- [[OBSERVABILIDAD]] — ver las corridas de agentes y su costo.
