/**
 * @file chunker.ts
 * @brief Semantic chunking with overlap for the RAG pipeline.
 *
 * @description
 * Splits page text on paragraph boundaries and packs paragraphs into chunks
 * up to a max character size; consecutive chunks share an overlap tail so
 * sentences spanning a boundary stay retrievable. Pure functions, unit-testable.
 *
 * Related files:
 *   - `indexer.ts`: chunks pages at indexing time.
 */

/**
 * chunkText - Split text into paragraph-based chunks with overlap.
 * @param text - Raw page text (already stripped of HTML/markup).
 * @param maxChars - Target maximum characters per chunk (default 1200).
 * @param overlapChars - Characters repeated from the previous chunk tail (default 150).
 * @returns Non-empty list of chunks (at least one, even for a single huge paragraph).
 */
export function chunkText(text: string, maxChars = 1200, overlapChars = 150): string[] {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paragraphs.length) return [];

  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (!trimmed) return;
    chunks.push(trimmed);
    // Overlap: keep the tail of the chunk so boundary-spanning sentences survive.
    const overlap = overlapChars > 0 ? trimmed.slice(-overlapChars) : '';
    current = overlap ? `${overlap}\n\n` : '';
  };

  for (const paragraph of paragraphs) {
    if (current.trim() && current.length + paragraph.length > maxChars) {
      pushCurrent();
    }
    current += (current.trim() ? '\n\n' : '') + paragraph;
  }
  pushCurrent();

  return chunks.length ? chunks : [text.slice(0, maxChars)];
}
