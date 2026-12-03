/**
 * ingest.ts - Knowledge source ingestion for the brand knowledge base.
 *
 * Registers raw knowledge sources (website pages, PDF/DOCX documents, wizard
 * Q&A pairs and the company's own published posts) into the
 * `knowledge_sources` table so the extractor can later consolidate them into
 * a structured brand knowledge base.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { writeFileSync, unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  db,
  createKnowledgeSource,
  getKnowledgeSource,
  listKnowledgeSources,
  deleteKnowledgeSource,
  updateKnowledgeSource,
  type KnowledgeSource,
} from '../db';
import { fetchUrlText } from '../scraper';

/** Hard cap of pages crawled per website source. */
export const MAX_PAGES = 10;

/** Upper bound of extracted text stored per source row. */
const MAX_TEXT_LENGTH = 20000;

/**
 * isValidHttpUrl - Validate that a string is an absolute http(s) URL.
 * @param url - Candidate URL.
 * @returns True when the URL parses and uses http or https.
 */
export function isValidHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * stripDocxXml - Convert raw word/document.xml content into plain text.
 * @description Removes all XML tags, converts paragraph and break tags into
 * newlines and collapses whitespace. Pure function, dependency-free.
 * @param xml - Raw XML string extracted from a DOCX container.
 * @returns Plain text.
 */
export function stripDocxXml(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * stripPdfStreamsCrude - Fallback PDF text extraction.
 * @description Strips binary stream wrappers and PDF operators to recover a
 * rough text approximation when `pdftotext` is unavailable. The result is
 * marked as partial by the caller.
 * @param buffer - Raw PDF bytes.
 * @returns Crude plain text.
 */
function stripPdfStreamsCrude(buffer: Buffer): string {
  const raw = buffer.toString('latin1');
  const streams = raw.match(/stream\r?\n([\s\S]*?)endstream/g) || [];
  const text = streams
    .map((s) =>
      s
        .replace(/^stream\r?\n/, '')
        .replace(/endstream$/, '')
        // PDF text-showing operators: (text) Tj / [ (text) ] TJ
        .replace(/\(([^)]*)\)\s*Tj/g, '$1 ')
        .replace(/\[([^\]]*)\]\s*TJ/g, (_m, group: string) =>
          group.replace(/\(([^)]*)\)/g, '$1')
        )
        .replace(/\\(\d{3})/g, (_m, oct: string) => String.fromCharCode(parseInt(oct, 8)))
        .replace(/[<>]/g, ' ')
    )
    .join('\n');
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * runTextExtractor - Spawn a helper binary and capture its stdout.
 * @param cmd - Executable name.
 * @param args - Arguments passed to the executable.
 * @returns Captured stdout, or null when the process failed.
 */
async function runTextExtractor(cmd: string, args: string[]): Promise<string | null> {
  try {
    const proc = Bun.spawn([cmd, ...args], { stdout: 'pipe', stderr: 'pipe' });
    await proc.exited;
    if (proc.exitCode !== 0) return null;
    return await new Response(proc.stdout).text();
  } catch {
    return null;
  }
}

/**
 * extractPdfText - Extract text from a PDF buffer.
 * @description Uses `pdftotext` (poppler) when available; otherwise falls
 * back to a crude in-house stream stripper and flags the result as partial.
 * @param buffer - Raw PDF bytes.
 * @returns Extraction result with a partial flag.
 */
export async function extractPdfText(buffer: Buffer): Promise<{ text: string; partial: boolean }> {
  const tmpPath = join(tmpdir(), `kb-source-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`);
  try {
    writeFileSync(tmpPath, buffer);
    const text = await runTextExtractor('pdftotext', ['-layout', tmpPath, '-']);
    if (text && text.trim().length > 0) {
      return { text: text.trim(), partial: false };
    }
    const crude = stripPdfStreamsCrude(buffer);
    return { text: `[Extracción parcial — pdftotext no disponible]\n${crude}`, partial: true };
  } finally {
    try { unlinkSync(tmpPath); } catch {}
  }
}

