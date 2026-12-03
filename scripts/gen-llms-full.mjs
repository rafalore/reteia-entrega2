#!/usr/bin/env node
/**
 * gen-llms-full.mjs — CW-149
 *
 * Generates public/llms-full.txt from public/llms.txt plus the full front
 * matter of every published blog post. The generated file is committed;
 * re-run this script whenever a post is added or edited.
 *
 * Usage: node scripts/gen-llms-full.mjs
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BLOG_DIR = join(ROOT, 'src/content/blog');
const LLMS = join(ROOT, 'public/llms.txt');
const OUT = join(ROOT, 'public/llms-full.txt');

/** Minimal front-matter reader for the simple YAML subset used in blog MDX. */
function readFrontmatter(file) {
  const src = readFileSync(file, 'utf8');
  const m = src.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z]+):\s*(.*)$/);
    if (!kv) continue;
    const [, key, raw] = kv;
    let value = raw.trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
    if (value.startsWith('[') && value.endsWith(']')) {
      value = value.slice(1, -1).split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    }
    fm[key] = value;
  }
  return fm;
}

const posts = readdirSync(BLOG_DIR)
  .filter((f) => f.endsWith('.mdx'))
  .map((f) => ({ id: f.replace(/\.mdx$/, ''), fm: readFrontmatter(join(BLOG_DIR, f)) }))
  .filter((p) => p.fm && p.fm.draft !== true && p.fm.draft !== 'true')
  .sort((a, b) => String(b.fm.pubDate).localeCompare(String(a.fm.pubDate)));

const base = readFileSync(LLMS, 'utf8').trimEnd();

const lines = [
  base,
  '',
  '## Blog (todos los artículos publicados)',
  '',
  `Fuente RSS: https://comway.com.ar/blog/rss.xml — ${posts.length} artículos, ordenados por fecha de publicación descendente.`,
  '',
  ...posts.flatMap((p) => {
    const { fm } = p;
    const entry = [
      `### ${fm.title}`,
      '',
      `- URL: https://comway.com.ar/ar/blog/${fm.slug ?? p.id}/`,
      `- Fecha: ${fm.pubDate}${fm.updatedDate && fm.updatedDate !== fm.pubDate ? ` (actualizado: ${fm.updatedDate})` : ''}`,
      `- Autor: ${fm.author ?? 'Equipo Comway'}`,
      `- Categoría: ${fm.category ?? 'general'}`,
      `- Tags: ${Array.isArray(fm.tags) ? fm.tags.join(', ') : (fm.tags ?? '—')}`,
      `- Hero: https://comway.com.ar${fm.heroImage ?? ''}`,
      '',
      fm.description,
      '',
    ];
    return entry;
  }),
];

writeFileSync(OUT, lines.join('\n') + '\n');
console.log(`llms-full.txt written: ${posts.length} posts, ${lines.length} lines`);
