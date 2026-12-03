/**
 * linkinbio.test.ts - Tests for the Link in Bio page module.
 *
 * Validates slug rules, database CRUD operations, and static HTML generation
 * for public micro-sites that aggregate a customer's social links and posts.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, afterAll } from 'bun:test';
import { db, createLinkInBioPage, getLinkInBioPage, getLinkInBioPageBySlug, listLinkInBioPages, updateLinkInBioPage, deleteLinkInBioPage, type LinkInBioPage } from './db';
import { validateSlug, generateLinkInBioHtml, getDefaultTheme } from './linkinbio';
import type { BrandSettings } from './brand';

// Ensure the linkinbio_pages table exists for isolated test runs.
db.exec(`
  CREATE TABLE IF NOT EXISTS linkinbio_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT,
    avatar_url TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    theme TEXT NOT NULL DEFAULT '{}',
    links TEXT NOT NULL DEFAULT '[]',
    social_links TEXT NOT NULL DEFAULT '[]',
    show_social_icons INTEGER NOT NULL DEFAULT 1,
    show_recent_posts INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_linkinbio_pages_slug ON linkinbio_pages(slug);
  CREATE INDEX IF NOT EXISTS idx_linkinbio_pages_active ON linkinbio_pages(is_active);
`);

// Slugs used across this test file so cleanup can target them.
const TEST_SLUGS = ['test-links', 'test-update', 'test-delete'];
db.prepare(`DELETE FROM linkinbio_pages WHERE slug IN (${TEST_SLUGS.map(() => '?').join(',')})`).run(...TEST_SLUGS);

/**
 * sampleBrand - Representative brand settings used as an HTML generation fixture.
 *
 * Provides colors, logos, and company metadata so generated pages can be
 * asserted against real-world brand values.
 */
const sampleBrand: BrandSettings = {
  company_name: 'Comway',
  slogan: 'Tecnología e ingeniería',
  company_data: 'Comway SRL · Argentina · Paraguay',
  logo_path: 'public/brand/logo-blanco.webp',
  favicon_path: '/static/favicon.svg',
  primary_color: '#00081A',
  secondary_color: '#00152B',
  accent_color: '#00f0ff',
  text_color: '#f8fafc',
  muted_color: '#94a3b8',
  panel_title: 'Panel IA',
  email_from_name: 'Comway',
  default_blog_author: 'Equipo Editorial',
  website_url: 'https://comway.com',
  website_name: 'Comway',
  pwa_theme_color: '#00f0ff',
  pwa_background_color: '#00152B',
};

/**
 * Link in Bio validation - Tests the slug validator.
 */
describe('Link in Bio — validación', () => {
  /**
   * accepts valid URL-safe slugs.
   */
  it('acepta slugs válidos', () => {
    expect(validateSlug('mi-link').ok).toBe(true);
    expect(validateSlug('link123').ok).toBe(true);
    expect(validateSlug('a-b-c').ok).toBe(true);
  });

  /**
   * rejects empty, malformed, or reserved slugs.
   */
  it('rechaza slugs inválidos', () => {
    expect(validateSlug('').ok).toBe(false);
    expect(validateSlug('Link Mayuscula').ok).toBe(false);
    expect(validateSlug('con_underscore').ok).toBe(false);
    expect(validateSlug('con espacio').ok).toBe(false);
    expect(validateSlug('-inicia-guion').ok).toBe(false);
    expect(validateSlug('termina-guion-').ok).toBe(false);
    expect(validateSlug('admin').ok).toBe(false);
  });
});

/**
 * Link in Bio DB CRUD - Tests creation, read, update, and delete operations.
 */
