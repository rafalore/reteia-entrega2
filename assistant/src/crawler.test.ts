/**
 * crawler.test.ts - Locale hygiene of the site crawl (single-Spanish RAG).
 *
 * Covers:
 *  - canonicalizeSitePath drops /en/, /pt/, /zh/ locale copies and maps the
 *    /ar/ alias onto the root page.
 *  - extractLinks applies that canonicalization on the site crawl (no
 *    allowedOrigin) but leaves external-source crawls untouched.
 */
import { describe, expect, test } from 'bun:test';
import { canonicalizeSitePath, extractLinks } from './crawler';

describe('canonicalizeSitePath', () => {
  test('drops locale copies', () => {
    expect(canonicalizeSitePath('/en/')).toBeNull();
    expect(canonicalizeSitePath('/en/services/')).toBeNull();
    expect(canonicalizeSitePath('/pt')).toBeNull();
    expect(canonicalizeSitePath('/zh/')).toBeNull();
  });

  test('maps the /ar/ alias onto root', () => {
    expect(canonicalizeSitePath('/ar/')).toBe('/');
    expect(canonicalizeSitePath('/ar')).toBe('/');
  });

  test('keeps regular paths (incl. /py/) as-is', () => {
    expect(canonicalizeSitePath('/')).toBe('/');
    expect(canonicalizeSitePath('/servicios/empresas')).toBe('/servicios/empresas');
    expect(canonicalizeSitePath('/py/')).toBe('/py/');
  });
});

describe('extractLinks locale handling', () => {
  const html = [
    '<a href="/en/services/">EN</a>',
    '<a href="/pt">PT</a>',
    '<a href="/zh/">ZH</a>',
    '<a href="/ar/">AR alias</a>',
    '<a href="/servicios/empresas">ES</a>',
    '<a href="/py/">PY</a>',
  ].join('');

  test('site crawl skips locales and canonicalizes /ar/ to root', () => {
    const links = extractLinks(html, 'https://www.comway.com.ar/', ['/', '/py/', '/servicios']);
    expect(links).not.toContain('https://www.comway.com.ar/en/services/');
    expect(links).not.toContain('https://www.comway.com.ar/pt');
    expect(links).not.toContain('https://www.comway.com.ar/zh/');
    expect(links).toContain('https://www.comway.com.ar/');
    expect(links).not.toContain('https://www.comway.com.ar/ar/');
    expect(links).toContain('https://www.comway.com.ar/servicios/empresas');
    expect(links).toContain('https://www.comway.com.ar/py/');
  });

  test('external source crawl keeps its own locale-like paths', () => {
    const extHtml = '<a href="/en/products">EN</a><a href="/products">root</a>';
    const links = extractLinks(extHtml, 'https://blog.ejemplo.com/', ['/'], 'https://blog.ejemplo.com');
    expect(links).toContain('https://blog.ejemplo.com/en/products');
    expect(links).toContain('https://blog.ejemplo.com/products');
  });
});
