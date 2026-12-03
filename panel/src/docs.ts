/**
 * docs.ts - Markdown documentation browser and search.
 *
 * This module reads guide files from the local docs/ directory, renders them
 * to HTML (including Obsidian-style wiki-links), exposes a searchable index,
 * and builds category navigation from docs/INDEX.md. All filesystem access is
 * guarded to stay inside DOCS_ROOT.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative, resolve, sep, dirname, basename } from 'path';
import { markdownToHtml } from './markdown';

/* Absolute path to the local documentation root; resolved at runtime. */
const DOCS_ROOT = resolve(process.cwd(), 'docs');

/**
 * DocCategory - A documentation category containing one or more DocItems.
 */
export interface DocCategory {
  category: string;
  items: DocItem[];
}

/**
 * DocItem - A single markdown guide referenced from INDEX.md.
 */
export interface DocItem {
  path: string;
  name: string;
  title: string;
}

/**
 * DocResult - A single search hit with snippet and category.
 */
export interface DocResult {
  path: string;
  title: string;
  category: string;
  snippet: string;
}

/**
 * DocTocItem - A table-of-contents entry extracted from h2/h3 headings.
 */
export interface DocTocItem {
  id: string;
  text: string;
  level: number;
}

/**
 * DocFrontMatter - Optional YAML front-matter parsed from the top of a guide.
 * All fields are optional; unknown keys are ignored.
 */
export interface DocFrontMatter {
  title?: string;
  description?: string;
  audience?: string;
  tags?: string[];
  last_verified?: string;
  status?: string;
  /** Document language ('en' for *.en.md siblings); absent means Spanish. */
  lang?: string;
}

/**
 * DocMeta - Rendered document payload returned by renderDoc.
 */
export interface DocMeta {
  title: string;
  html: string;
  path: string;
  toc: DocTocItem[];
  frontMatter: DocFrontMatter;
}

/**
 * isInsideDocs - Verify that a path stays within the documentation root.
 * @param filePath - Relative or absolute path candidate.
 * @returns True when the resolved path is inside DOCS_ROOT.
 */
function isInsideDocs(filePath: string): boolean {
  const resolved = resolve(DOCS_ROOT, filePath);
  const rel = relative(DOCS_ROOT, resolved);
  /* Reject paths that escape the docs directory (path traversal guard). */
  return !rel.startsWith('..') && !rel.startsWith(sep);
}

/**
 * listDocs - List files and directories inside docs/ for the index view.
 * @param dir - Subdirectory relative to docs/; defaults to the root.
 * @returns Array of directory entries, directories sorted before files.
 */
export function listDocs(dir: string = ''): Array<{ path: string; name: string; type: 'file' | 'dir' }> {
  const target = join(DOCS_ROOT, dir);
  if (!isInsideDocs(target)) return [];
  const entries = readdirSync(target, { withFileTypes: true });
  return entries
    .filter((e) => !e.name.startsWith('.'))
    .map((e) => ({
      path: join(dir, e.name).replace(/\\/g, '/'),
      name: e.name,
      type: e.isDirectory() ? ('dir' as const) : ('file' as const),
    }))
    .sort((a, b) => {
      if (a.type === b.type) return a.name.localeCompare(b.name);
      return a.type === 'dir' ? -1 : 1;
    });
}

/**
 * parseFrontMatter - Parse a simple YAML front-matter block delimited by
 * `---` at the very start of the file. Supports `key: value` scalars and
 * lists written either as `key: [a, b]` or as `- item` lines under the key.
 * Intentionally minimal: no external YAML dependency.
 * @param content - Raw markdown source.
 * @returns The parsed front-matter (empty object when absent) and the body.
 */
