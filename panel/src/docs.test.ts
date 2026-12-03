/**
 * docs.test.ts - Unit tests for the documentation engine.
 *
 * Covers front-matter parsing (with and without a front-matter block),
 * search ranking (title matches outrank body-only matches), mermaid code
 * block rendering, and the public link-rewrite helper used by /docs.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect } from 'bun:test';
import { parseFrontMatter, renderDoc, searchDocs, rewritePublicDocLinks, docLang, localizedDocPath, localizedDocSibling } from './docs';
import { markdownToHtml } from './markdown';
import { app } from './index';

describe('parseFrontMatter', () => {
  it('parses all supported fields', () => {
    const src = [
      '---',
      'title: Guía de prueba',
      'description: Una descripción corta',
      'audience: user',
      'tags:',
      '  - 2fa',
      '  - seguridad',
      'last_verified: 2026-09-01',
      'status: verified',
      '---',
      '',
      '# Contenido',
      '',
      'Texto del documento.',
    ].join('\n');
    const { frontMatter, body } = parseFrontMatter(src);
    expect(frontMatter.title).toBe('Guía de prueba');
    expect(frontMatter.description).toBe('Una descripción corta');
    expect(frontMatter.audience).toBe('user');
    expect(frontMatter.tags).toEqual(['2fa', 'seguridad']);
    expect(frontMatter.last_verified).toBe('2026-09-01');
    expect(frontMatter.status).toBe('verified');
    expect(body.trimStart().startsWith('# Contenido')).toBe(true);
  });

  it('parses inline list syntax and quoted scalars', () => {
    const src = ['---', 'title: "Título entre comillas"', 'tags: [uno, dos]', '---', '# H1'].join('\n');
    const { frontMatter } = parseFrontMatter(src);
    expect(frontMatter.title).toBe('Título entre comillas');
    expect(frontMatter.tags).toEqual(['uno', 'dos']);
  });

  it('returns empty front-matter when the block is absent', () => {
    const src = '# Sin front matter\n\nSolo contenido.';
    const { frontMatter, body } = parseFrontMatter(src);
    expect(frontMatter).toEqual({});
    expect(body).toBe(src);
  });
});

describe('renderDoc', () => {
  it('uses the front-matter title when present (post-Fase 1 all docs carry front-matter)', () => {
    const doc = renderDoc('guides/TROUBLESHOOTING.md');
    expect(doc).not.toBeNull();
    expect(doc!.frontMatter.title).toBeDefined();
    expect(doc!.title).toBe(doc!.frontMatter.title!);
    expect(doc!.title.length).toBeGreaterThan(0);
    expect(Array.isArray(doc!.toc)).toBe(true);
  });

  it('extracts h2/h3 headings into the toc with unique ids applied to the html', () => {
    const doc = renderDoc('guides/LOGIN_AND_2FA.md');
    expect(doc).not.toBeNull();
    expect(doc!.toc.length).toBeGreaterThan(0);
    const first = doc!.toc[0];
    expect(first.level).toBeGreaterThanOrEqual(2);
    expect(doc!.html).toContain(`<h${first.level} id="${first.id}">`);
  });
});

describe('searchDocs ranking', () => {
  it('ranks a title match before a body-only match', () => {
    const results = searchDocs('2FA');
    expect(results.length).toBeGreaterThan(1);
    const loginIdx = results.findIndex((r) => r.path === 'guides/LOGIN_AND_2FA.md');
    const bodyOnlyIdx = results.findIndex((r) => r.path === 'guides/SECURITY.md');
    expect(loginIdx).toBeGreaterThanOrEqual(0);
    expect(bodyOnlyIdx).toBeGreaterThan(0);
    expect(loginIdx).toBeLessThan(bodyOnlyIdx);
    expect(results[0].title.toLowerCase()).toContain('2fa');
  });

  it('highlights matches in the snippet with <mark>', () => {
    const results = searchDocs('2FA');
    expect(results.length).toBeGreaterThan(0);
    expect(results.some((r) => r.snippet.includes('<mark>'))).toBe(true);
  });
});

describe('markdownToHtml code blocks', () => {
  it('renders mermaid blocks as div.mermaid', () => {
    const html = markdownToHtml('```mermaid\ngraph TD; A-->B;\n```');
    expect(html).toContain('<div class="mermaid">');
    expect(html).not.toContain('<pre><code>');
  });

  it('adds hljs classes for known languages only', () => {
    expect(markdownToHtml('```bash\nls -la\n```')).toContain('class="hljs language-bash"');
    expect(markdownToHtml('```someLang\nx\n```')).not.toContain('hljs');
  });
});

describe('rewritePublicDocLinks', () => {
  it('rewrites /admin/docs links to /docs', () => {
    const html = '<a href="/admin/docs/guides/TROUBLESHOOTING.md">Guía</a>';
    expect(rewritePublicDocLinks(html)).toBe('<a href="/docs/guides/TROUBLESHOOTING.md">Guía</a>');
  });

  it('leaves external links untouched', () => {
    const html = '<a href="https://example.com/admin/docs/x.md">ext</a><a href="/admin/other">otro</a>';
    expect(rewritePublicDocLinks(html)).toBe(html);
  });
});

describe('wiki-links', () => {
  it('renders [[Target]] as a link to the resolved guide', () => {
    const doc = renderDoc('guides/REVIEW_WORKFLOW.md');
    expect(doc).not.toBeNull();
    expect(doc!.html).toContain('<a href="/admin/docs/guides/COLLISION_LOCKS.md"');
    expect(doc!.html).not.toContain('[[COLLISION_LOCKS]]');
  });

  it('renders [[Target|Alias]] with the alias as the link label', () => {
    const doc = renderDoc('guides/PRODUCT_TOUR.md');
    expect(doc).not.toBeNull();
    expect(doc!.html).toContain('<a href="/admin/docs/INDEX.md"');
    expect(doc!.html).toContain('Centro de ayuda');
  });

  it('renders unresolved wiki-links as <code> without a broken anchor', () => {
    const doc = renderDoc('MOC.md');
    expect(doc).not.toBeNull();
    expect(doc!.html).not.toContain('[[');
    expect(doc!.html).toContain('<code>');
  });

  it('rewrites resolved wiki-links to /docs in public mode', () => {
    const doc = renderDoc('guides/REVIEW_WORKFLOW.md', { public: true });
    expect(doc).not.toBeNull();
    expect(doc!.html).toContain('<a href="/docs/guides/COLLISION_LOCKS.md"');
    expect(doc!.html).not.toContain('/admin/docs/');
  });
});

describe('markdownToHtml callouts', () => {
  it('renders NOTE as an info callout', () => {
    const html = markdownToHtml('> [!NOTE]\n> Cuerpo de la nota.');
    expect(html).toContain('callout callout-info');
    expect(html).toContain('Cuerpo de la nota.');
  });

  it('renders EXAMPLE as a tip callout', () => {
    const html = markdownToHtml('> [!EXAMPLE]\n> Ejemplo de uso.');
    expect(html).toContain('callout callout-tip');
    expect(html).toContain('Ejemplo de uso.');
  });
});


describe('i18n ES/EN siblings (F1.5)', () => {
  it('parseFrontMatter reads the lang field', () => {
    const src = ['---', 'title: Test', 'lang: en', '---', '# H1'].join('\n');
    const { frontMatter } = parseFrontMatter(src);
    expect(frontMatter.lang).toBe('en');
  });

  it('docLang detects the .en.md suffix', () => {
    expect(docLang('guides/GETTING_STARTED.en.md')).toBe('en');
    expect(docLang('guides/GETTING_STARTED.md')).toBe('es');
  });

  it('localizedDocPath maps ES↔EN siblings and keeps the path for no-op targets', () => {
    expect(localizedDocPath('guides/GETTING_STARTED.md', 'en')).toBe('guides/GETTING_STARTED.en.md');
    expect(localizedDocPath('guides/GETTING_STARTED.en.md', 'es')).toBe('guides/GETTING_STARTED.md');
    expect(localizedDocPath('guides/GETTING_STARTED.md', 'es')).toBe('guides/GETTING_STARTED.md');
    expect(localizedDocPath('guides/GETTING_STARTED.en.md', 'en')).toBe('guides/GETTING_STARTED.en.md');
  });

  it('localizedDocSibling returns the sibling only when it exists on disk', () => {
    expect(localizedDocSibling('guides/GETTING_STARTED.md', 'en')).toBe('guides/GETTING_STARTED.en.md');
    expect(localizedDocSibling('guides/GETTING_STARTED.en.md', 'es')).toBe('guides/GETTING_STARTED.md');
    expect(localizedDocSibling('guides/ESTA_GUIA_NO_EXISTE.md', 'en')).toBeNull();
  });

  it('renders an .en.md translation with lang and audience front-matter', () => {
    const doc = renderDoc('guides/GETTING_STARTED.en.md');
    expect(doc).not.toBeNull();
    expect(doc!.frontMatter.lang).toBe('en');
    expect(doc!.frontMatter.audience).toBe('public');
  });

  it('blocks path traversal to .en.md files', () => {
    expect(renderDoc('../GETTING_STARTED.en.md')).toBeNull();
  });

  it('searchDocs indexes .en.md translations', () => {
    const results = searchDocs('getting started');
    expect(results.some((r) => r.path === 'guides/GETTING_STARTED.en.md')).toBe(true);
  });

  it('GET /docs/guides/GETTING_STARTED.md shows the ES/EN switcher linking the translation', async () => {
    const res = await app.request('/docs/guides/GETTING_STARTED.md');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('docs-lang-switch');
    expect(html).toContain('/docs/guides/GETTING_STARTED.en.md');
  });

  it('GET /docs/guides/GETTING_STARTED.en.md renders in English with a link back to ES', async () => {
    const res = await app.request('/docs/guides/GETTING_STARTED.en.md');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('docs-lang-switch');
    expect(html).toContain('/docs/guides/GETTING_STARTED.md');
  });
});

describe('try-it block on /docs/api (F1.4)', () => {
  it('GET /docs/api/README.md includes forms for feedback, search and chat', async () => {
    const res = await app.request('/docs/api/README.md');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('docs-tryit');
    expect(html).toContain('data-url="/docs/feedback"');
    expect(html).toContain('data-url="/docs/search"');
    expect(html).toContain('data-url="/docs/chat"');
  });

  it('GET /docs/search returns JSON results without auth when asked', async () => {
    const res = await app.request('/docs/search?q=getting%20started', {
      headers: { accept: 'application/json' },
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.results)).toBe(true);
    expect(data.results.length).toBeGreaterThan(0);
  });
});
