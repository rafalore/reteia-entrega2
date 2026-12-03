import { assertAgentEnabled } from './agent-killswitch';
/**
 * blog.ts - Content management helpers for the Astro blog collection
 *
 * Reads and writes Markdown/MDX posts stored in src/content/blog. Handles
 * frontmatter parsing, slug generation, defaults from brand configuration and
 * CRUD operations used by the admin panel and publishing pipelines.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { writeFileSync, readFileSync, readdirSync, unlinkSync, existsSync, mkdirSync } from 'fs';
import { resolve, join } from 'path';
import { config } from './config';
import { getBrand } from './brand';

/**
 * BlogPostData - Input shape for creating or updating a blog post.
 */
export interface BlogPostData {
  title: string;
  content: string;
  description?: string;
  keywords?: string;
  author?: string;
  heroImage?: string | null;
  heroAlt?: string | null;
  category?: string;
  country?: 'ar' | 'py' | 'both';
  pubDate?: string;
  updatedDate?: string;
  draft?: boolean;
  seoTitle?: string | null;
  canonicalUrl?: string | null;
  ogImage?: string | null;
  ogImageAlt?: string | null;
  noIndex?: boolean;
}

/**
 * BlogPost - Fully populated blog post as read from disk.
 */
export interface BlogPost {
  slug: string;
  filename: string;
  title: string;
  description: string;
  pubDate: string;
  updatedDate: string;
  author: string;
  category: string;
  country: string;
  tags: string[];
  heroImage: string | null;
  heroAlt: string | null;
  draft: boolean;
  seoTitle: string | null;
  canonicalUrl: string | null;
  ogImage: string | null;
  ogImageAlt: string | null;
  noIndex: boolean;
  content: string;
}

/**
 * getBlogDir - Resolve the blog content directory for a site root.
 * @param siteRoot - Optional override for the site root path.
 * @returns Absolute path to src/content/blog.
 */
function getBlogDir(siteRoot?: string): string {
  const root = siteRoot || config.siteRoot;
  return resolve(root, 'src/content/blog');
}

/**
 * slugify - Convert a title into a URL-friendly slug.
 * @param title - Raw post title.
 * @returns Lowercase, ASCII slug without leading/trailing dashes.
 */
function slugify(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    // Remove diacritics after NFD decomposition.
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * parseFrontmatter - Parse YAML-like frontmatter from Markdown content.
 * @param raw - Full file contents including frontmatter.
 * @returns Parsed metadata object and the remaining body text.
 */
function parseFrontmatter(raw: string): { meta: Record<string, any>; body: string } {
  const match = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw };

  const meta: Record<string, any> = {};
  const lines = match[1].split('\n');
  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let value: any = line.slice(idx + 1).trim();

    // Strip surrounding quotes.
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1).replace(/\\"/g, '"');
    }

    if (key === 'tags') {
      value = value.replace(/^\[|\]$/g, '').split(',').map((v: string) => v.trim().replace(/^"|"$/g, '').replace(/^'|'$/g, '')).filter(Boolean);
    } else if (key === 'draft' || key === 'noIndex') {
      value = value === 'true';
    }

    meta[key] = value;
  }

  return { meta, body: match[2] };
}

/**
 * defaultAuthor - Read the configured default blog author from brand settings.
 * @returns Default author string.
 */
function defaultAuthor(): string {
  return getBrand().default_blog_author;
}

/**
 * stringifyFrontmatter - Serialize metadata and body back to Markdown frontmatter.
 * @param meta - Post metadata object.
 * @param body - Post body Markdown.
 * @returns File content ready to be written to disk.
 */
