---
title: NAME
description: indexer.ts — RAG del asistente AI-First (CW-145): crawl del sitio, chunking por parrafos con overlap, embeddings, store vectorial en SQLite+JSON y retrieve por similitud coseno (umbral 0.75, topK 3). Re-index completo via admin token o CLI.
audience: developer
tags: [man, pages, assistant, indexer, rag, embeddings, vector-store, crawl, cw-145]
last_verified: 2026-10-04
status: draft
---
# NAME

indexer.ts — Motor RAG del asistente AI-First del sitio (CW-145). Corre un
crawl interno del sitio (entry paths configurables), parte cada pagina en
chunks por parrafos con overlap, genera embeddings y los persiste en SQLite
(tablas `assistant_pages` y `assistant_chunks`, vector como JSON). La
consulta del chat (`retrieve`) hace similitud coseno en TypeScript sobre
todos los chunks y devuelve los mejores sobre umbral.

# SYNOPSIS

```ts
import {
  runIndexing,    // (entries?: string[]) -> { pages, chunks, errors }
  indexPages,     // (pages: CrawledPage[]) -> { pages, chunks } (reemplazo total)
  retrieve,       // (query, threshold=config.ragThreshold, topK=config.ragTopK)
                  //   -> RetrievalHit[] { source, chunkIndex, content, score }
  buildContext,   // (hits, maxChars=config.ragMaxContextChars) -> string
  indexStatus,    // -> [{ source, title, chunks, updated_at }] (admin)
  indexStats,     // -> { pages, chunks }   (health)
  cosineSimilarity, // (a, b) -> number
} from './indexer';
```

CLI:

```bash
cd assistant && bun run index   # scripts/index-site.ts -> runIndexing()
```

# DESCRIPTION

Decision de diseno (desviacion del plan, ver AI_FIRST_ASSISTANT_PLAN.md):
vector store propio en SQLite+JSON con coseno en TS en vez de LanceDB, para
mantener el mismo runtime (Bun) y cero dependencias nativas del servicio.

**Indexacion** (`runIndexing`): `crawler.ts` parte de
`config.siteBaseUrl` (`ASSISTANT_SITE_BASE`) + `config.sitePaths`
(`ASSISTANT_SITE_PATHS`), respeta `crawlAllowPrefixes` y `crawlMaxPages`
(default 30) con timeout de fetch (`ASSISTANT_CRAWL_TIMEOUT_MS`, 10s), y
extrae titulo + texto visible por pagina (seam `__setFetcherForTest` para
tests). `indexPages` hace **reemplazo total**: borra todas las chunks y
pages y reinserta. Por pagina, `chunker.ts` parte el texto por parrafos
(default max 1200 chars, overlap 150); `embeddings.ts` genera el vector por
chunk (provider `ASSISTANT_EMBED_PROVIDER` ollama/openai_compatible,
default `nomic-embed-text`; seam `__setEmbedFnForTest`). Un chunk cuyo
embedding falla se saltea (`continue`), no rompe la corrida. Paginas con
error de fetch se acumulan en `errors` y no rompen el resto. On-demand
solo: endpoint admin o CLI.

**Retrieve** (`retrieve`): embedding de la query; si falla devuelve `[]`.
Coseno contra todos los chunks, filtro `>= threshold` (default **0.75**,
`ASSISTANT_RAG_THRESHOLD`), orden descendente, top **3**
(`ASSISTANT_RAG_TOP_K`). Lista vacia = modo "vacio" (el orchestrator
responde en degradado). El umbral es deliberadamente alto: prefiere
degradar antes que contestar con contexto debil.

**Estado**: `indexStats` alimenta `GET /health` (campos `pages` y
`chunks`); `indexStatus` lista por fuente con cantidad de chunks para el
admin `GET /api/admin/index`. La re-indexacion corre via `POST
/api/admin/index` (Bearer `ASSISTANT_ADMIN_TOKEN`) o `bun run index`.

Tablas (`db.ts`): `assistant_pages(id, source UNIQUE, title, content,
updated_at)` y `assistant_chunks(id, source, chunk_index, content,
embedding JSON, updated_at)` con indice `idx_assistant_chunks_source`. Las
sessions, messages y leads del asistente viven en las mismas tablas
`assistant_*`.

Project: Comway site (comway-FINAL)
Author: Reteia Team
License: MIT

# FILES

- Source: `assistant/src/indexer.ts`, `assistant/src/crawler.ts`,
  `assistant/src/chunker.ts`, `assistant/src/embeddings.ts`,
  `assistant/src/db.ts`
- CLI: `assistant/scripts/index-site.ts` (npm script `index`)
- Route: `assistant/src/server.ts` (admin `GET|POST /api/admin/index`,
  Bearer `ASSISTANT_ADMIN_TOKEN`)
- Tests: `assistant/src/indexer.test.ts`, `assistant/src/chunker.test.ts`

# SEE ALSO

- [assistant-orchestrator.ts](assistant-orchestrator.md)
- [assistant-widget.ts](assistant-widget.md)
