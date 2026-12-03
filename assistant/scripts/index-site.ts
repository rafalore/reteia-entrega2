#!/usr/bin/env bun
/**
 * @file scripts/index-site.ts
 * @brief CLI: crawl + index the public site into the assistant RAG store.
 *
 * @description
 * Usage: `bun run index`. Delegates to runIndexing(); prints a one-line
 * summary per page and a final count. Exit code 0 on success (errors listed
 * but non-fatal), 1 only when indexing cannot run at all.
 */

import { runIndexing, indexStats } from '../src/indexer';

// No args: crawlSite() derives absolute entry URLs from config.siteBaseUrl +
// config.sitePaths. Passing config.sitePaths directly would hand relative
// paths ("/", "/ar/") to the fetcher, which fails — same call as the admin
// reindex endpoint in server.ts.
try {
  const result = await runIndexing();
  for (const err of result.errors) console.warn(`[index] WARN ${err}`);
  console.log(`[index] ${result.pages} pages, ${result.chunks} chunks (errors: ${result.errors.length})`);
  const stats = indexStats();
  console.log(`[index] DB totals -> pages: ${stats.pages}, chunks: ${stats.chunks}`);
  process.exit(result.errors.length && result.pages === 0 ? 1 : 0);
} catch (err: any) {
  console.error(`[index] FATAL ${err?.message || err}`);
  process.exit(1);
}