function stringifyFrontmatter(meta: Record<string, any>, body: string): string {
  const tags = Array.isArray(meta.tags) && meta.tags.length
    ? meta.tags.map((k: string) => `"${k.trim()}"`).join(', ')
    : '';

  const metaLines = [
    '---',
    `title: "${String(meta.title || '').replace(/"/g, '\\"')}"`,
    `description: "${String(meta.description || '').replace(/"/g, '\\"')}"`,
    `pubDate: ${meta.pubDate || new Date().toISOString()}`,
    `updatedDate: ${new Date().toISOString()}`,
    `author: "${meta.author || defaultAuthor()}"`,
    `category: "${meta.category || 'ia'}"`,
    `country: "${meta.country || 'both'}"`,
    tags ? `tags: [${tags}]` : '',
    meta.heroImage ? `heroImage: "${meta.heroImage}"` : '',
    meta.heroImage && meta.heroAlt ? `heroAlt: "${String(meta.heroAlt).replace(/"/g, '\\"')}"` : '',
    meta.seoTitle ? `seoTitle: "${String(meta.seoTitle).replace(/"/g, '\\"')}"` : '',
    meta.canonicalUrl ? `canonicalUrl: "${String(meta.canonicalUrl).replace(/"/g, '\\"')}"` : '',
    meta.ogImage ? `ogImage: "${String(meta.ogImage).replace(/"/g, '\\"')}"` : '',
    meta.ogImage && meta.ogImageAlt ? `ogImageAlt: "${String(meta.ogImageAlt).replace(/"/g, '\\"')}"` : '',
    `draft: ${meta.draft ? 'true' : 'false'}`,
    meta.noIndex ? 'noIndex: true' : '',
    '---',
    '',
  ];

  return metaLines.filter(Boolean).join('\n') + '\n' + body;
}

/**
 * listBlogPosts - Load and parse all blog posts for a site.
 * @param siteRoot - Optional override for the site root path.
 * @returns Sorted array of published posts, newest first.
 */
export function listBlogPosts(siteRoot?: string): BlogPost[] {
  try {
    const blogDir = getBlogDir(siteRoot);
    if (!existsSync(blogDir)) return [];
    const files = readdirSync(blogDir).filter(f => f.endsWith('.mdx') || f.endsWith('.md'));
    return files
      .map(filename => {
        try {
          const post = getBlogPostByFilename(filename, siteRoot);
          return post;
        } catch {
          // Skip unreadable files instead of failing the entire listing.
          return null;
        }
      })
      .filter((p): p is BlogPost => p !== null)
      .sort((a, b) => new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime());
  } catch (err: any) {
    return [];
  }
}

/**
 * filenameToSlug - Derive a post slug from its filename.
 * @param filename - Markdown filename, with or without extension.
 * @returns Slug with .md/.mdx extension removed.
 */
function filenameToSlug(filename: string): string {
  return filename.replace(/\.mdx?$/, '');
}

/**
 * getBlogPost - Load a single blog post by slug.
 * @param slug - Post slug matching the filename (without extension).
 * @param siteRoot - Optional override for the site root path.
 * @returns Parsed post or null if not found.
 */
export function getBlogPost(slug: string, siteRoot?: string): BlogPost | null {
  try {
    const blogDir = getBlogDir(siteRoot);
    const files = readdirSync(blogDir).filter(f => (f.endsWith('.mdx') || f.endsWith('.md')) && filenameToSlug(f) === slug);
    if (files.length === 0) return null;
    return getBlogPostByFilename(files[0], siteRoot);
  } catch {
    return null;
  }
}

/**
 * getBlogPostByFilename - Parse a blog post file from disk.
 * @param filename - Name of the Markdown file inside src/content/blog.
 * @param siteRoot - Optional override for the site root path.
 * @returns Fully populated BlogPost object.
 */
function getBlogPostByFilename(filename: string, siteRoot?: string): BlogPost {
  const blogDir = getBlogDir(siteRoot);
  const filepath = join(blogDir, filename);
  const raw = readFileSync(filepath, 'utf-8');
  const { meta, body } = parseFrontmatter(raw);

  return {
    slug: filenameToSlug(filename),
    filename,
    title: meta.title || '',
    description: meta.description || '',
    pubDate: meta.pubDate || '',
    updatedDate: meta.updatedDate || '',
    author: meta.author || 'Equipo editorial',
    category: meta.category || 'ia',
    country: meta.country || 'both',
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    heroImage: meta.heroImage || null,
    heroAlt: meta.heroAlt || null,
    draft: !!meta.draft,
    seoTitle: meta.seoTitle || null,
    canonicalUrl: meta.canonicalUrl || null,
    ogImage: meta.ogImage || null,
    ogImageAlt: meta.ogImageAlt || null,
    noIndex: !!meta.noIndex,
    content: body,
  };
}

