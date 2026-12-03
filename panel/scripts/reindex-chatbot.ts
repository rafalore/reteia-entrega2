/**
 * reindex-chatbot.ts - Rebuild the docs chatbot chunk index (F4 reindex-chatbot).
 *
 * Runs the same rebuildChunkIndex() used by POST /admin/docs/chat/reindex,
 * but from the CLI so CI and one-click console buttons can trigger it without
 * an authenticated HTTP session. The index is in-memory per server process,
 * so on a running panel the HTTP endpoint remains the authoritative reindex;
 * this script is for CI validation and fresh starts.
 *
 * Usage:
 *   bun scripts/reindex-chatbot.ts
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { rebuildChunkIndex } from '../src/docs-chat';

const HELP = `
reindex-chatbot.ts — Reconstruye el índice de chunks del chatbot de docs.

Uso:
  bun scripts/reindex-chatbot.ts
`;

if (process.argv.includes('-h') || process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

try {
  const chunks = rebuildChunkIndex();
  console.log(`✅ Índice del chatbot de docs reconstruido: ${chunks.length} chunks.`);
} catch (err: any) {
  console.error(`❌ Error al reconstruir el índice: ${err?.message || String(err)}`);
  process.exit(1);
}
