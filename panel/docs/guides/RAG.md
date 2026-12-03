---
title: RAG (Retrieval Augmented Generation)
description: Cómo la IA usa tu conocimiento de marca y tu sitio web para generar respuestas fundamentadas, con la búsqueda híbrida y el grafo de conocimiento como opcionales.
audience: user
tags: [guides, rag, retrieval, augmented, generation]
last_verified: 2026-11-12
status: draft
---
# 📚 RAG (Retrieval Augmented Generation)

Usá tu base de conocimientos para que la IA genere respuestas fundamentadas.

> [!TIP]
> No vas a encontrar una pantalla que se llame "RAG". El RAG es el mecanismo que usan varias pantallas del panel: acá te mostramos dónde vive cada pieza y cómo activarla.

## Qué hace

RAG recupera fragmentos relevantes de tus documentos, tu sitio web o tus posts anteriores antes de generar una respuesta. Reduce alucinaciones y mejora la precisión.

## Las tres piezas (mapa rápido)

El RAG del panel se maneja desde tres lugares, cada uno con su función:

- **Conocimiento de marca** (`/admin/knowledge`): acá cargás las fuentes (sitio web, archivos PDF/DOCX, preguntas guiadas, posts publicados). Es la base de conocimiento.
- **Proveedores de IA** (`/admin/settings/llm`): la tarjeta **Contexto del sitio web** tiene el botón **Actualizar contexto RAG** y el toggle de **Búsqueda híbrida (BM25 + vectorial)**. Solo la ve el usuario admin.
- **Grafo de conocimiento** (`/admin/knowledge/graph`): una forma opcional de explorar el conocimiento como entidades y relaciones. Requiere el módulo activo.

## Requisitos previos

- Al menos un proveedor de IA configurado en [[LLM_SETUP]] (los embeddings se derivan solos de esa configuración: ver [[EMBEDDINGS]]).
- Para el contexto del sitio: tu sitio web cargado en la configuración de Marca.

## Paso a paso: cargar tu conocimiento

1. Andá a **Configurar → Inteligencia artificial → Conocimiento de marca** (`/admin/knowledge`).
2. En el **paso 1 (Fuentes)**, cargá lo que la IA necesita saber de tu empresa:
   - **Sitio web**: pegá la URL y presioná **Agregar sitio**. El sistema recorre hasta 10 páginas del mismo dominio.
   - **Archivos PDF / DOCX**: subí presentaciones, manuales o propuestas con **Subir archivo**.
   - **Preguntas guiadas**: respondé en tus propias palabras.
   - **Tus posts publicados**: marcá **Incluir mis posts publicados como fuente** y presioná **Agregar posts publicados**.
3. Seguí los pasos 2 a 4 del asistente: la IA consolida todo en una ficha de marca, generás los prompts, los probás y recién ahí los activás.

## Paso a paso: actualizar el contexto del sitio

1. Andá a **Configurar → Inteligencia artificial → Proveedores de IA** (`/admin/settings/llm`).
2. Buscá la tarjeta **Contexto del sitio web**.
3. Presioná **Actualizar contexto RAG**: el panel vuelve a leer tu sitio web y reindexa el contenido para la IA.

Conviene apretarlo después de cambiar el sitio y cada tanto, de todos modos, para que la búsqueda trabaje sobre contenido fresco.

## Búsqueda híbrida (opcional)

En la misma tarjeta **Contexto del sitio web** hay un toggle **Búsqueda híbrida (BM25 + vectorial)** (también figura como módulo **Búsqueda híbrida del contexto** en **Configurar → Módulos**, grupo Inteligencia artificial). Viene apagada.

- **Apagada (default):** la búsqueda de contexto funciona como siempre: similitud semántica de embeddings.
- **Prendida:** combina la similitud vectorial con el ranking clásico por términos (BM25), fusiona ambos con Reciprocal Rank Fusion (RRF) y re-ordena los 10 primeros resultados con la IA. Si el re-ordenamiento falla, se mantiene el orden fusionado sin cambios: la generación nunca se rompe.

Consejo: antes de activarla, apretá **Actualizar contexto RAG** para reindexar el sitio con el fingerprint de modelo actual. Si algo no convence, desactivá el toggle: volvés al comportamiento anterior en el acto.

## Grafo de conocimiento (GraphRAG, opcional)

En **Configurar → Inteligencia artificial → Grafo de conocimiento** (`/admin/knowledge/graph`) podés convertir el conocimiento de marca en un grafo de entidades y relaciones. Viene apagado: activá el módulo **Grafo de conocimiento** desde **Configurar → Módulos**, grupo Inteligencia artificial.

- **Estado:** te muestra cuántas entidades y relaciones tiene el grafo.
- **Extraer del texto:** pegá un texto y presioná **Extraer y cargar**: la IA extrae triples (sujeto, predicado, objeto) que se cargan en el grafo. Las variantes de un mismo nombre ("Fibra Óptica" / "fibra optica") se unen en una sola entidad.
- **Buscar en el grafo:** escribí una consulta, elegí la **Profundidad** (1 salto = relaciones directas, 2 = directas + indirectas, 3 = máximo) y presioná **Buscar**. La búsqueda arranca de las entidades que coinciden con las palabras clave y expande por relaciones, mostrando el subgrafo con pesos y los fragmentos fuente asociados.
- Los datos están aislados por tenant: cada empresa ve solo su propio grafo.

## Qué NO hace

- No hay una pantalla de configuración RAG aparte: las fuentes se cargan en Conocimiento de marca y las opciones de búsqueda viven en Proveedores de IA.
- No hay un probador de RAG: para comprobar que la IA usa tu conocimiento, generá un contenido de prueba y revisá el resultado.
- El RAG solo puede extraer de documentos que ya estén cargados: asegurate de tener tu base de conocimientos subida antes de usar el chat.

## Véase también

- [[EMBEDDINGS]] — cómo se generan los vectores que usa el RAG.
- [[AI_AGENTS]] — agentes que usan RAG.
- [[MODULOS]] — dónde se activan la búsqueda híbrida y el grafo.
- [[GUARDRAILS]] — seguridad en respuestas.
