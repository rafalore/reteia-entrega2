/**
 * @file documents.ts
 * @brief Admin-fed RAG sources: uploads (PDF/Word/Excel/txt/markdown/images)
 *        and arbitrary web pages, indexed additively on top of the site crawl.
 *
 * @description
 * The site crawl (indexer.ts `runIndexing`) periodically REBUILDS the whole
 * index. Sources fed from the admin must survive that rebuild, so they live
 * under a `doc:` source namespace that `indexPages()` never deletes. Each
 * document is extracted to plain text, chunked with the same chunker, and
 * embedded with the same provider — retrieval needs zero changes.
 *
 * Extraction per type:
 *   - .txt/.md/.markdown/.csv/.log → decoded as text (utf8, latin1 fallback)
 *   - .pdf  → unpdf (pure-JS pdf.js bindings)
 *   - .docx → mammoth (raw text). Legacy .doc is rejected with a hint.
 *   - .xlsx/.xls → SheetJS, every sheet serialized to CSV rows
 *   - .png/.jpg/.jpeg/.webp/.gif → Ollama vision caption (comway-vision via
 *     the local router), the caption becomes the chunkable text
 *   - web URL → fetched HTML, stripped with the crawler's htmlToText
 *
 * Related files:
 *   - `admin-ui.ts`: RAG tab "Fuentes adicionales" card (upload/add/delete).
 *   - `indexer.ts`: `indexPages()` preserves `doc:` sources; `indexDocument()`
 *     reuses the same chunk+embed+store pipeline.
 */

import { createHash } from 'node:crypto';
import { extractText as extractPdfText } from 'unpdf';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { getDb } from './db';
import { config } from './config';
import { chunkText } from './chunker';
import { embedText } from './embeddings';
import { scanRagChunk } from './guard';
import { scanRagChunkSemantic } from './semantic-guard';
import { logSecurityEvent } from './security-log';
import { htmlToText, htmlTitle } from './crawler';
import { withIndexLock } from './indexer';
import { EgressError, fetchGuarded, __setEgressForTest } from './egress';

/** Source prefix marking admin-fed documents (never wiped by site reindex). */
export const DOC_PREFIX = 'doc:';

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Test seam: swap the fetch used by indexWebPage (tests only). The injected
 * fetch replaces the whole network layer, so the egress guard is pointed at a
 * fixed public DNS answer to stay hermetic.
 */
export function __setFetchForTest(fn?: FetchImpl): void {
  __setEgressForTest(
    fn
      ? {
          fetchFn: fn as typeof fetch,
          lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
        }
      : undefined,
  );
}

const TEXT_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'csv', 'log']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

export interface ExtractedDocument {
  text: string;
  /** 'file:<name>' | 'url:<url>' — becomes the doc id in the index. */
  source: string;
  title: string;
}

function extensionOf(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx < 0 ? '' : name.slice(idx + 1).toLowerCase();
}

function decodeTextBuffer(buf: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('latin1').decode(buf); // legacy Windows exports
  }
}

