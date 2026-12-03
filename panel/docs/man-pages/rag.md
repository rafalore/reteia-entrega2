---
title: rag
description: rag.ts — contexto del sitio y búsqueda semántica para el pipeline RAG (indexado de páginas, embeddings con fingerprint de espacio y búsqueda por coseno con fallback).
audience: developer
tags: [man, pages, rag, embeddings, rag]
last_verified: 2026-10-21
status: verified
---
# NAME

rag.ts — Site context management and semantic search for the RAG pipeline.

# SYNOPSIS

```ts
import {
  refreshSiteContext,
  searchSiteContext,
  getSiteContext,
  saveSiteContext,
  clearSiteContext,
  clearSemanticChunks,
} from './rag';
```

# DESCRIPTION

rag.ts administra el contexto del sitio que consumen las tareas de generación
de la IA y expone búsqueda semántica sobre ese contexto.

**Indexado (`refreshSiteContext`)**: baja las páginas configuradas (por
defecto, las derivadas de la marca), guarda el texto crudo en la tabla
`site_context`, lo divide en chunks de ~1200 caracteres (`chunkText`) y
embeddea cada chunk con `generateEmbedding()`. Cada chunk se persiste en
`site_context_chunks` con su vector (JSON) y el **fingerprint del espacio de
embeddings** en la columna `model` (p. ej. `ollama:bge-m3`,
`openrouter:text-embedding-3-small`). Filas legadas con `model NULL` quedan
fuera de la búsqueda hasta el próximo reindexado.

**Búsqueda (`searchSiteContext`)**:

1. Lee todos los chunks con su `model`.
2. Calcula el **espacio dominante** con `dominantEmbeddingModel()` (el
   fingerprint más frecuente entre los chunks no nulos).
3. Embeddea la query con `generateEmbeddingPinned(target, query)`, que pincha
   el provider/modelo exacto aunque el fallback dinámico haya cambiado de
   proveedor entre indexado y búsqueda.
4. Filtra `sameSpace`: solo compara contra filas cuyo `model` coincida con el
   fingerprint real devuelto. Nunca mezcla vectores de espacios distintos.
5. Ordena por similitud coseno, descarta ruido (< 0.15) y devuelve los top-K
   chunks hasta `maxChars`.
6. Si la búsqueda semántica no devuelve nada, hace fallback al texto crudo
   más reciente (`getSiteContext`).

# EMBEDDING SPACE FINGERPRINT

Los embeddings viven en `src/embedding-core.ts` y se re-exportan desde
`src/embeddings.ts`:

- `EmbeddingResult.model` — fingerprint `proveedor:modelo` del espacio en que
  se generó el vector (`keyword-fallback:v1` para el fallback por keyword).
- `EMBEDDING_MODEL_META_KEY` — clave `embedding_model` del metadata.
- `KEYWORD_FALLBACK_MODEL` — `keyword-fallback:v1`.
- `dominantEmbeddingModel(models)` — fingerprint más frecuente no nulo.
- `normalizeVector(vec)` — normaliza con norma **L1** (decisión explícita del
  proyecto), no L2.
- `keywordHashEmbedding(text)` — embedding sparse determinista de 384
  dimensiones: hash de palabras de más de 3 caracteres, normalizado L1.

El mismo patrón (pinear la query al espacio dominante y filtrar por `model`)
lo aplica la caché del chatbot público de docs en `src/docs-chat.ts`.

# SCHEMA

Definido en `scripts/migrate.ts`:

- `site_context (id, source UNIQUE, title, content, updated_at)` — texto crudo
  por página.
- `site_context_chunks (id, source, chunk_index, content, embedding, model,
  updated_at)` con índice `idx_site_context_chunks_source`. La columna `model`
  se agrega con una migración idempotente
  (`ALTER TABLE site_context_chunks ADD COLUMN model TEXT`).

# FILES

- Source: `panel/src/rag.ts`
- Embedding core: `panel/src/embedding-core.ts`
- Re-exports: `panel/src/embeddings.ts`
- Consumidor adicional: `panel/src/docs-chat.ts` (caché pública)
- Schema: `panel/scripts/migrate.ts`

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
