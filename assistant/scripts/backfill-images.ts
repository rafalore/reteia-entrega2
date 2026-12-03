/**
 * @file backfill-images.ts
 * @brief One-shot backfill: populate assistant_pages.image_url for pages
 *        indexed before the crawler captured images.
 *
 * Fetches each indexed page, extracts its representative image (og:image
 * fallback chain, same logic as the crawler) and updates the row. Embeddings
 * are NOT touched.
 *
 * Usage: bun run scripts/backfill-images.ts
 */
import { getDb, closeDb } from '../src/db';
import { htmlImage } from '../src/crawler';
import { config } from '../src/config';

const db = getDb();
const rows = db.prepare('SELECT source FROM assistant_pages ORDER BY source').all() as { source: string }[];
let updated = 0;
let failed = 0;
let noImage = 0;

const update = db.prepare('UPDATE assistant_pages SET image_url = ? WHERE source = ?');

for (const row of rows) {
  try {
    const res = await fetch(row.source, {
      signal: AbortSignal.timeout(config.crawlTimeoutMs),
      headers: { 'User-Agent': 'comway-assistant-backfill/1.0' },
    });
    if (!res.ok) {
      failed++;
      continue;
    }
    const image = htmlImage(await res.text(), row.source);
    if (image) {
      update.run(image, row.source);
      updated++;
    } else {
      noImage++;
    }
  } catch {
    failed++;
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
}

console.log(JSON.stringify({ pages: rows.length, updated, noImage, failed }));
closeDb();