/** Caption an image with the configured Ollama vision model. */
async function captionImage(buf: Uint8Array, filename: string): Promise<string> {
  if (!config.visionModel) {
    throw new Error('Imágenes: no hay modelo de visión configurado (ASSISTANT_VISION_MODEL).');
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.visionApiKey) headers['Authorization'] = `Bearer ${config.visionApiKey}`;
  const response = await fetch(`${config.visionEndpoint}/api/generate`, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({
      model: config.visionModel,
      stream: false,
      prompt:
        'Describí esta imagen en español de forma precisa y completa para indexarla como conocimiento de un sitio web de tecnología (Comway: redes, fibra óptica, cámaras, IoT). ' +
        'Incluí todo texto legible en la imagen (OCR), los elementos visibles y el contexto. Sé factual, no inventes.',
      images: [Buffer.from(buf).toString('base64')],
    }),
  });
  if (!response.ok) {
    throw new Error(`Visión HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
  const data: any = await response.json();
  const caption = (data.response || '').trim();
  if (!caption) throw new Error('El modelo de visión devolvió una descripción vacía.');
  return `Imagen "${filename}": ${caption}`;
}

/** Fetch an arbitrary web page and strip it to readable text. */
async function fetchWebPage(url: string): Promise<{ text: string; title: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('URL inválida.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Solo URLs http/https.');
  }
  // CW-162: the admin can point this at any URL — block SSRF destinations
  // (loopback / private / link-local / metadata addresses) and follow
  // redirects only after re-validating each hop (fetchGuarded).
  let response: Response;
  try {
    response = await fetchGuarded(parsed.toString(), {
      signal: AbortSignal.timeout(config.crawlTimeoutMs),
      headers: { 'User-Agent': 'comway-assistant-indexer/1.0' },
    });
  } catch (err) {
    // EgressError messages are already generic, client-safe Spanish (422/400
    // semantics via .status) — never a 5xx or a stack trace.
    if (err instanceof EgressError) throw new Error(err.message);
    throw err;
  }
  if (!response.ok) throw new Error(`HTTP ${response.status} al bajar la página.`);
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('html') && !contentType.includes('text/plain')) {
    throw new Error(`La URL no devuelve HTML (content-type: ${contentType || 'desconocido'}). Bajala como archivo.`);
  }
  const html = await response.text();
  const text = htmlToText(html);
  if (!text) throw new Error('La página no tenía texto legible.');
  return { text: text.slice(0, 100_000), title: htmlTitle(html) || parsed.hostname };
}

/**
 * extractUpload - Turn an uploaded file into plain text, by extension.
 * Throws with a user-facing (admin) Spanish message on unsupported types.
 */
export async function extractUpload(filename: string, data: Uint8Array): Promise<string> {
  const ext = extensionOf(filename);
  if (TEXT_EXTENSIONS.has(ext)) return decodeTextBuffer(data);
  if (ext === 'pdf') {
    const { text } = await extractPdfText(new Blob([data as unknown as BlobPart]));
    const clean = (text || '').trim();
    if (!clean) throw new Error('El PDF no tenía texto extraíble (¿es un escaneo de imágenes? Subilo como imagen).');
    return clean.slice(0, 200_000);
  }
  if (ext === 'docx') {
    const result = await mammoth.extractRawText({ buffer: Buffer.from(data) });
    const clean = (result.value || '').trim();
    if (!clean) throw new Error('El .docx no tenía texto extraíble.');
    return clean.slice(0, 200_000);
  }
  if (ext === 'doc') {
    throw new Error('El formato .doc viejo no es soportado: guardalo como .docx (Word → Guardar como) y subilo de nuevo.');
  }
  if (ext === 'xlsx' || ext === 'xls') {
    const wb = XLSX.read(Buffer.from(data), { type: 'buffer' });
    const parts: string[] = [];
    for (const sheetName of wb.SheetNames) {
      const csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheetName]).trim();
      if (csv) parts.push(`Hoja "${sheetName}":\n${csv}`);
    }
    if (!parts.length) throw new Error('El Excel no tenía hojas con datos.');
    return parts.join('\n\n').slice(0, 200_000);
  }
  if (IMAGE_EXTENSIONS.has(ext)) {
    return (await captionImage(data, filename)).slice(0, 20_000);
  }
  throw new Error(`Tipo de archivo no soportado (.${ext || 'sin extensión'}). Soportados: pdf, docx, xlsx, xls, txt, md, csv, png, jpg, webp.`);
}

/** Add (or replace) one `doc:` source in the index: chunk + embed + store. */
export async function indexDocument(doc: ExtractedDocument, trustTier: 'low' | 'high' = 'low'): Promise<{ chunks: number }> {
  const probe = await embedText('probe de disponibilidad del proveedor de embeddings');
  if (probe.degraded || !probe.success) {
    throw new Error(`Embedding provider degradado (probe: ${probe.provider}); documento NO indexado`);
  }
  const chunks = chunkText(doc.text);
  if (!chunks.length) throw new Error('El documento quedó vacío tras la extracción.');

  const pending: { index: number; content: string; embedding: number[] }[] = [];
  for (const [index, content] of chunks.entries()) {
    // CW-153: quarantine poisoned chunks at ingestion (same rule as the site
    // crawl in indexer.ts) — an uploaded document must not be able to smuggle
    // injection content into the retrieval index.
    if (scanRagChunk(content)) {
      void logSecurityEvent({
        type: 'rag_poisoning_blocked',
        snippet: `${doc.source}#${index}`,
      });
      await new Promise((resolve) => setTimeout(resolve, 150)); // same pacing as the site crawl
      continue;
    }
    // CW-160: semantic layers (PromptGuard / Llama-Guard) on top of the
    // regex scan — no-op when no GUARD_* layer is configured.
    if (await scanRagChunkSemantic(content)) {
      void logSecurityEvent({
        type: 'rag_poisoning_blocked',
        snippet: `${doc.source}#${index} (semantic)`,
      });
      await new Promise((resolve) => setTimeout(resolve, 150)); // same pacing as the site crawl
      continue;
    }
    const embed = await embedText(content);
    if (!embed.success || embed.degraded) {
      throw new Error(`Embedding falló en chunk ${index} (${embed.provider}); documento NO indexado`);
    }
    pending.push({ index, content, embedding: embed.embedding });
    await new Promise((resolve) => setTimeout(resolve, 150)); // same pacing as the site crawl
  }
  if (!pending.length) throw new Error('El documento quedó vacío tras la extracción (todos los chunks fueron rechazados por seguridad).');

  const db = getDb();
  await withIndexLock(async () => {
    db.transaction(() => {
      db.prepare('DELETE FROM assistant_chunks WHERE source = ?').run(doc.source);
      db.prepare('DELETE FROM assistant_pages WHERE source = ?').run(doc.source);
      db.prepare('INSERT INTO assistant_pages (source, title, content, image_url, origin, content_hash) VALUES (?, ?, ?, ?, ?, ?)').run(
        doc.source,
        doc.title,
        doc.text.slice(0, 50_000),
        '',
        'doc',
        createHash('sha256').update(doc.text.slice(0, 50_000)).digest('hex'),
      );
      // CW-163: record the provenance trust tier. Web-fed content (doc:url:)
      // stays 'low' like the site crawl; admin-uploaded files (doc:file:)
      // are 'high' trust.
      const insertChunk = db.prepare('INSERT INTO assistant_chunks (source, chunk_index, content, embedding, trust_tier) VALUES (?, ?, ?, ?, ?)');
      for (const row of pending) insertChunk.run(doc.source, row.index, row.content, JSON.stringify(row.embedding), trustTier);
    })();
  });
  return { chunks: pending.length };
}

