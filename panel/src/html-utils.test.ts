/**
 * html-utils.test.ts - Unit tests for HTML/Markdown conversion and sanitization utilities.
 *
 * Verifies sanitizeHtml, htmlToPlainText, markdownToHtml, renderDraftBody, and
 * plainTextToHtml used by the rich-text editor and content pipeline.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect } from 'bun:test';
import {
  sanitizeHtml,
  htmlToPlainText,
  markdownToHtml,
  renderDraftBody,
  plainTextToHtml,
} from './html-utils';

/**
 * html-utils - Unit tests for HTML/Markdown utility functions.
 *
 * Groups tests for sanitization, plain-text extraction, markdown rendering,
 * draft body rendering, and plain-text wrapping.
 */
describe('html-utils', () => {
  /**
   * sanitizeHtml - Validates allow-list based HTML sanitization.
   *
   * Ensures safe tags and styles pass through while scripts, event handlers,
   * dangerous URLs, iframes and unknown tags are removed.
   */
  describe('sanitizeHtml', () => {
    it('permite etiquetas básicas de formato', () => {
      const input = '<p>Hola <strong>mundo</strong></p><ul><li>uno</li></ul>';
      expect(sanitizeHtml(input)).toBe(input);
    });

    it('elimina scripts y event handlers', () => {
      const input = '<p onclick="alert(1)" onload="evil()">texto</p><script>alert("x")</script>';
      expect(sanitizeHtml(input)).toBe('<p>texto</p>');
    });

    it('rech hrefs peligrosos', () => {
      const input = '<a href="javascript:alert(1)">click</a><a href="https://ok.com">ok</a>';
      expect(sanitizeHtml(input)).toBe('<a>click</a><a href="https://ok.com">ok</a>');
    });

    it('permite estilos limitados', () => {
      const input = '<p style="color: red; font-size: 18px; text-align: center; background: url(x)">x</p>';
      expect(sanitizeHtml(input)).toBe('<p style="color: red; font-size: 18px; text-align: center">x</p>');
    });

    it('elimina iframes y tags desconocidas', () => {
      const input = '<iframe src="evil"></iframe><p>ok</p>';
      expect(sanitizeHtml(input)).toBe('<p>ok</p>');
    });

    it('mantiene links con target _blank', () => {
      const input = '<a href="https://comway.com" target="_blank">link</a>';
      expect(sanitizeHtml(input)).toBe(input);
    });
  });

  /**
   * htmlToPlainText - Validates extraction of plain text from HTML.
   *
   * Checks paragraph merging, list/heading newlines, and HTML entity decoding.
   */
  describe('htmlToPlainText', () => {
    it('extrae texto plano de HTML', () => {
      const input = '<p>Hola <strong>mundo</strong></p><p>Otro párrafo</p>';
      expect(htmlToPlainText(input)).toBe('Hola mundo\nOtro párrafo');
    });

    it('preserva saltos de línea de listas y títulos', () => {
      const input = '<h1>Título</h1><ul><li>uno</li><li>dos</li></ul>';
      expect(htmlToPlainText(input)).toBe('Título\nuno\ndos');
    });

    it('decodifica entidades HTML', () => {
      expect(htmlToPlainText('<p>Foo &amp; Bar&nbsp;Baz</p>')).toBe('Foo & Bar Baz');
    });
  });

  /**
   * markdownToHtml - Validates Markdown-to-HTML conversion.
   *
   * Verifies headings, bold and italic rendering.
   */
  describe('markdownToHtml', () => {
    it('convierte markdown básico a HTML', () => {
      const md = '# Título\n\n**negrita** y *cursiva*';
      expect(markdownToHtml(md)).toContain('<h1>Título</h1>');
      expect(markdownToHtml(md)).toContain('<strong>negrita</strong>');
      expect(markdownToHtml(md)).toContain('<em>cursiva</em>');
    });
  });

  /**
   * renderDraftBody - Validates draft body rendering precedence.
   *
   * Prefers sanitized content_html and falls back to markdown conversion
   * when no HTML is present.
   */
  describe('renderDraftBody', () => {
    it('prefiere content_html sanitizado', () => {
      const draft = { content: '# Título', content_html: '<p>HTML <script>x</script></p>' };
      expect(renderDraftBody(draft)).toBe('<p>HTML </p>');
    });

    it('usa markdown cuando content_html está vacío', () => {
      const draft = { content: '# Título', content_html: '' };
      expect(renderDraftBody(draft)).toContain('<h1>Título</h1>');
    });
  });

  /**
   * plainTextToHtml - Validates plain-text-to-HTML wrapping.
   *
   * Checks paragraph and line-break handling plus the empty-editor placeholder.
   */
  describe('plainTextToHtml', () => {
    it('envuelve párrafos y respeta saltos simples', () => {
      const text = 'Línea 1\nLínea 2\n\nOtro párrafo';
      const html = plainTextToHtml(text);
      expect(html).toBe('<p>Línea 1<br>Línea 2</p><p>Otro párrafo</p>');
    });

    it('devuelve editor vacío para texto vacío', () => {
      expect(plainTextToHtml('')).toBe('<p><br></p>');
    });
  });
});