export function parseFrontMatter(content: string): { frontMatter: DocFrontMatter; body: string } {
  const frontMatter: DocFrontMatter = {};
  if (!content.startsWith('---')) return { frontMatter, body: content };
  const end = content.indexOf('\n---', 3);
  if (end === -1) return { frontMatter, body: content };
  // The closing delimiter must be alone on its line.
  if (!/^---[ \t]*\r?$/.test(content.slice(end + 1, content.indexOf('\n', end + 1) === -1 ? undefined : content.indexOf('\n', end + 1)))) {
    return { frontMatter, body: content };
  }
  const bodyStart = content.indexOf('\n', end + 1);
  const body = bodyStart === -1 ? '' : content.slice(bodyStart + 1);

  const lines = content.slice(3, end).split('\n');
  let currentKey: string | null = null;
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (!line.trim()) continue;
    const listMatch = line.match(/^\s*-\s+(.*)$/);
    if (listMatch && currentKey) {
      const key = currentKey as keyof DocFrontMatter;
      if (key === 'tags') {
        if (!frontMatter.tags) frontMatter.tags = [];
        frontMatter.tags.push(listMatch[1].trim());
      }
      continue;
    }
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) { currentKey = null; continue; }
    const key = kv[1].replace(/-/g, '_') as keyof DocFrontMatter;
    let value: string = kv[2].trim();
    currentKey = key;
    if (value.startsWith('[') && value.endsWith(']')) {
      const items = value
        .slice(1, -1)
        .split(',')
        .map((v) => v.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
      if (key === 'tags') frontMatter.tags = items;
      continue;
    }
    value = value.replace(/^['"]|['"]$/g, '');
    if (key === 'tags' && value) frontMatter.tags = value.split(',').map((v) => v.trim()).filter(Boolean);
    else if (key === 'title' || key === 'description' || key === 'audience' || key === 'last_verified' || key === 'status' || key === 'lang') {
      frontMatter[key] = value;
    }
  }
  return { frontMatter, body };
}

/**
 * slugifyHeading - Convert a heading text into a URL-safe anchor id.
 * @param text - Plain heading text (already HTML-escaped entities are decoded).
 * @returns Lowercase slug with non-alphanumerics collapsed to dashes.
 */
function slugifyHeading(text: string): string {
  const decoded = text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
  return decoded
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'seccion';
}

/**
 * extractToc - Collect h2/h3 headings from rendered HTML, assign unique
 * slug ids, and return both the rewritten html and the ToC entries.
 * @param html - Rendered document HTML.
 * @returns Object with the html including id attributes and the toc list.
 */
function extractToc(html: string): { html: string; toc: DocTocItem[] } {
  const toc: DocTocItem[] = [];
  const used = new Set<string>();
  const rewritten = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (match, level: string, inner: string) => {
    let base = slugifyHeading(stripHtml(inner));
    let id = base;
    let n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    toc.push({ id, text: stripHtml(inner), level: Number(level) });
    return `<h${level} id="${id}">${inner}</h${level}>`;
  });
  return { html: rewritten, toc };
}

/**
 * rewritePublicDocLinks - Rewrite internal admin doc links for the public
 * docs area. Only href attributes pointing to /admin/docs/ are rewritten to
 * /docs/; external links and other content are untouched.
 * @param html - Rendered document HTML.
 * @returns HTML with public link bases.
 */
