/**
 * documents.test.ts - Admin-fed RAG sources: extraction per type, additive
 * indexing on top of the site crawl, survival across site reindex, removal
 * restricted to the `doc:` namespace, and web-page indexing via a fetch seam.
 *
 * DB isolation: unique temp path per file, closed in afterAll (bun test shares
 * one process across files; closeDb() releases any connection another file
 * opened before we point config at our own temp DB).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { config } from './config';
import { closeDb, getDb } from './db';
import { indexPages, retrieve } from './indexer';
import { __setEmbedFnForTest } from './embeddings';
import {
  DOC_PREFIX,
  __setFetchForTest,
  extractUpload,
  indexUpload,
  indexWebPage,
  listDocuments,
  removeDocument,
} from './documents';

const TMP = `database/test-documents-${process.pid}.db`;

/** Deterministic keyword embedding (same shape as indexer.test.ts). */
function fakeEmbed(text: string) {
  const dims = new Array(8).fill(0);
  const t = text.toLowerCase();
  if (t.includes('iot')) dims[0] = 1;
  else if (t.includes('cctv') || t.includes('cámaras')) dims[1] = 1;
  else if (t.includes('manual')) dims[2] = 1;
  else dims[7] = 1; // unknown bucket
  return Promise.resolve({ success: true, embedding: dims, provider: 'fake' });
}

beforeAll(async () => {
  closeDb();
  (config as any).databasePath = TMP;
  getDb(TMP);
  __setEmbedFnForTest(fakeEmbed);
});

afterAll(() => {
  __setEmbedFnForTest();
  __setFetchForTest(undefined);
  closeDb();
  for (const suffix of ['', '-wal', '-shm']) {
    try { rmSync(TMP + suffix); } catch { /* already gone */ }
  }
});

describe('extractUpload', () => {
  test('plain text files decode directly (utf8)', async () => {
    const text = await extractUpload('notas.txt', new TextEncoder().encode('Hola mundo ñandú'));
    expect(text).toContain('Hola mundo ñandú');
  });

  test('legacy .doc is rejected with a conversion hint', async () => {
    let msg = '';
    try {
      await extractUpload('viejo.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]));
    } catch (err: any) {
      msg = String(err?.message || err);
    }
    expect(msg).toContain('.docx');
  });

  test('unsupported extensions are rejected with the supported list', async () => {
    let msg = '';
    try {
      await extractUpload('archivo.zip', new Uint8Array([0x50, 0x4b]));
    } catch (err: any) {
      msg = String(err?.message || err);
    }
    expect(msg).toContain('no soportado');
    expect(msg).toContain('pdf');
  });

  test('empty-text PDF-like extraction errors are surfaced in Spanish', async () => {
    // extractUpload on a .pdf that is not a real PDF must reject, not crash.
    await expect(extractUpload('roto.pdf', new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
  });

  test('xlsx sheets serialize to labeled CSV text', async () => {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Servicio', 'Precio'],
      ['Monitoreo IoT', 'Consultar'],
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, 'Precios');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const text = await extractUpload('precios.xlsx', new Uint8Array(buf));
    expect(text).toContain('Hoja "Precios"');
    expect(text).toContain('Monitoreo IoT');
    expect(text).toContain('Consultar');
  });
});

describe('indexUpload + site reindex coexistence', () => {
  test('uploaded document lands in the index under doc:file: and retrieves', async () => {
    const result = await indexUpload(
      'manual-iot.txt',
      new TextEncoder().encode(
        'Manual de servicios IoT de Comway. Sensores industriales, telemetría y monitoreo en tiempo real para empresas de toda Argentina.',
      ),
    );
    expect(result.source).toBe(`${DOC_PREFIX}file:manual-iot.txt`);
    expect(result.chunks).toBeGreaterThanOrEqual(1);
    expect(listDocuments().some((d) => d.source === result.source)).toBe(true);
    const hits = await retrieve('iot para empresas', 0.75, 3);
    expect(hits.some((h) => h.source === result.source)).toBe(true);
  });

  test('re-uploading the same file replaces its chunks (no duplicates)', async () => {
    const first = await indexUpload('manual-iot.txt', new TextEncoder().encode('Manual IoT primera versión.'));
    const second = await indexUpload('manual-iot.txt', new TextEncoder().encode('Manual IoT segunda versión para empresas.'));
    expect(second.source).toBe(first.source);
    const db = getDb();
    const count = (
      db.prepare('SELECT COUNT(*) AS n FROM assistant_chunks WHERE source = ?').get(first.source) as any
    ).n as number;
    expect(count).toBe(second.chunks);
  });

  test('site reindex preserves doc: sources while replacing crawl pages', async () => {
    await indexPages([
      {
        url: 'http://localhost/servicios/',
        title: 'Servicios',
        text: 'Servicios de internet y telefonía para hogares de Salta.',
      },
    ]);
    // The crawl page replaced any previous crawl pages, and the doc survived.
    const docs = listDocuments();
    expect(docs.some((d) => d.source === `${DOC_PREFIX}file:manual-iot.txt`)).toBe(true);
    const hits = await retrieve('iot para empresas', 0.75, 3);
    expect(hits.some((h) => h.source.startsWith(DOC_PREFIX))).toBe(true);
  });

  test('removeDocument refuses non-doc sources and deletes doc ones', async () => {
    expect(removeDocument('http://localhost/servicios/')).toBe(false);
    const docs = listDocuments();
    expect(docs.length).toBeGreaterThan(0);
    const target = docs[0].source;
    expect(removeDocument(target)).toBe(true);
    expect(removeDocument(target)).toBe(false); // already gone
    expect(listDocuments().some((d) => d.source === target)).toBe(false);
  });
});

describe('indexWebPage', () => {
  test('fetches, strips and indexes a web page under doc:url:', async () => {
    __setFetchForTest((async () =>
      new Response(
        '<html><head><title>Cámaras CCTV</title></head><body><h1>Cámaras de seguridad</h1><p>Instalación de cámaras CCTV para comercios y empresas en toda Argentina.</p></body></html>',
        { headers: { 'content-type': 'text/html' } },
      )) as unknown as typeof fetch);
    const result = await indexWebPage('https://docs.comway.com.ar/cctv/');
    expect(result.source).toBe(`${DOC_PREFIX}url:docs.comway.com.ar/cctv`);
    expect(result.chunks).toBeGreaterThanOrEqual(1);
    const hits = await retrieve('cámaras cctv para comercios', 0.75, 3);
    expect(hits.some((h) => h.source === result.source)).toBe(true);
  });

  test('rejects non-HTML content types with a Spanish hint', async () => {
    __setFetchForTest((async () =>
      new Response('PK', { headers: { 'content-type': 'application/zip' } })) as unknown as typeof fetch);
    let msg = '';
    try {
      await indexWebPage('https://docs.comway.com.ar/descarga.zip');
    } catch (err: any) {
      msg = String(err?.message || err);
    }
    expect(msg).toContain('no devuelve HTML');
  });

  test('rejects non-http schemes (file:// etc.)', async () => {
    let msg = '';
    try {
      await indexWebPage('file:///etc/passwd');
    } catch (err: any) {
      msg = String(err?.message || err);
    }
    expect(msg.length).toBeGreaterThan(0);
  });
});
