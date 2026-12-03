/**
 * generate-api-docs.ts - Build-time generator for the API reference.
 *
 * Scans panel route modules and the MCP server, then writes:
 * - docs/api/openapi.json
 * - docs/guides/API_REFERENCE.md
 *
 * Usage:
 *   bun run scripts/generate-api-docs.ts
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { generateApiDocs } from '../src/api-docs';

const baseDir = process.cwd();

async function main() {
  await generateApiDocs({ baseDir });
  // eslint-disable-next-line no-console
  console.log('[generate-api-docs] docs/api/openapi.json and docs/guides/API_REFERENCE.md updated');
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[generate-api-docs] failed:', err);
  process.exit(1);
});
