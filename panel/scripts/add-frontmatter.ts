#!/usr/bin/env bun
/**
 * add-frontmatter.ts - Prepend standard YAML front-matter to the markdown
 * files under docs/ that do not already have one.
 *
 * Front-matter convention (parsed by src/docs.ts::parseFrontMatter):
 *   ---
 *   title: <first h1, emojis stripped, title case>
 *   description: <first plain paragraph, markdown stripped, ~160 chars>
 *   audience: <user | developer | internal | public, mapped from directory>
 *   tags: [kebab-case keywords from path and title]
 *   last_verified: 2026-09-04
 *   status: draft
 *   ---
 *
 * Rules:
 * - Idempotent: files whose first line is `---` are skipped.
 * - Existing content is never modified; the block is only prepended.
 * - Never confuses a markdown `---` horizontal rule with front-matter:
 *   only the very first line is inspected.
 * - docs/INDEX.md and the NO_FRONTMATTER.md baseline report are excluded.
 *
 * Usage: bun scripts/add-frontmatter.ts [--dry-run]
 * Project: Reteia (comway-panel)
 * License: MIT
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';

const DOCS_ROOT = resolve(process.cwd(), 'docs');
const LAST_VERIFIED = '2026-09-04';
const EXCLUDED_FILES = new Set(['INDEX.md', 'reference/NO_FRONTMATTER.md']);

const DRY_RUN = process.argv.includes('--dry-run');

/**
 * audienceForPath - Map a docs-relative path to its front-matter audience.
 * The most specific (longest matching prefix) rule wins; default: internal.
 */
const AUDIENCE_RULES: Array<{ prefix: string; audience: string }> = [
  { prefix: 'guides/', audience: 'user' },
  { prefix: 'manuals/', audience: 'user' },
  { prefix: 'knowledge/', audience: 'user' },
  { prefix: 'developer/', audience: 'developer' },
  { prefix: 'reference/', audience: 'developer' },
  { prefix: 'browser-extension/', audience: 'developer' },
  { prefix: 'workflows/', audience: 'developer' },
  { prefix: 'man-pages/', audience: 'developer' },
  { prefix: 'marketing/', audience: 'public' },
  { prefix: 'reteia-brand/', audience: 'internal' },
  { prefix: 'socialcore-brand/', audience: 'internal' },
  { prefix: 'project/', audience: 'internal' },
  { prefix: 'investor/', audience: 'internal' },
  { prefix: 'templates/', audience: 'internal' },
];

function audienceForPath(relPath: string): string {
  let best = 'internal';
  let bestLen = 0;
  for (const rule of AUDIENCE_RULES) {
    if (relPath.startsWith(rule.prefix) && rule.prefix.length > bestLen) {
      best = rule.audience;
      bestLen = rule.prefix.length;
    }
  }
  return best;
}

/* Words that never become tags (Spanish + English connectors). */
const STOPWORDS = new Set([
  'a', 'al', 'como', 'con', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'los',
  'o', 'para', 'por', 'su', 'sus', 'tu', 'tus', 'u', 'un', 'una', 'y', 'the',
  'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'how', 'setup',
]);

/**
 * kebabWords - Extract lowercase kebab-case keywords from a text fragment.
 */
function kebabWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

/**
 * tagsForPath - Build 3-6 tags from the directory path, filename and title.
 */
function tagsForPath(relPath: string, title: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  const push = (t: string) => {
    if (tags.length >= 6 || seen.has(t)) return;
    seen.add(t);
    tags.push(t);
  };
  /* Directory segments first (docs/ excluded), then filename, then title. */
  const segments = relPath.split('/').slice(0, -1);
  const stem = relPath.split('/').pop()!.replace(/\.md$/, '');
  for (const seg of segments) {
    if (seg === 'docs') continue;
    for (const w of kebabWords(seg)) push(w);
  }
  for (const w of kebabWords(stem)) push(w);
  for (const w of kebabWords(title)) push(w);
  return tags.slice(0, 6);
}

/**
 * stripMarkdownInline - Remove inline markdown syntax, keep plain text.
 */
function stripMarkdownInline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * cleanHeadingText - Strip leading emoji, badges and markdown from a heading.
 */
