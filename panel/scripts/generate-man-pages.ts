/**
 * Generate Linux-style man-pages from source-file headers.
 * Usage: bun run scripts/generate-man-pages.ts
 */
import { readdirSync, statSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, relative, dirname, basename } from 'path';

const SRC = join(import.meta.dir, '..', 'src');
const OUT = join(import.meta.dir, '..', 'docs', 'man-pages');

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, files);
    else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) files.push(p);
  }
  return files;
}

function extractHeader(path: string): string {
  const content = readFileSync(path, 'utf-8');
  const block = content.match(/\/\*\*[\s\S]*?\*\//);
  if (!block) return '';
  return block[0]
    .replace(/\/\*\*|\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/^\s*\*\s?/, '').trim())
    .join('\n')
    .trim();
}

function toManPage(path: string, header: string): string {
  const rel = relative(SRC, path);
  const name = basename(path);
  const title = name.replace(/\.ts$/, '');
  const lines = header.split('\n').filter((l) => l.trim());
  const oneLine = lines.find((l) => l.length > 10 && !l.startsWith('@')) || `${title} module`;
  const tags = ['man', 'pages', ...title.split(/[-_]/).filter(Boolean)].join(', ');
  const today = new Date().toISOString().slice(0, 10);
  const frontMatter = `---
title: NAME
description: ${name} — ${oneLine.replace(/:/g, ' -')}
audience: developer
tags: [${tags}]
last_verified: ${today}
status: draft
---
`;
  return `${frontMatter}# NAME

${name} — ${oneLine}

# SYNOPSIS

\`\`\`ts
import { ... } from './${title}';
\`\`\`

# DESCRIPTION

${header}

# FILES

- Source: \`panel/src/${rel}\`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
`;
}

// CW-87: preserva el front-matter ya enriquecido del vault al regenerar,
// así la regeneración es idempotente y no borra metadata commiteada.
function existingFrontMatter(outPath: string): string {
  try {
    const content = readFileSync(outPath, 'utf-8');
    const m = content.match(/^---\n[\s\S]*?\n---\n/);
    return m ? m[0] : '';
  } catch {
    return '';
  }
}

function main() {
  const files = walk(SRC);
  mkdirSync(OUT, { recursive: true });
  const index: string[] = ['# Man-pages index\n'];
  for (const f of files.sort()) {
    const rel = relative(SRC, f);
    const header = extractHeader(f);
    if (!header) continue;
    const outPath = join(OUT, rel.replace(/\.ts$/, '.md'));
    mkdirSync(dirname(outPath), { recursive: true });
    const fm = existingFrontMatter(outPath);
    writeFileSync(outPath, fm + toManPage(f, header));
    index.push(`- [${basename(f)}](${rel.replace(/\.ts$/, '.md')})`);
  }
  writeFileSync(join(OUT, 'index.md'), index.join('\n') + '\n');
  console.log(`Generated ${index.length - 1} man-pages in ${OUT}`);
}

main();
