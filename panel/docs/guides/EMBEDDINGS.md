---
title: Embeddings Y Vectores
description: Qué son los embeddings, cómo los genera Reteia automáticamente desde tus proveedores de IA y dónde se usan (búsqueda semántica, RAG y memoria).
audience: user
tags: [guides, embeddings, vectores]
last_verified: 2026-11-12
status: draft
---
# 🔢 Embeddings y vectores

Entendé qué son los embeddings, cómo los genera Reteia sin que tengas que configurar nada y dónde se usan.

> [!TIP]
> Buenas noticias: no hay nada que configurar. Los embeddings se generan solos a partir de tus proveedores de IA. Esta guía te explica cómo funciona para que sepas qué esperar.

## Qué hace

Los embeddings convierten textos en vectores numéricos para encontrar contenido similar por significado, no solo por palabras exactas. Reteia los usa para la búsqueda de contexto del sitio (RAG), la búsqueda híbrida y la memoria vectorial del panel.

## Cómo los genera Reteia (automático)

Reteia no tiene una pantalla de embeddings: los vectores se generan solos, en el momento, usando las configuraciones de IA que ya tengas activas. El orden es:

1. **Ollama primero:** si tenés un proveedor Ollama activo, el panel le pide el embedding a él.
2. **Después, proveedores compatibles con OpenAI:** si no hay Ollama (o falla), prueba con los proveedores cloud configurados.
3. **Respaldo local (keyword-hash):** si ningún proveedor responde, el panel genera un vector local determinístico para que la búsqueda nunca se rompa. Es el plano de emergencia: la búsqueda por palabras clave sigue funcionando aunque no haya IA disponible.

O sea: mientras tengas al menos un proveedor de IA configurado en [[LLM_SETUP]], la búsqueda semántica funciona. Y si todo falla, el respaldo local evita que el panel quede en blanco.

## Dónde se configura (spoiler: en ningún lado nuevo)

Los embeddings se derivan de la configuración que ya hiciste en **Configurar → Inteligencia artificial → Proveedores de IA** (`/admin/settings/llm`). No hay credenciales, modelos ni botones extra que tocar.

- Si cambiás de proveedor de IA, los embeddings nuevos usan el proveedor nuevo.
- Los vectores viejos quedan guardados con la marca del espacio que los generó. Para reindexar el contenido del sitio con el modelo actual, apretá **Actualizar contexto RAG** en la tarjeta **Contexto del sitio web** de esa misma pantalla (ver [[RAG]]).

## Dónde se usan

- **Búsqueda de contexto (RAG):** la IA encuentra los fragmentos de tu sitio y tu conocimiento de marca más relevantes antes de generar contenido (ver [[RAG]]).
- **Búsqueda híbrida:** combina vectores con el ranking clásico por palabras (toggle opcional en Proveedores de IA; ver [[RAG]]).
- **Memoria vectorial:** el panel guarda contexto entre sesiones y lo recupera por similitud (ver [[MEMORY]]).

## Qué NO hace

- No hay una pantalla **Configuración → IA → Embeddings**: no existe como tal en el panel.
- No hay métricas de índice en pantalla (vectores indexados, latencia, etc.).
- No hay un botón para "probar conexión" de embeddings: si la búsqueda devuelve resultados, los embeddings están funcionando.

## Buenas prácticas

- Configurá al menos un proveedor de IA en [[LLM_SETUP]]: es lo único que necesitás para que la búsqueda semántica funcione.
- Si cambiás de proveedor o de modelo, apretá **Actualizar contexto RAG** para reindexar el sitio con el espacio nuevo.
- Si la búsqueda se pega rara después de un cambio de proveedor, revisá que el proveedor nuevo esté activo y volvé a actualizar el contexto.

## Véase también

- [[RAG]] — cómo la IA usa los embeddings para responder con tu conocimiento.
- [[LLM_SETUP]] — configuración de proveedores de IA.
- [[MEMORY]] — la memoria vectorial del panel.
- [[AI_AGENTS]] — agentes que usan embeddings.