export function rewritePublicDocLinks(html: string): string {
  return html.replace(/href="\/admin\/docs\//g, 'href="/docs/');
}

/**
 * Wiki-link support (Obsidian-style `[[Target]]` and `[[Target|Alias]]`).
 * Targets resolve against the markdown files under docs/ by relative path or
 * by filename stem (case-insensitive, first match wins). Unresolved targets
 * render as inline <code> instead of a broken link. The transformation runs
 * inside renderDoc only, so it applies exclusively to doc-engine pages.
 */

/* Lazily-built lookup: lowercase target -> path relative to docs/. */
let wikiLinkMap: Map<string, string> | null = null;

/**
 * buildWikiLinkMap - Index every guide file by its full path, its path
 * without extension and its filename stem, so targets like
 * `[[knowledge/API]]` and `[[API]]` both resolve.
 * @returns Lookup map keyed by lowercase target.
 */
function buildWikiLinkMap(): Map<string, string> {
  const map = new Map<string, string>();
  const add = (key: string, value: string) => {
    const k = key.toLowerCase();
    if (!map.has(k)) map.set(k, value);
  };
  /* INDEX.md is excluded from the guide walk but is a valid link target;
   * listed first so the bare [[INDEX]] resolves to the docs index. */
  for (const file of ['INDEX.md', ...allGuideFiles().sort()]) {
    add(file, file);
    add(file.replace(/\.md$/i, ''), file);
    add(basename(file).replace(/\.md$/i, ''), file);
  }
  return map;
}

/**
 * resolveWikiTarget - Resolve a wiki-link target to a docs-relative path.
 * @param target - Target as written inside [[...]], without alias/anchor.
 * @returns Relative path (e.g. 'guides/REVIEW_WORKFLOW.md') or null.
 */
function resolveWikiTarget(target: string): string | null {
  if (!wikiLinkMap) wikiLinkMap = buildWikiLinkMap();
  const key = target.replace(/^\.\//, '').toLowerCase();
  if (!key || key.includes('..')) return null;
  return wikiLinkMap.get(key) ?? null;
}

/* Private-use sentinel used to protect code spans during rewriting. */
const WIKI_PLACEHOLDER = '\uE000';

/**
 * transformWikiLinks - Convert Obsidian wiki-links in a doc body into
 * markdown links served by the docs engine (`/admin/docs/...`, rewritten to
 * `/docs/...` for the public area by rewritePublicDocLinks). Code fences and
 * inline code are left untouched. Unresolved targets become `<code>`.
 * @param body - Markdown source (front-matter already stripped).
 * @returns Markdown with wiki-links replaced.
 */
export function transformWikiLinks(body: string): string {
  const protectedSpans: string[] = [];
  const protect = (m: string) => `${WIKI_PLACEHOLDER}${protectedSpans.push(m) - 1}${WIKI_PLACEHOLDER}`;
  let text = body.replace(/```[\s\S]*?(```|$)/g, protect);
  text = text.replace(/`[^`\n]*`/g, protect);
  text = text.replace(/\[\[([^\]]+)\]\]/g, (_raw, inner: string) => {
    const pipe = inner.indexOf('|');
    const targetPart = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
    const alias = pipe === -1 ? '' : inner.slice(pipe + 1).trim();
    const hashIdx = targetPart.indexOf('#');
    const name = hashIdx === -1 ? targetPart : targetPart.slice(0, hashIdx);
    const anchor = hashIdx === -1 ? '' : targetPart.slice(hashIdx);
    const resolved = resolveWikiTarget(name);
    if (!resolved) return `\`${alias || targetPart}\``;
    const label = alias || name;
    return `[${label}](/admin/docs/${resolved}${anchor})`;
  });
  return text.replace(
    new RegExp(`${WIKI_PLACEHOLDER}(\\d+)${WIKI_PLACEHOLDER}`, 'g'),
    (_m, i: string) => protectedSpans[Number(i)]
  );
}

/**
 * renderDoc - Read and convert a markdown guide to HTML.
 * @param filePath - Path to the markdown file relative to docs/.
 * @param options - `public`: rewrite /admin/docs links to /docs (public area).
 * @returns Rendered document or null if the file is inaccessible.
 */