/**
 * updateBlogPost - Update an existing blog post in place.
 * @param slug - Slug of the post to update.
 * @param data - New post data; omitted fields fall back to existing values.
 * @param siteRoot - Optional override for the site root path.
 * @returns Success flag and optional error message.
 */
export function updateBlogPost(slug: string, data: BlogPostData, siteRoot?: string): { success: boolean; error?: string } {
  try {
    const blogDir = getBlogDir(siteRoot);
    const files = readdirSync(blogDir).filter(f => (f.endsWith('.mdx') || f.endsWith('.md')) && filenameToSlug(f) === slug);
    if (files.length === 0) return { success: false, error: 'Post no encontrado' };

    const filepath = join(blogDir, files[0]);
    const raw = readFileSync(filepath, 'utf-8');
    const { meta } = parseFrontmatter(raw);

    const newMeta = {
      ...meta,
      title: data.title,
      description: data.description || '',
      author: data.author || meta.author || defaultAuthor(),
      category: data.category || meta.category || 'ia',
      country: data.country || meta.country || 'both',
      tags: data.keywords ? data.keywords.split(',').map(k => k.trim()).filter(Boolean) : meta.tags,
      heroImage: data.heroImage || meta.heroImage || null,
      heroAlt: data.heroAlt || meta.heroAlt || null,
      draft: data.draft ?? meta.draft ?? false,
      seoTitle: data.seoTitle !== undefined ? (data.seoTitle || null) : (meta.seoTitle || null),
      canonicalUrl: data.canonicalUrl !== undefined ? (data.canonicalUrl || null) : (meta.canonicalUrl || null),
      ogImage: data.ogImage !== undefined ? (data.ogImage || null) : (meta.ogImage || null),
      ogImageAlt: data.ogImageAlt !== undefined ? (data.ogImageAlt || null) : (meta.ogImageAlt || null),
      noIndex: data.noIndex ?? meta.noIndex ?? false,
    };

    writeFileSync(filepath, stringifyFrontmatter(newMeta, data.content), 'utf-8');
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * deleteBlogPost - Remove a blog post file from disk.
 * @param slug - Slug of the post to delete.
 * @param siteRoot - Optional override for the site root path.
 * @returns Success flag and optional error message.
 */
export function deleteBlogPost(slug: string, siteRoot?: string): { success: boolean; error?: string } {
  try {
    const blogDir = getBlogDir(siteRoot);
    const files = readdirSync(blogDir).filter(f => (f.endsWith('.mdx') || f.endsWith('.md')) && filenameToSlug(f) === slug);
    if (files.length === 0) return { success: false, error: 'Post no encontrado' };
    unlinkSync(join(blogDir, files[0]));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * saveBlogPost - Create a new dated blog post file.
 * @param data - Post content and metadata.
 * @param siteRoot - Optional override for the site root path.
 * @returns Success flag, the written path, or an error message.
 */
export function saveBlogPost(data: BlogPostData, siteRoot?: string): { success: boolean; path?: string; error?: string } {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  try {
    const slug = slugify(data.title);
    const date = new Date().toISOString().split('T')[0];
    const filename = `${date}-${slug}.mdx`;
    const blogDir = getBlogDir(siteRoot);
    mkdirSync(blogDir, { recursive: true });
    const filepath = join(blogDir, filename);

    const meta = {
      title: data.title,
      description: data.description || '',
      pubDate: new Date().toISOString(),
      updatedDate: new Date().toISOString(),
      author: data.author || defaultAuthor(),
      category: data.category || 'ia',
      country: data.country || 'both',
      tags: data.keywords ? data.keywords.split(',').map(k => k.trim()).filter(Boolean) : [],
      heroImage: data.heroImage || null,
      heroAlt: data.heroAlt || null,
      draft: false,
    };

    writeFileSync(filepath, stringifyFrontmatter(meta, data.content), 'utf-8');

    return { success: true, path: filepath };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * publishToBlog - Convenience wrapper that saves a post as published (non-draft).
 * @param data - Post content and metadata.
 * @param siteRoot - Optional override for the site root path.
 * @returns Result from saveBlogPost.
 */
export function publishToBlog(data: BlogPostData, siteRoot?: string): { success: boolean; path?: string; error?: string } {
  return saveBlogPost({ ...data, draft: false }, siteRoot);
}
