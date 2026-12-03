---
title: Permisos de herramientas por intención
description: Protección extra para los agentes autónomos: cada corrida solo puede usar las herramientas que necesita para lo que está haciendo, y los intentos fuera de lista quedan registrados.
audience: user
tags: [guides, seguridad, agentes, permisos, intencion, agentic]
last_verified: 2026-11-12
status: draft
---
# 🛡️ Permisos de herramientas por intención

Una protección extra para el **modo agentes autónomos**: cada corrida le dice al panel qué está haciendo (generar contenido, publicar, analizar o moderar) y el panel le permite usar **solo** las herramientas de esa tarea. Nada más.

> [!TIP]
> La protección viene **apagada de fábrica**. Activá el módulo **Permisos de herramientas por intención** en **Configurar → Módulos** (grupo Inteligencia artificial) antes de usar esta sección.

## Qué hace

Cuando un agente autónomo arranca, su corrida declara una **intención** (una de estas, cerrada):

- **generar** — crear textos, imágenes o borradores.
- **publicar** — programar o publicar contenido.
- **analizar** — métricas, reportes y estado de cuentas.
- **moderar** — revisión y gestión de la comunidad.

Con la protección activa, el agente solo puede ejecutar las herramientas de su intención. Si está generando contenido, **no puede** tocar las herramientas de publicar ni las de gestión de la plataforma. Los límites vienen prefijados con el menor privilegio posible; el administrador puede ampliarlos desde la configuración avanzada (clave `tool_intent_map`), nunca desde la corrida del agente.

El comportamiento es **cerrado a prueba de fallas**: si la corrida no declara intención, asume "generar" (la más restrictiva); si declara algo que no existe, **no ejecuta nada**.

## Qué mensajes va a ver el usuario

- En el detalle de la corrida (o el monitor AG-UI), una herramienta bloqueada aparece como **nodo fallido** con el motivo `tool_intent_denied:<herramienta>`: el nombre de la herramienta que el agente quiso usar y no estaba en su lista.
- Cada intento bloqueado queda **registrado en la auditoría** del runtime agentico: quién corría, qué intención declaró y qué herramienta intentó.
- La corrida **no se corta**: el nodo fallido se marca, se informa y el resto de la corrida sigue (igual que cualquier otra herramienta que rechaza ejecutar).

## Cuándo usar

- Si activaste el **modo agentes autónomos** y querés una red de seguridad más fina que "todo o nada".
- En equipos donde los agentes ejecutan tareas programadas y querés que un agente de generación nunca publique solo.
- Para dejar rastro auditable de qué intentó hacer cada corrida.

## Requisitos previos

- Módulo **Modo agentes autónomos** ([[AGENTIC_RUNTIME]]) activo: la protección aplica al runtime agentico.
- Módulo **Permisos de herramientas por intención** activo en Módulos.

## Paso a paso

1. Andá a **Configurar → Módulos** y activá **Modo agentes autónomos** (si todavía no está activo).
2. Activá también **Permisos de herramientas por intención** (grupo Inteligencia artificial).
3. Corré una tarea agentica normalmente desde **Agentes**.
4. Revisá el detalle de la corrida: si el agente intentó algo fuera de su intención, vas a ver el nodo fallido con `tool_intent_denied`.

Con la protección apagada, el comportamiento es exactamente el de siempre: las herramientas se ejecutan según lo que decida el agente, sin filtro por intención.

## Buenas prácticas

- No amplíes el mapa de herramientas (`tool_intent_map`) salvo que una tarea real lo necesite: el valor por defecto ya es el mínimo privilegio.
- Revisá la auditoría de vez en cuando: intentos repetidos de `tool_intent_denied` pueden indicar que un prompt maestro empuja al agente fuera de su tarea.
- Recordá que esta protección **complementa** (no reemplaza) la aprobación humana de acciones sensibles del runtime agentico.

## Véase también

- [[AGENTIC_RUNTIME]] — cómo funcionan las corridas de agentes y la aprobación por paso.
- [[SECURITY]] — buenas prácticas generales de seguridad del panel.
- [[OBSERVABILIDAD]] — dónde ver las trazas de lo que ejecutó cada corrida.