export function renderDoc(
  filePath: string,
  options: { public?: boolean } = {}
): DocMeta | null {
  if (!isInsideDocs(filePath)) return null;
  const fullPath = join(DOCS_ROOT, filePath);
  try {
    statSync(fullPath);
    const content = readFileSync(fullPath, 'utf-8');
    const { frontMatter, body } = parseFrontMatter(content);
    /* Derive the page title from front-matter or the first markdown heading. */
    const firstHeading = body.split('\n').find((l) => /^#\s+/.test(l));
    const title = frontMatter.title || (firstHeading ? firstHeading.replace(/^#+\s*/, '').trim() : '') || filePath;
    const withToc = extractToc(markdownToHtml(transformWikiLinks(body)));
    return {
      title,
      html: options.public ? rewritePublicDocLinks(withToc.html) : withToc.html,
      path: filePath,
      toc: withToc.toc,
      frontMatter,
    };
  } catch {
    return null;
  }
}

/**
 * docsIndexHtml - Render a directory listing as an HTML unordered list.
 * @param items - Directory entries returned by listDocs.
 * @param basePath - URL base for doc links (e.g. '/admin/help/' or '/docs/').
 * @returns HTML string with emoji icons and navigation links.
 */
export function docsIndexHtml(
  items: Array<{ path: string; name: string; type: 'file' | 'dir' }>,
  basePath = '/admin/help/'
): string {
  const list = items
    .map((item) => {
      const icon = item.type === 'dir' ? '📁' : '📄';
      return `<li><a href="${basePath}${item.path}">${icon} ${item.name}</a></li>`;
    })
    .join('\n');
  return `<ul>${list || '<li>No documents</li>'}</ul>`;
}

/**
 * listDocCategories - Parse docs/INDEX.md into categorized guide links.
 *
 * Expects level-2 headings as category titles, followed by markdown links
 * pointing to /admin/docs/NAME.md or /admin/help/NAME.md.
 * @returns Array of populated categories, empty if INDEX.md is missing.
 */
export function listDocCategories(): DocCategory[] {
  const indexPath = join(DOCS_ROOT, 'INDEX.md');
  let content = '';
  try {
    content = readFileSync(indexPath, 'utf-8');
  } catch {
    return [];
  }

  const categories: DocCategory[] = [];
  const lines = content.split('\n');
  let current: DocCategory | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('## ')) {
      current = { category: line.replace(/^##\s*/, '').replace(/^[^\w\s]+/, '').trim(), items: [] };
      categories.push(current);
      continue;
    }
    if (!current) continue;
    const match = line.match(/\[([^\]]+)\]\(\/admin\/(?:docs|help)\/([^)]+\.md)\)/);
    if (match) {
      current.items.push({ path: match[2], name: basename(match[2]), title: match[1] });
    }
  }

  return categories.filter((c) => c.items.length > 0);
}

/**
 * getDocTitle - Return the rendered title of a guide, or its filename.
 * @param path - Path to the markdown file relative to docs/.
 * @returns The guide title or basename fallback.
 */
export function getDocTitle(path: string): string {
  const doc = renderDoc(path);
  return doc?.title || basename(path);
}

/**
 * walkMdFiles - Recursively collect all markdown guide paths under docs/.
 * @param dir - Subdirectory to traverse, relative to docs/.
 * @returns Sorted relative paths excluding INDEX.md and hidden files.
 */
export function walkMdFiles(dir: string): string[] {
  const files: string[] = [];
  const target = join(DOCS_ROOT, dir);
  let names: string[] = [];
  try {
    names = readdirSync(target);
  } catch { return files; }
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const relativePath = join(dir, name).replace(/\\/g, '/');
    const fullPath = join(target, name);
    let isDir = false;
    try {
      isDir = statSync(fullPath).isDirectory();
    } catch { continue; }
    if (isDir) {
      files.push(...walkMdFiles(relativePath));
    } else if (name.endsWith('.md') && name !== 'INDEX.md') {
      files.push(relativePath);
    }
  }
  return files;
}

/**
 * allGuideFiles - Return every markdown guide file in the documentation tree.
 * @returns Array of relative markdown file paths.
 */
function allGuideFiles(): string[] {
  return walkMdFiles('');
}

/* Search scoring weights: title > heading > meta (description/tags) > body. */
const SCORE_TITLE = 10;
const SCORE_HEADING = 5;
const SCORE_META = 3;
const SCORE_BODY = 1;
const SCORE_PREFIX_BONUS = 3;
const SNIPPET_RADIUS = 80;
const SNIPPET_LENGTH = 220;

/**
 * scoreText - Score a single text field against all query terms.
 * @param text - Lowercase field content.
 * @param terms - Lowercase query terms.
 * @param weight - Base weight per matching term.
 * @returns Accumulated score including word-prefix bonuses.
 */
export function scoreText(text: string, terms: string[], weight: number): number {
  let score = 0;
  for (const term of terms) {
    if (!text.includes(term)) continue;
    score += weight;
    if (new RegExp(`(^|[^a-z0-9áéíóúñ])${escapeRegExp(term)}`, 'i').test(text)) {
      score += SCORE_PREFIX_BONUS;
    }
  }
  return score;
}

/**
 * escapeRegExp - Escape regex metacharacters in a literal string.
 */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * highlightSnippet - Wrap matched query terms in <mark> within a snippet.
 * @param snippet - Plain-text excerpt.
 * @param terms - Lowercase query terms.
 * @returns HTML-safe snippet with <mark> highlights (input is escaped first).
 */
function highlightSnippet(snippet: string, terms: string[]): string {
  const escaped = escapeHtml(snippet);
  let out = escaped;
  for (const term of terms) {
    if (!term) continue;
    out = out.replace(new RegExp(`(${escapeRegExp(escapeHtml(term))})`, 'gi'), '<mark>$1</mark>');
  }
  return out;
}

/**
 * searchDocs - Full-text search across all markdown guides.
 * @param query - Free-text query string.
 * @returns Matching documents sorted by score desc, then category + title.
 */
