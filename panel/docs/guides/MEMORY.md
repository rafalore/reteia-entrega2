---
title: Memoria Del Sistema
description: La memoria vectorial de Reteia funciona en segundo plano sin pantalla propia: qué guarda, cómo se consulta desde Agentes y dónde configurar la coherencia de marca.
audience: user
tags: [guides, memory, memoria, sistema]
last_verified: 2026-11-12
status: draft
---
# 🧠 Memoria del sistema

Cómo Reteia recuerda contexto entre sesiones y dónde se configura realmente cada cosa.

> [!TIP]
> ¿Buscabas una pantalla "Configuración → Memoria"? No existe. La memoria del panel corre sola, en segundo plano. Acá te explicamos qué hace y qué herramientas usar para cada necesidad.

## Qué hace

La memoria vectorial del panel guarda contenido, decisiones y contexto de forma persistente, y los recupera por similitud de significado cuando la IA los necesita. Así, el trabajo de una sesión no se pierde cuando empezás otra.

Todo esto es automático: el panel embibe los textos a memoria y los consulta sin que nadie lo opere.

## Qué NO hay (para que no busques en vano)

- No hay una pantalla para revisar o editar "temas recordados".
- No hay un toggle para "recordar automáticamente de publicaciones anteriores" ni ajuste de días de historia.
- No hay métricas de memoria en ningún menú.

## Lo único visible: Memoria de desarrollo (solo admin)

En **Agentes → Agentes** (`/admin/agents`), al final de la página, hay una tarjeta **Memoria de desarrollo** que solo ve el usuario admin. Ojo: es la memoria **del código del panel** (el sistema resume periódicamente la documentación interna del proyecto y la guarda como memoria vectorial), **no** es memoria de tus publicaciones de redes.

Desde esa tarjeta podés:

- **Refrescar memoria ahora:** fuerza una actualización inmediata en vez de esperar al ciclo automático de 24 horas.
- **Consultar memoria:** escribí una pregunta en el buscador y presioná **Buscar** para ver los fragmentos guardados más parecidos, con su porcentaje de similitud.

## Para la coherencia de marca entre publicaciones

La memoria interna no es la herramienta para esto. Si lo que querés es que los posts nuevos mantengan tono y no repitan temas, configurá:

- **Voz de marca** (`/admin/brand-voice`): tono y estilo de la marca. Ver [[BRAND_VOICE]].
- **Conocimiento de marca** (`/admin/knowledge`): quién es tu empresa, productos y datos. Ver [[RAG]].
- **Instrucciones** (`/admin/prompts`): prompts maestros que aplican a cada generación. Ver [[MASTER_PROMPT]].

## Privacidad

- La memoria es local a cada instancia de Reteia: los vectores se guardan en la base de datos del panel.
- No se comparte con proveedores de IA más allá de las llamadas normales de embeddings (ver [[EMBEDDINGS]]).

## Véase también

- [[EMBEDDINGS]] — cómo se generan los vectores de la memoria.
- [[RAG]] — la base de conocimiento que usa la IA para generar contenido.
- [[BRAND_VOICE]] — configuración de voz de marca.
- [[AI_AGENTS]] — los agentes que consultan la memoria.
