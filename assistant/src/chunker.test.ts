/**
 * chunker.test.ts - Paragraph-based chunking with overlap.
 */
import { describe, expect, test } from 'bun:test';
import { chunkText } from './chunker';

describe('chunkText', () => {
  test('short text stays a single chunk', () => {
    expect(chunkText('Hola mundo.')).toEqual(['Hola mundo.']);
  });

  test('splits long text into multiple chunks', () => {
    const para = 'a'.repeat(500);
    const text = Array(6).fill(para).join('\n\n');
    const chunks = chunkText(text, 1200, 150);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1200);
  });

  test('chunks carry overlap with the previous tail', () => {
    const para = 'b'.repeat(400);
    const text = Array(8).fill(para).join('\n\n');
    const chunks = chunkText(text, 1000, 200);
    expect(chunks.length).toBeGreaterThan(1);
    // The tail of chunk N must reappear at the head region of chunk N+1.
    for (let i = 1; i < chunks.length; i++) {
      const tail = chunks[i - 1].slice(-100);
      expect(chunks[i].includes(tail)).toBe(true);
    }
  });

  test('empty input yields no chunks', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n\n ')).toEqual([]);
  });
});
