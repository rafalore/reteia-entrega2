---
title: Observabilidad (trazas y costo de IA)
description: Activá el módulo de observabilidad para ver qué hace la IA: llamadas al modelo, herramientas de los agentes, costo estimado por cliente y tiempos de respuesta.
audience: user
tags: [guides, observabilidad, trazas, costo, ia, otel]
last_verified: 2026-11-12
status: draft
---
# 📈 Observabilidad (trazas y costo de IA)

Vé qué está haciendo la IA en tu panel: cada llamada al modelo, cada herramienta que usa un agente y cada corrida, con costo estimado y tiempos de respuesta.

> [!TIP]
> La observabilidad viene **apagada de fábrica**. Activá el módulo **Observabilidad (trazas de IA)** en **Configurar → Módulos** (grupo Inteligencia artificial) antes de usar esta sección.

## Qué hace

Cuando el módulo está activo, el panel registra automáticamente:

- **Llamadas al modelo de IA** (chat): qué modelo respondió, cuántos tokens entraron y salieron, y cuánto tardó.
- **Herramientas que usan los agentes** (execute_tool): qué herramienta ejecutó cada agente autónomo.
- **Corridas de agentes** (invoke_agent): cuándo arrancó y terminó cada tarea.

La pantalla **Observabilidad** (`/admin/observability`) muestra todo en formato de tabla:

- Las **trazas recientes** (las últimas 200 operaciones).
- El **costo estimado por cliente** (tenant), calculado con los tokens que cada proveedor reporta.
- La **latencia** de las llamadas al modelo: tiempo mediano (p50) y el peor 5 % (p95).

## Cuándo usar

- Después de activar módulos nuevos de IA, para confirmar que funcionan y cuánto gastan.
- Cuando un cliente pregunta "¿cuánto me está costando la IA?".
- Antes de cambiar de proveedor o de modelo, para comparar tiempos y costo reales.
- Cuando algo "tarda mucho": el p95 te muestra si hay corridas anómalas.

## Requisitos previos

- Módulo **Observabilidad (trazas de IA)** activo en Módulos.
- Al menos un proveedor de IA configurado ([[LLM_SETUP]]).

## Paso a paso

1. Andá a **Configurar → Módulos** y activá **Observabilidad (trazas de IA)**.
2. Abrí **`/admin/observability`** en el navegador.
3. Revisá las tres secciones: trazas recientes, costo por cliente y latencia.
4. Usá el panel normalmente (generar contenido, correr agentes) y volvé a la pantalla: las operaciones nuevas aparecen en la lista.

Si el módulo está apagado, la pantalla muestra un aviso amable con un link directo a **Configurar → Módulos** — nunca un error de permisos.

## Cómo leer las trazas

- **chat**: una conversación con el modelo. Los tokens de entrada/salida y el tiempo que tardó aparecen cuando el proveedor los reporta.
- **execute_tool**: un agente ejecutó una herramienta (por ejemplo, crear un borrador).
- **invoke_agent**: arranque o cierre de una corrida del runtime agentico.
- El **costo** es una estimación a partir de los tokens: si un proveedor no reporta uso de tokens, su costo puede figurar en cero aunque haya respondido.
- Cada empresa (tenant) ve solo sus propias trazas: los datos quedan aislados.

## Qué NO hace

- Es **solo lectura**: no tiene formularios ni cambia ningún comportamiento del panel.
- No envía alertas ni avisos: es una pantalla para mirar, no un monitor con alarmas.
- Los registros se guardan en el servidor del panel (archivo de logs local con rotación automática); no se suben a ningún servicio externo.

## Buenas prácticas

- Activá el módulo solo cuando lo vayas a usar: el registro escribe un archivo de logs en el servidor.
- Si el archivo de trazas crece mucho, el panel lo rota automáticamente (el anterior se archiva como respaldo).
- Cruzá los resultados con [[EVALUACIONES]]: las evaluaciones miden la **calidad** de lo que genera la IA; la observabilidad mide el **costo y el tiempo**.

## Véase también

- [[EVALUACIONES]] — medir la calidad de los textos de la IA.
- [[AGENTIC_RUNTIME]] — las corridas de agentes que generan las trazas.
- [[LLM_SETUP]] — proveedores de IA que se registran.