export function searchDocs(query: string): DocResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/).filter(Boolean);
  const categories = listDocCategories();
  const categoryByPath = new Map<string, string>();
  for (const cat of categories) {
    for (const item of cat.items) {
      categoryByPath.set(item.path, cat.category);
    }
  }

  const results: Array<{ result: DocResult; score: number }> = [];
  for (const filePath of allGuideFiles()) {
    const doc = renderDoc(filePath);
    if (!doc) continue;
    const headings = doc.toc.map((t) => t.text).join(' ').toLowerCase();
    const meta = [doc.frontMatter.description || '', ...(doc.frontMatter.tags || [])].join(' ').toLowerCase();
    const bodyText = stripHtml(doc.html).toLowerCase();
    const titleText = doc.title.toLowerCase();

    /* A document must contain every query term somewhere to match. */
    const allText = `${titleText} ${headings} ${meta} ${bodyText}`;
    if (!terms.every((t) => allText.includes(t))) continue;

    const score =
      scoreText(titleText, terms, SCORE_TITLE) +
      scoreText(headings, terms, SCORE_HEADING) +
      scoreText(meta, terms, SCORE_META) +
      scoreText(bodyText, terms, SCORE_BODY);
    if (score === 0) continue;

    results.push({
      score,
      result: {
        path: filePath,
        title: doc.title,
        category: categoryByPath.get(filePath) || 'Documentación',
        snippet: makeSnippet(bodyText, terms),
      },
    });
  }
  return results
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const catCmp = a.result.category.localeCompare(b.result.category);
      return catCmp !== 0 ? catCmp : a.result.title.localeCompare(b.result.title);
    })
    .map((r) => r.result);
}

/**
 * docLang - Detect the language of a docs path from its suffix.
 * @param filePath - Path relative to docs/ (e.g. 'guides/FOO.en.md').
 * @returns 'en' for *.en.md siblings, 'es' otherwise.
 */
export function docLang(filePath: string): 'en' | 'es' {
  return filePath.toLowerCase().endsWith('.en.md') ? 'en' : 'es';
}

/**
 * localizedDocPath - Compute the sibling path for the other language.
 * 'guides/FOO.md' → 'guides/FOO.en.md' (target 'en');
 * 'guides/FOO.en.md' → 'guides/FOO.md' (target 'es').
 * @param filePath - Path relative to docs/.
 * @param targetLang - Desired language.
 * @returns The sibling path, or null when the target is not a doc page.
 */
export function localizedDocPath(filePath: string, targetLang: 'en' | 'es'): string | null {
  const isEn = docLang(filePath) === 'en';
  if (targetLang === 'en') return isEn ? filePath : `${filePath.replace(/\.md$/i, '')}.en.md`;
  return isEn ? filePath.replace(/\.en\.md$/i, '.md') : filePath;
}

/**
 * localizedDocSibling - Resolve the sibling translation when it exists on
 * disk and stays inside DOCS_ROOT (path-traversal guard applied).
 * @param filePath - Path relative to docs/.
 * @param targetLang - Desired language.
 * @returns The sibling path when present, null otherwise.
 */
export function localizedDocSibling(filePath: string, targetLang: 'en' | 'es'): string | null {
  const sibling = localizedDocPath(filePath, targetLang);
  if (!sibling || sibling === filePath) return null;
  if (!isInsideDocs(sibling)) return null;
  try {
    statSync(join(DOCS_ROOT, sibling));
    return sibling;
  } catch {
    return null;
  }
}

/**
 * stripHtml - Remove HTML tags and collapse whitespace.
 * @param html - HTML string.
 * @returns Plain text suitable for indexing or snippet generation.
 */
function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * escapeHtml - Escape HTML special characters for safe snippets.
 * @param text - Plain text input.
 * @returns Escaped string.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * makeSnippet - Extract a contextual excerpt around the first matched term,
 * highlighting matches with <mark>. Output is HTML-escaped except the marks.
 * @param text - Lowercase plain-text source (used for match lookup).
 * @param terms - Lowercase query terms to locate.
 * @returns Snippet with ellipsis when truncated.
 */
function makeSnippet(text: string, terms: string[]): string {
  let index = -1;
  for (const t of terms) {
    const i = text.indexOf(t);
    if (i >= 0 && (index === -1 || i < index)) index = i;
  }
  if (index < 0) index = 0;
  const start = Math.max(0, index - SNIPPET_RADIUS);
  const snippet = text.slice(start, start + SNIPPET_LENGTH);
  return highlightSnippet((start > 0 ? '…' : '') + snippet + (start + SNIPPET_LENGTH < text.length ? '…' : ''), terms);
}