/** Remove a `doc:` source from the index. Returns false when not found. */
export function removeDocument(source: string): boolean {
  if (!source.startsWith(DOC_PREFIX)) return false;
  const db = getDb();
  const before = (db.prepare('SELECT COUNT(*) AS n FROM assistant_pages WHERE source = ?').get(source) as any).n as number;
  if (!before) return false;
  db.transaction(() => {
    db.prepare('DELETE FROM assistant_chunks WHERE source = ?').run(source);
    db.prepare('DELETE FROM assistant_pages WHERE source = ?').run(source);
  })();
  return true;
}

/** Admin-fed documents currently in the index (site pages excluded). */
export function listDocuments(): { source: string; title: string; chunks: number; updated_at: string }[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT p.source, p.title, p.updated_at, COUNT(c.id) AS chunks
       FROM assistant_pages p LEFT JOIN assistant_chunks c ON c.source = p.source
       WHERE p.source LIKE '${DOC_PREFIX}%'
       GROUP BY p.source ORDER BY p.updated_at DESC`,
    )
    .all() as any[];
}

/** Index a web page by URL (admin-fed source). */
export async function indexWebPage(url: string): Promise<{ source: string; title: string; chunks: number }> {
  const { text, title } = await fetchWebPage(url);
  const parsed = new URL(url);
  const source = `${DOC_PREFIX}url:${parsed.hostname}${parsed.pathname}`.replace(/\/+$/, '');
  const result = await indexDocument({ source, title, text });
  return { source, title, chunks: result.chunks };
}

/** Index an uploaded file (admin-fed source, high trust: it never transits the web). */
export async function indexUpload(filename: string, data: Uint8Array): Promise<{ source: string; title: string; chunks: number }> {
  const text = await extractUpload(filename, data);
  const safeName = filename.replace(/[^\w.-]+/g, '_').slice(-80);
  const source = `${DOC_PREFIX}file:${safeName}`;
  const result = await indexDocument({ source, title: filename, text }, 'high');
  return { source, title: filename, chunks: result.chunks };
}
