/**
 * ingest.test.ts - Tests for knowledge source ingestion.
 *
 * Covers Q&A source registration, URL validation, DOCX XML stripping and
 * social source import from published drafts. Web crawling and binary
 * extraction are exercised indirectly (pure helpers only) so the suite
 * stays hermetic.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { db } from '../db';
import {
  isValidHttpUrl,
  stripDocxXml,
  stripXlsxSharedStrings,
  stripXlsxSheetXml,
  addDocumentSource,
  addQASource,
  addSocialSources,
  listSources,
  getSource,
  deleteSource,
  MAX_PAGES,
} from './ingest';
import { buildMinimalXlsx } from './test-fixtures';

// Isolated company ids so tests never collide with seeded data.
const QA_COMPANY = 9101;
const SOCIAL_COMPANY = 9102;
const DOC_COMPANY = 9103;

describe('knowledge ingest', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM knowledge_sources WHERE company_id IN (?, ?, ?)').run(QA_COMPANY, SOCIAL_COMPANY, DOC_COMPANY);
    db.prepare("DELETE FROM drafts WHERE title LIKE 'KB Test Draft%'").run();
  });

  afterEach(() => {
    db.prepare('DELETE FROM knowledge_sources WHERE company_id IN (?, ?, ?)').run(QA_COMPANY, SOCIAL_COMPANY, DOC_COMPANY);
    db.prepare("DELETE FROM drafts WHERE title LIKE 'KB Test Draft%'").run();
  });

  it('validates http(s) URLs only', () => {
    expect(isValidHttpUrl('https://example.com')).toBe(true);
    expect(isValidHttpUrl('http://example.com/path?q=1')).toBe(true);
    expect(isValidHttpUrl('ftp://example.com')).toBe(false);
    expect(isValidHttpUrl('example.com')).toBe(false);
    expect(isValidHttpUrl('')).toBe(false);
    expect(isValidHttpUrl('javascript:alert(1)')).toBe(false);
  });

  it('caps crawling at MAX_PAGES', () => {
    expect(MAX_PAGES).toBe(10);
  });

  it('strips DOCX XML into plain text', () => {
    const xml = `<?xml version="1.0"?><w:document><w:p><w:r><w:t>Hola</w:t></w:r></w:p><w:p><w:r><w:t>mundo &amp; marca</w:t></w:r></w:p></w:document>`;
    const text = stripDocxXml(xml);
    expect(text).toContain('Hola');
    expect(text).toContain('mundo & marca');
    expect(text).not.toContain('<w:');
  });

  it('strips paragraph breaks into newlines', () => {
    const xml = '<w:p><w:t>Primera</w:t></w:p><w:p><w:t>Segunda</w:t></w:p>';
    const text = stripDocxXml(xml);
    expect(text.split('\n').map((l) => l.trim())).toEqual(['Primera', 'Segunda']);
  });

  it('registers a Q&A source with question and answer', () => {
    const source = addQASource('¿Quién es tu audiencia?', 'PyMEs industriales de Argentina', QA_COMPANY);
    expect(source.type).toBe('qa');
    expect(source.status).toBe('ready');
    expect(source.uri).toBe('¿Quién es tu audiencia?');
    expect(source.extracted_text).toContain('PyMEs industriales de Argentina');
    expect(getSource(source.id)?.id).toBe(source.id);
  });

  it('rejects empty Q&A pairs', () => {
    expect(() => addQASource('', 'respuesta', QA_COMPANY)).toThrow();
    expect(() => addQASource('pregunta', '  ', QA_COMPANY)).toThrow();
  });

  it('lists and deletes sources per company', () => {
    addQASource('P1', 'R1', QA_COMPANY);
    addQASource('P2', 'R2', QA_COMPANY);
    const sources = listSources(QA_COMPANY);
    expect(sources.length).toBe(2);
    deleteSource(sources[0].id);
    expect(listSources(QA_COMPANY).length).toBe(1);
    expect(listSources(SOCIAL_COMPANY).length).toBe(0);
  });

  it('imports published drafts as social sources', () => {
    db.prepare(`
      INSERT INTO drafts (title, content, content_type, tone, category, country, status, keywords)
      VALUES ('KB Test Draft 1', 'Contenido publicado uno', 'post', 'profesional', '', 'ar', 'published', '')
    `).run();
    db.prepare(`
      INSERT INTO drafts (title, content, content_type, tone, category, country, status, keywords)
      VALUES ('KB Test Draft 2', 'Contenido publicado dos', 'post', 'profesional', '', 'ar', 'published', '')
    `).run();
    db.prepare(`
      INSERT INTO drafts (title, content, content_type, tone, category, country, status, keywords)
      VALUES ('KB Test Draft Pending', 'Borrador no publicado', 'post', 'profesional', '', 'ar', 'pending', '')
    `).run();
    const sources = addSocialSources(SOCIAL_COMPANY);
    expect(sources.length).toBe(2);
    expect(sources.every((s) => s.type === 'social' && s.status === 'ready')).toBe(true);
    expect(sources.map((s) => s.extracted_text).sort()).toEqual(['Contenido publicado dos', 'Contenido publicado uno']);
  });

  it('parses shared strings into index order', () => {
    const xml = `<sst><si><t>Hola</t></si><si><t>mundo &amp; marca</t></si><si><r><t>run</t></r><r><t>dos</t></r></si></sst>`;
    expect(stripXlsxSharedStrings(xml)).toEqual(['Hola', 'mundo & marca', 'rundos']);
  });

  it('resolves shared strings, inline strings and raw values per row', () => {
    const shared = ['Nombre', 'Email'];
    const xml = `<sheetData>` +
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>` +
      `<row r="2"><c r="A2" t="inlineStr"><is><t>Comway SRL</t></is></c><c r="B2"><v>42</v></c></row>` +
      `<row r="3"><c r="A3"/><c r="B3"/></row>` +
      `</sheetData>`;
    const text = stripXlsxSheetXml(xml, shared);
    expect(text.split('\n')).toEqual(['Nombre | Email', 'Comway SRL | 42']);
  });

  it('registers an XLSX document extracting rows from sheet1', async () => {
    const xlsx = buildMinimalXlsx([
      ['Servicio', 'Descripción'],
      ['Internet dedicado', 'Conectividad simétrica'],
      ['Datacenter', 'Colocation & hosting'],
    ]);
    const source = await addDocumentSource('servicios.xlsx', xlsx, DOC_COMPANY);
    // Type is 'xlsx' once the db CHECK is widened; 'docx' on older schemas.
    expect(['xlsx', 'docx']).toContain(source.type);
    expect(source.status).toBe('ready');
    expect(source.uri).toBe('servicios.xlsx');
    expect(source.extracted_text).toContain('Servicio | Descripción');
    expect(source.extracted_text).toContain('Internet dedicado | Conectividad simétrica');
    expect(source.extracted_text).toContain('Datacenter | Colocation & hosting');
  });

  it('registers an error source when the XLS content cannot be extracted', async () => {
    const source = await addDocumentSource('roto.xlsx', Buffer.from('no es un zip'), DOC_COMPANY);
    expect(source.status).toBe('error');
    expect(source.extracted_text).toContain('No se pudo extraer texto del Excel');
  });

  it('rejects unsupported document extensions with the supported list', async () => {
    await expect(addDocumentSource('guia.pptx', Buffer.from('x'), DOC_COMPANY))
      .rejects.toThrow(/Usá PDF, DOCX, Excel/);
  });
});