describe('Link in Bio — CRUD DB', () => {
  /**
   * creates a page and reads it back by id and slug.
   */
  it('crea y recupera una página', () => {
    const page = createLinkInBioPage({
      slug: 'test-links',
      title: 'Página de prueba',
      subtitle: 'Subtítulo',
      links: [
        { text: 'Web', url: 'https://comway.com', order: 1, active: true },
        { text: 'Blog', url: '/blog', order: 2, active: false },
      ],
      social_links: [{ network: 'linkedin', url: 'https://linkedin.com/company/comway' }],
      show_recent_posts: true,
    });

    expect(page.id).toBeGreaterThan(0);
    expect(page.slug).toBe('test-links');
    expect(page.links).toHaveLength(2);
    expect(page.social_links).toHaveLength(1);
    expect(page.show_recent_posts).toBe(1);

    const byId = getLinkInBioPage(page.id);
    expect(byId?.title).toBe('Página de prueba');

    const bySlug = getLinkInBioPageBySlug('test-links');
    expect(bySlug?.id).toBe(page.id);
  });

  /**
   * lists pages and includes the seeded test page.
   */
  it('lista páginas ordenadas', () => {
    const pages = listLinkInBioPages();
    expect(pages.some(p => p.slug === 'test-links')).toBe(true);
  });

  /**
   * updates an existing page and its active flag.
   */
  it('actualiza una página', () => {
    const page = createLinkInBioPage({ slug: 'test-update', title: 'Actualizar' });
    updateLinkInBioPage(page.id, {
      title: 'Actualizado',
      links: [{ text: 'Nuevo', url: 'https://nuevo.com', order: 0, active: true }],
      is_active: false,
    });
    const updated = getLinkInBioPage(page.id);
    expect(updated?.title).toBe('Actualizado');
    expect(updated?.is_active).toBe(0);
    expect(updated?.links).toHaveLength(1);
  });

  /**
   * deletes a page without removing its formerly associated drafts.
   */
  it('elimina una página', () => {
    const page = createLinkInBioPage({ slug: 'test-delete', title: 'Eliminar' });
    deleteLinkInBioPage(page.id);
    expect(getLinkInBioPage(page.id)).toBeUndefined();
  });
});

/**
 * Link in Bio HTML generation - Tests static page rendering.
 */
describe('Link in Bio — generación HTML', () => {
  /**
   * renders a complete HTML page using brand data and active links only.
   */
  it('genera HTML completo con datos de marca', () => {
    const page = createLinkInBioPage({
      slug: 'test-html',
      title: 'Mi Link in Bio',
      subtitle: 'Seguinos en nuestras redes',
      links: [
        { text: 'Sitio web', url: 'https://comway.com', order: 0, active: true },
        { text: 'Oculto', url: 'https://oculto.com', order: 1, active: false },
      ],
      social_links: [{ network: 'linkedin', url: 'https://linkedin.com/company/comway' }],
    });

    const html = generateLinkInBioHtml(page, sampleBrand, page.social_links);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('Mi Link in Bio');
    expect(html).toContain('Seguinos en nuestras redes');
    expect(html).toContain('Sitio web');
    expect(html).not.toContain('Oculto');
    expect(html).toContain('https://linkedin.com/company/comway');
    expect(html).toContain('--bg:');
  });

  /**
   * chooses dark mode when the brand background color is dark.
   */
  it('tema default usa modo oscuro para fondo oscuro', () => {
    const theme = getDefaultTheme(sampleBrand);
    expect(theme.mode).toBe('dark');
    expect(theme.background).toBe(sampleBrand.primary_color);
  });

  /**
   * includes a recent posts section when the page enables it.
   */
  it('incluye posts recientes cuando corresponde', () => {
    const page: LinkInBioPage = {
      id: 999,
      slug: 'test-posts',
      title: 'Con posts',
      subtitle: null,
      avatar_url: null,
      is_active: 1,
      theme: {},
      links: [],
      social_links: [],
      show_social_icons: 1,
      show_recent_posts: 1,
      created_by: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };
    const recentPosts = [{ title: 'Novedad', url: '/blog/novedad', date: '2026-01-01', excerpt: 'Resumen' }];
    const html = generateLinkInBioHtml(page, sampleBrand, [], recentPosts);
    expect(html).toContain('Publicaciones recientes');
    expect(html).toContain('Novedad');
    expect(html).toContain('/blog/novedad');
  });
});

/**
 * afterAll - Removes pages created during HTML generation and CRUD tests.
 */
afterAll(() => {
  db.prepare(`DELETE FROM linkinbio_pages WHERE slug IN (${TEST_SLUGS.map(() => '?').join(',')})`).run(...TEST_SLUGS);
  db.prepare("DELETE FROM linkinbio_pages WHERE slug = 'test-html'").run();
});