/**
 * extractDocxText - Extract text from a DOCX buffer.
 * @description Unzips `word/document.xml` via the system `unzip` binary and
 * strips XML tags; dependency-free (no JSZip).
 * @param buffer - Raw DOCX bytes.
 * @returns Extracted plain text, or null on failure.
 */
export async function extractDocxText(buffer: Buffer): Promise<string | null> {
  const tmpPath = join(tmpdir(), `kb-source-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.docx`);
  try {
    writeFileSync(tmpPath, buffer);
    const xml = await runTextExtractor('unzip', ['-p', tmpPath, 'word/document.xml']);
    if (!xml) return null;
    const text = stripDocxXml(xml);
    return text.length > 0 ? text : null;
  } finally {
    try { unlinkSync(tmpPath); } catch {}
  }
}

/** decodeXmlEntities - Minimal XML entity decoding for spreadsheet text nodes. */
function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * stripXlsxSharedStrings - Parse xl/sharedStrings.xml into an array of strings.
 * @description Each `<si>` item may hold several `<t>` runs; they are
 * concatenated into one string. Pure function, dependency-free.
 * @param xml - Raw sharedStrings.xml content.
 * @returns Array of shared strings, in index order.
 */
export function stripXlsxSharedStrings(xml: string): string[] {
  const shared: string[] = [];
  const items = xml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || [];
  for (const item of items) {
    const runs = item.match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || [];
    const text = runs.map((run) => decodeXmlEntities(run.replace(/^<t\b[^>]*>/, '').replace(/<\/t>$/, ''))).join('');
    shared.push(text);
  }
  return shared;
}

/**
 * stripXlsxSheetXml - Convert a worksheet XML into plain text rows.
 * @description Reads every `<row>` and resolves each cell: shared strings by
 * index (`t="s"`), inline strings (`t="inlineStr"`) or raw `<v>` values.
 * Cells are joined with " | " and rows with newlines. Only the first sheet
 * is consumed (the lightweight knowledge ingestion path).
 * @param xml - Raw sheet XML (typically xl/worksheets/sheet1.xml).
 * @param shared - Shared strings table from stripXlsxSharedStrings.
 * @returns Plain text, one line per non-empty row.
 */
export function stripXlsxSheetXml(xml: string, shared: string[]): string {
  const lines: string[] = [];
  const rows = xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) || [];
  for (const row of rows) {
    const cells: string[] = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    for (const match of row.matchAll(cellRe)) {
      const attrs = match[1];
      const body = match[2];
      const type = (attrs.match(/\bt="([^"]*)"/) || [])[1] || '';
      let value = '';
      if (type === 'inlineStr') {
        const runs = body.match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || [];
        value = runs.map((run) => decodeXmlEntities(run.replace(/^<t\b[^>]*>/, '').replace(/<\/t>$/, ''))).join('');
      } else {
        const v = (body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1];
        if (v !== undefined) {
          value = type === 's' ? (shared[parseInt(v, 10)] ?? '') : decodeXmlEntities(v);
        }
      }
      cells.push(value);
    }
    const line = cells.join(' | ').trim();
    if (line) lines.push(line);
  }
  return lines.join('\n');
}

/**
 * extractXlsxText - Extract text from an Excel (XLSX/XLS) buffer.
 * @description Unzips `xl/sharedStrings.xml` + `xl/worksheets/sheet1.xml`
 * via the system `unzip` binary; dependency-free (no JSZip). Legacy .xls
 * binaries are not ZIP containers, so they fail here and are reported by
 * the caller as an unextractable file.
 * @param buffer - Raw spreadsheet bytes.
 * @returns Extracted plain text, or null on failure.
 */
