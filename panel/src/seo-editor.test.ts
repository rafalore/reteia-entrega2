/**
 * seo-editor.test.ts - Unit tests for the blog SEO editor (fields + scorer).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { saveBlogPost, updateBlogPost, getBlogPost, listBlogPosts } from './blog';
import { scoreBlogSeo } from './seo-assistant';

const tmpDirs: string[] = [];

function makeSiteRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'seo-editor-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length) {
    rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

function baseContent(): string {
  return '# Título principal\n\nContenido de ejemplo.\n';
}

describe('Blog SEO fields round-trip', () => {
  it('persists and reads back SEO metadata via updateBlogPost', () => {
    const siteRoot = makeSiteRoot();
    const saved = saveBlogPost({ title: 'Post de prueba SEO', content: baseContent() }, siteRoot);
    expect(saved.success).toBe(true);

    const slug = listBlogPosts(siteRoot)[0].slug;
    const seo = {
      seoTitle: 'Título SEO de 55 caracteres para el post de pruebas',
      canonicalUrl: 'https://example.com/blog/post-de-prueba-seo',
      ogImage: '/img/og.png',
      ogImageAlt: 'Imagen OG de prueba',
      noIndex: false,
    };
    const upd = updateBlogPost(slug, {
      title: 'Post de prueba SEO',
      content: baseContent(),
      description: 'Descripción de prueba.',
      ...seo,
    }, siteRoot);
    expect(upd.success).toBe(true);

    const post = getBlogPost(slug, siteRoot);
    expect(post).not.toBeNull();
    expect(post!.seoTitle).toBe(seo.seoTitle);
    expect(post!.canonicalUrl).toBe(seo.canonicalUrl);
    expect(post!.ogImage).toBe(seo.ogImage);
    expect(post!.ogImageAlt).toBe(seo.ogImageAlt);
    expect(post!.noIndex).toBe(false);
  });

  it('does not add SEO keys when updating without them', () => {
    const siteRoot = makeSiteRoot();
    saveBlogPost({ title: 'Sin SEO', content: baseContent() }, siteRoot);
    const slug = listBlogPosts(siteRoot)[0].slug;

    const upd = updateBlogPost(slug, { title: 'Sin SEO', content: baseContent() }, siteRoot);
    expect(upd.success).toBe(true);

    const file = readdirSync(join(siteRoot, 'src/content/blog'))[0];
    const raw = readFileSync(join(siteRoot, 'src/content/blog', file), 'utf-8');
    expect(raw).not.toContain('seoTitle:');
    expect(raw).not.toContain('canonicalUrl:');
    expect(raw).not.toContain('ogImage:');
    expect(raw).not.toContain('noIndex:');
  });

  it('clears SEO fields when passed empty values', () => {
    const siteRoot = makeSiteRoot();
    saveBlogPost({ title: 'Limpieza SEO', content: baseContent() }, siteRoot);
    const slug = listBlogPosts(siteRoot)[0].slug;

    updateBlogPost(slug, {
      title: 'Limpieza SEO',
      content: baseContent(),
      seoTitle: 'Título SEO provisional de largo suficiente para pasar',
      canonicalUrl: 'https://example.com/x',
      ogImage: '/img/x.png',
      noIndex: true,
    }, siteRoot);

    const cleared = updateBlogPost(slug, {
      title: 'Limpieza SEO',
      content: baseContent(),
      seoTitle: '',
      canonicalUrl: '',
      ogImage: '',
      ogImageAlt: '',
      noIndex: false,
    }, siteRoot);
    expect(cleared.success).toBe(true);

    const file = readdirSync(join(siteRoot, 'src/content/blog'))[0];
    const post = getBlogPost(slug, siteRoot);
    expect(post!.seoTitle).toBeNull();
    expect(post!.canonicalUrl).toBeNull();
    expect(post!.ogImage).toBeNull();
    expect(post!.ogImageAlt).toBeNull();
    expect(post!.noIndex).toBe(false);
  });
});

describe('scoreBlogSeo', () => {
  const ideal = {
    title: 'Post ideal',
    seoTitle: 'Conectividad empresarial: 5 claves para elegir tu ISP',
    description: 'Guía práctica para elegir un proveedor de internet empresarial: velocidad, SLA, soporte, redundancia y costo total, con ejemplos reales del mercado actual.',
    content: '# Conectividad empresarial: 5 claves\n\n' + 'palabra '.repeat(350),
    canonicalUrl: 'https://example.com/blog/claves-isp',
    ogImage: '/img/og.png',
    noIndex: false,
  };

  it('scores an optimized post high', () => {
    const result = scoreBlogSeo(ideal);
    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.checks.every(c => c.ok)).toBe(true);
    expect(result.recommendations).toHaveLength(0);
  });

  it('scores a bare post low with recommendations', () => {
    const result = scoreBlogSeo({ title: 'X', content: 'corto' });
    expect(result.score).toBeLessThan(60);
    expect(result.recommendations.length).toBeGreaterThan(0);
    expect(result.checks.find(c => c.id === 'title')!.ok).toBe(false);
    expect(result.checks.find(c => c.id === 'meta')!.ok).toBe(false);
  });

  it('penalizes noIndex heavily', () => {
    const withNoIndex = scoreBlogSeo({ ...ideal, noIndex: true });
    const without = scoreBlogSeo(ideal);
    expect(without.score - withNoIndex.score).toBe(30);
  });

  it('checks keyword coverage when provided', () => {
    const hit = scoreBlogSeo(ideal, { keyword: 'conectividad' });
    expect(hit.checks.find(c => c.id === 'keyword')!.ok).toBe(true);
    const miss = scoreBlogSeo(ideal, { keyword: 'zapatillas' });
    expect(miss.checks.find(c => c.id === 'keyword')!.ok).toBe(false);
    expect(miss.score).toBeLessThan(hit.score);
  });
});