function cleanHeadingText(heading: string): string {
  let text = heading.replace(/^#+\s*/, '');
  text = text
    .replace(/^[^\p{L}\p{N}\[]+/u, '') // leading emoji/punctuation
    .trim();
  return stripMarkdownInline(text);
}

/* Lowercase connectors that stay small in title case unless first word. */
const TITLE_SMALL = new Set(['a', 'al', 'como', 'con', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'los', 'o', 'para', 'por', 'su', 'sus', 'tu', 'tus', 'u', 'un', 'una', 'y', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with']);

/**
 * toTitleCase - Capitalize the first letter of each word, keeping lowercase
 * connectors (de, la, y, ...) small unless they open the title.
 */
function toTitleCase(text: string): string {
  const words = text.split(' ');
  return words
    .map((word, i) => {
      const m = word.match(/^([^\p{L}\p{N}]*)(\p{L})(.*)$/u);
      if (!m) return word;
      const lower = m[2].toLowerCase();
      if (i > 0 && TITLE_SMALL.has(word.toLowerCase())) return word;
      return m[1] + m[2].toUpperCase() + m[3];
    })
    .join(' ');
}

/**
 * titleForDoc - Derive the front-matter title from the first h1, falling
 * back to the prettified filename when the doc has no h1.
 */
function titleForDoc(relPath: string, content: string): string {
  for (const line of content.split('\n')) {
    const m = line.match(/^#\s+(.*)$/);
    if (!m) continue;
    const cleaned = cleanHeadingText(line);
    if (cleaned) return toTitleCase(cleaned);
  }
  const stem = relPath.split('/').pop()!.replace(/\.md$/, '');
  return toTitleCase(stem.replace(/[_-]+/g, ' '));
}

/**
 * descriptionForDoc - First plain paragraph, markdown stripped, ~160 chars.
 */
function descriptionForDoc(content: string): string {
  const blocks = content.split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split('\n');
    /* Skip headings, blockquotes, tables, lists, code fences and comments. */
    if (lines.some((l) => /^(#{1,6}\s|>\s|\||[-*+]\s|\d+[.)]\s|```|<!--)/.test(l.trim()))) continue;
    const text = stripMarkdownInline(lines.join(' '));
    if (text.length < 20) continue;
    if (text.length <= 160) return text;
    const cut = text.slice(0, 160);
    const lastSpace = cut.lastIndexOf(' ');
    return (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trim() + '…';
  }
  return 'Documentación técnica de Reteia.';
}

/**
 * yamlSafe - Neutralize characters that could break the simple parser.
 */
function yamlSafe(value: string): string {
  return value.replace(/^['"]|['"]$/g, '').replace(/^[\[\]]/, '').trim();
}

/**
 * buildFrontMatter - Render the YAML block for one document.
 */
function buildFrontMatter(relPath: string, content: string): string {
  const title = yamlSafe(titleForDoc(relPath, content));
  const description = yamlSafe(descriptionForDoc(content));
  const audience = audienceForPath(relPath);
  const tags = tagsForPath(relPath, title);
  return [
    '---',
    `title: ${title}`,
    `description: ${description}`,
    `audience: ${audience}`,
    `tags: [${tags.join(', ')}]`,
    `last_verified: ${LAST_VERIFIED}`,
    'status: draft',
    '---',
    '',
  ].join('\n');
}

/**
 * walkMdFiles - Recursively collect docs-relative markdown paths.
 */
function walkMdFiles(dir: string): string[] {
  const files: string[] = [];
  const target = join(DOCS_ROOT, dir);
  let names: string[] = [];
  try {
    names = readdirSync(target);
  } catch {
    return files;
  }
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const relPath = join(dir, name).replace(/\\/g, '/');
    const fullPath = join(target, name);
    let isDir = false;
    try {
      isDir = statSync(fullPath).isDirectory();
    } catch {
      continue;
    }
    if (isDir) {
      files.push(...walkMdFiles(relPath));
    } else if (name.endsWith('.md')) {
      files.push(relPath);
    }
  }
  return files;
}

function main(): void {
  const files = walkMdFiles('').sort();
  let processed = 0;
  let skippedHasFrontMatter = 0;
  let skippedExcluded = 0;
  const odd: string[] = [];

  for (const relPath of files) {
    if (EXCLUDED_FILES.has(relPath)) {
      skippedExcluded++;
      continue;
    }
    const fullPath = join(DOCS_ROOT, relPath);
    const content = readFileSync(fullPath, 'utf-8');
    /* Idempotency check: only the very first line counts. */
    if (content.split('\n', 1)[0].trim() === '---') {
      skippedHasFrontMatter++;
      continue;
    }
    const block = buildFrontMatter(relPath, content);
    if (!DRY_RUN) writeFileSync(fullPath, block + content, 'utf-8');
    processed++;
    const title = titleForDoc(relPath, content);
    if (title.length < 4 || /^(Untitled|Documento)/i.test(title)) odd.push(relPath);
  }

  console.log(`Processed:              ${processed}`);
  console.log(`Already has front-matter: ${skippedHasFrontMatter}`);
  console.log(`Excluded (index/baseline): ${skippedExcluded}`);
  console.log(`Total .md scanned:      ${files.length}`);
  if (odd.length) console.log(`Odd titles:\n  ${odd.join('\n  ')}`);
  if (DRY_RUN) console.log('(dry-run: no files written)');
}

main();