export async function extractXlsxText(buffer: Buffer): Promise<string | null> {
  const tmpPath = join(tmpdir(), `kb-source-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.xlsx`);
  try {
    writeFileSync(tmpPath, buffer);
    const sheetXml = await runTextExtractor('unzip', ['-p', tmpPath, 'xl/worksheets/sheet1.xml']);
    if (!sheetXml) return null;
    const sharedXml = await runTextExtractor('unzip', ['-p', tmpPath, 'xl/sharedStrings.xml']);
    const shared = sharedXml ? stripXlsxSharedStrings(sharedXml) : [];
    const text = stripXlsxSheetXml(sheetXml, shared);
    return text.length > 0 ? text : null;
  } finally {
    try { unlinkSync(tmpPath); } catch {}
  }
}

/**
 * addWebsiteSource - Crawl a website and register one source per page.
 * @description Fetches the start page, discovers same-domain links and
 * crawls up to MAX_PAGES pages total. Each page becomes a
 * `knowledge_sources` row of type `website`.
 * @param url - Start URL (http/https).
 * @param companyId - Owning company (defaults to 1).
 * @returns The list of created (or errored) source records.
 * @throws {Error} When the URL is invalid.
 */
export async function addWebsiteSource(url: string, companyId = 1): Promise<KnowledgeSource[]> {
  if (!isValidHttpUrl(url)) {
    throw new Error('URL inválida: debe ser http o https');
  }
  const start = new URL(url);
  const origin = start.origin;

  // Discover same-domain links from the start page HTML.
  const links: string[] = [url];
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PanelBot/1.0)' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const html = await res.text();
      const hrefs = html.match(/href=["']([^"'#]+)["']/gi) || [];
      for (const href of hrefs) {
        const target = href.replace(/^href=["']/i, '').replace(/["']$/, '');
        if (target.startsWith('mailto:') || target.startsWith('tel:') || target.startsWith('javascript:')) continue;
        try {
          const absolute = new URL(target, url);
          if (absolute.origin !== origin) continue;
          if (links.includes(absolute.href)) continue;
          links.push(absolute.href);
          if (links.length >= MAX_PAGES) break;
        } catch {
          // Ignore unparseable hrefs.
        }
      }
    }
  } catch {
    // Start page fetch failed; fetchUrlText below will record the error row.
  }

  const results: KnowledgeSource[] = [];
  for (const pageUrl of links.slice(0, MAX_PAGES)) {
    const scraped = await fetchUrlText(pageUrl);
    if (scraped.error || !scraped.text) {
      results.push(
        createKnowledgeSource('website', pageUrl, `Error al leer: ${scraped.error || 'sin contenido'}`, 'error', companyId)
      );
    } else {
      const text = scraped.text.slice(0, MAX_TEXT_LENGTH);
      results.push(createKnowledgeSource('website', pageUrl, text, 'ready', companyId));
    }
  }
  return results;
}

/**
 * addDocumentSource - Register a PDF, DOCX or Excel document as a knowledge source.
 * @param filename - Original file name (extension selects the extractor).
 * @param buffer - Raw file bytes.
 * @param companyId - Owning company (defaults to 1).
 * @returns The created source record (status ready or error).
 * @throws {Error} When the extension is unsupported.
 */
export async function addDocumentSource(
  filename: string,
  buffer: Buffer,
  companyId = 1
): Promise<KnowledgeSource> {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') {
    const { text, partial } = await extractPdfText(buffer);
    if (!text.trim()) {
      return createKnowledgeSource('pdf', filename, 'No se pudo extraer texto del PDF', 'error', companyId);
    }
    const body = partial ? text : text.slice(0, MAX_TEXT_LENGTH);
    return createKnowledgeSource('pdf', filename, body, 'ready', companyId);
  }
  if (ext === 'docx') {
    const text = await extractDocxText(buffer);
    if (!text) {
      return createKnowledgeSource('docx', filename, 'No se pudo extraer texto del DOCX', 'error', companyId);
    }
    return createKnowledgeSource('docx', filename, text.slice(0, MAX_TEXT_LENGTH), 'ready', companyId);
  }
  if (ext === 'xlsx' || ext === 'xls') {
    const text = await extractXlsxText(buffer);
    if (!text) {
      return createKnowledgeSource('docx', filename, 'No se pudo extraer texto del Excel', 'error', companyId);
    }
    const body = text.slice(0, MAX_TEXT_LENGTH);
    // Preferred type is 'xlsx', but the knowledge_sources CHECK constraint in
    // db.ts must be widened first; on older schemas fall back to 'docx' so the
    // source still registers. TODO(db): add 'xlsx' to the type CHECK and to
    // KnowledgeSource['type'] (db.ts:19710), then drop the cast and fallback.
    try {
      return createKnowledgeSource('xlsx' as KnowledgeSource['type'], filename, body, 'ready', companyId);
    } catch {
      return createKnowledgeSource('docx', filename, body, 'ready', companyId);
    }
  }
  throw new Error(`Formato no soportado: ${ext || '(sin extensión)'}. Usá PDF, DOCX, Excel (XLSX o XLS), CSV, TXT o MD.`);
}

/**
 * addQASource - Register a wizard question/answer pair as a knowledge source.
 * @param question - Wizard question.
 * @param answer - User answer.
 * @param companyId - Owning company (defaults to 1).
 * @returns The created source record.
 */
export function addQASource(question: string, answer: string, companyId = 1): KnowledgeSource {
  const q = question.trim();
  const a = answer.trim();
  if (!q || !a) {
    throw new Error('La pregunta y la respuesta son obligatorias.');
  }
  return createKnowledgeSource('qa', q, `Pregunta: ${q}\nRespuesta: ${a}`, 'ready', companyId);
}

/**
 * addSocialSources - Import the company's own published posts as sources.
 * @description Reads up to 50 published drafts and stores each as a source
 * of type `social` so the extractor can learn the house style.
 * @param companyId - Owning company (defaults to 1).
 * @returns The list of created source records.
 */
export function addSocialSources(companyId = 1): KnowledgeSource[] {
  const rows = db.prepare(
    "SELECT id, title, content FROM drafts WHERE status = 'published' AND content IS NOT NULL AND content != '' ORDER BY updated_at DESC LIMIT 50"
  ).all() as { id: number; title: string; content: string }[];
  return rows.map((row) =>
    createKnowledgeSource('social', `draft:${row.id}:${row.title || 'sin título'}`, row.content.slice(0, MAX_TEXT_LENGTH), 'ready', companyId)
  );
}

/**
 * listSources - List all knowledge sources for a company.
 */
export function listSources(companyId = 1): KnowledgeSource[] {
  return listKnowledgeSources(companyId);
}

/**
 * getSource - Retrieve a single knowledge source by id.
 */
export function getSource(id: number): KnowledgeSource | undefined {
  return getKnowledgeSource(id);
}

/**
 * deleteSource - Remove a knowledge source by id.
 */
export function deleteSource(id: number) {
  deleteKnowledgeSource(id);
}

/**
 * reextractSource - Re-run text extraction for a pdf/docx/website source.
 * @param id - Source identifier.
 * @returns The updated source record, or undefined when not found or not re-extractable.
 */
export async function reextractSource(id: number): Promise<KnowledgeSource | undefined> {
  const source = getKnowledgeSource(id);
  if (!source) return undefined;
  if (source.type === 'pdf') return source; // Binary no longer stored; nothing to re-run.
  if (source.type === 'docx') return source;
  if (source.type === 'website' && source.uri && isValidHttpUrl(source.uri)) {
    const scraped = await fetchUrlText(source.uri);
    if (scraped.error || !scraped.text) {
      updateKnowledgeSource(id, 'error', `Error al leer: ${scraped.error || 'sin contenido'}`);
    } else {
      updateKnowledgeSource(id, 'ready', scraped.text.slice(0, MAX_TEXT_LENGTH));
    }
    return getKnowledgeSource(id);
  }
  return source;
}
